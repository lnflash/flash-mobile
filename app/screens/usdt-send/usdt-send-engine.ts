/**
 * USDT Send (Ethereum ERC-20): quote, approve exactly that quote, and track
 * the one send it makes. Follows the server's USDT Send API (v2).
 *
 * One approval is one idempotency key, stored on the phone before the submit
 * call leaves it. Every repeat, reopen and retry reuses that key, so it can
 * never start a second transfer. A submit that does not answer is not a
 * failure: the approval stays "checking" until the server says what happened.
 *
 * No React Native imports: storage, transport, clock and key source are
 * injected, so the whole journey runs under Jest.
 */
import { checksumAddress, validRecipient } from "@app/screens/usdt-receive/usdt-format"

export type SendMode = "LIVE" | "SIMULATED" | "UNAVAILABLE"
export type SendStatus = "SUBMITTING" | "PENDING" | "UNCERTAIN" | "COMPLETED" | "FAILED"

export interface Capability {
  mode: SendMode
  simulated: boolean
  walletId: string | null
  minAmount: string | null
  maxAmount: string | null
  /** Simulation only: the spendable figure to show; the real balance never moves. */
  simulatedBalance: string | null
  unavailableReason: string | null
}

export interface Quote {
  id: string
  simulated: boolean
  network: string
  asset: string
  address: string
  amount: string
  fee: string
  total: string
  expiresAt: string
}

export interface Send {
  id: string
  simulated: boolean
  status: SendStatus
  network: string
  asset: string
  address: string
  amount: string
  fee: string
  total: string
  quoteId: string
  createdAt: string
  updatedAt: string
  txHash: string | null
  failureReason: string | null
}

/** The phone's record of one approval. Created before submit; never re-keyed. */
export interface Approval {
  quoteId: string
  idempotencyKey: string
  quote: Quote
  approvedAt: string
  sendId?: string
  /** The server returned a verified terminal status for this send. */
  settled?: boolean
  /** Set only when the server definitively refused the approval: nothing was sent. */
  refused?: string
}

export interface ApprovalStore {
  list(): Promise<Approval[]>
  put(approval: Approval): Promise<void>
}

export interface SendTransport {
  capability(): Promise<Capability>
  quote(walletId: string, address: string, amount: string): Promise<Quote>
  submit(quoteId: string, idempotencyKey: string): Promise<Send>
  send(id: string): Promise<Send | null>
  sends(): Promise<Send[]>
}

/**
 * A refusal the server stated in its `errors` list. Anything else thrown by a
 * transport (timeout, 5xx, no network) is an unknown outcome, never a refusal.
 */
export class SendRefused extends Error {
  constructor(readonly code: string) {
    super("Send refused: " + code)
    this.name = "SendRefused"
  }
}

export class SendInvalid extends Error {
  constructor(readonly code: string) {
    super("Send invalid: " + code)
    this.name = "SendInvalid"
  }
}

// These submit errors follow the server's lookup by key and quote, and
// precede any transfer. A missing row or a transient error proves neither.
export const definitiveSubmitRefusal = (code?: string): boolean =>
  code === "QUOTE_EXPIRED" || code === "INSUFFICIENT_BALANCE"

export const TERMINAL: readonly SendStatus[] = ["COMPLETED", "FAILED"]
const STATUSES: readonly SendStatus[] = [
  "SUBMITTING",
  "PENDING",
  "UNCERTAIN",
  "COMPLETED",
  "FAILED",
]

// ---- exact decimals ---------------------------------------------------------

const MICRO = 1_000_000
/** Decimal USDT string -> integer micro-USDT. No floats, signs or exponents. */
export function micro(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined
  const m = /^(0|[1-9][0-9]{0,8})(?:\.([0-9]{1,6}))?$/.exec(value)
  if (!m) return undefined
  const n = Number(m[1]) * MICRO + Number((m[2] ?? "").padEnd(6, "0"))
  return Number.isSafeInteger(n) ? n : undefined
}

/** Integer micro-USDT -> "1,234.50 USDT", keeping every significant digit. */
export function formatUsdt(value: string): string {
  const n = micro(value)
  if (n === undefined) throw new SendInvalid("AMOUNT")
  const whole = String(Math.floor(n / MICRO)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  let frac = String(n % MICRO).padStart(6, "0")
  while (frac.length > 2 && frac.endsWith("0")) frac = frac.slice(0, -1)
  return whole + "." + frac + " USDT"
}

/** What a person typed -> the contract's amount string, at most 2 dp (cents). */
export function parseSendAmount(input: string): string | undefined {
  const trimmed = input.trim()
  if (!/^(0|[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/.test(trimmed)) return undefined
  const n = micro(trimmed)
  return n && n > 0 ? trimmed : undefined
}

const sameAmount = (a: string, b: string) => {
  const x = micro(a)
  return x !== undefined && x === micro(b)
}

// ---- validation -------------------------------------------------------------

const isText = (s: unknown): s is string => typeof s === "string" && s.length > 0
const isTime = (s: unknown): s is string => isText(s) && !Number.isNaN(Date.parse(s))

/** A quote is used only if it is exactly what was asked for and adds up. */
export function verifyQuote(
  raw: unknown,
  request: { address: string; amount: string; simulated: boolean },
): Quote {
  const q = raw as Partial<Quote> | null
  const a = micro(q?.amount)
  const f = micro(q?.fee)
  const t = micro(q?.total)
  if (
    !q ||
    !isText(q.id) ||
    q.simulated !== request.simulated ||
    q.network !== "ethereum" ||
    q.asset !== "USDT" ||
    typeof q.address !== "string" ||
    q.address.toLowerCase() !== request.address.toLowerCase() ||
    a === undefined ||
    f === undefined ||
    t === undefined ||
    !sameAmount(q.amount as string, request.amount) ||
    a + f !== t ||
    !isTime(q.expiresAt)
  ) {
    throw new SendInvalid("QUOTE")
  }
  return {
    id: q.id,
    simulated: q.simulated,
    network: "ethereum",
    asset: "USDT",
    address: checksumAddress(request.address),
    amount: q.amount as string,
    fee: q.fee as string,
    total: q.total as string,
    expiresAt: q.expiresAt as string,
  }
}

/**
 * A send must be the approved quote, unchanged, in a known status. A send
 * approved on another phone has no local quote: it must still add up.
 */
export function verifySend(raw: unknown, quote?: Quote): Send {
  const s = raw as Partial<Send> | null
  const a = micro(s?.amount)
  const f = micro(s?.fee)
  const t = micro(s?.total)
  if (
    !s ||
    !isText(s.id) ||
    !isText(s.quoteId) ||
    typeof s.simulated !== "boolean" ||
    s.network !== "ethereum" ||
    s.asset !== "USDT" ||
    !validRecipient(s.address) ||
    a === undefined ||
    f === undefined ||
    t === undefined ||
    a + f !== t ||
    !STATUSES.includes(s.status as SendStatus) ||
    !isTime(s.createdAt) ||
    !isTime(s.updatedAt) ||
    (quote &&
      (s.quoteId !== quote.id ||
        s.simulated !== quote.simulated ||
        s.address.toLowerCase() !== quote.address.toLowerCase() ||
        a !== micro(quote.amount) ||
        f !== micro(quote.fee) ||
        t !== micro(quote.total)))
  ) {
    throw new SendInvalid("SEND")
  }
  return {
    id: s.id,
    simulated: s.simulated,
    status: s.status as SendStatus,
    network: "ethereum",
    asset: "USDT",
    address: checksumAddress(s.address),
    amount: quote?.amount ?? (s.amount as string),
    fee: quote?.fee ?? (s.fee as string),
    total: quote?.total ?? (s.total as string),
    quoteId: s.quoteId,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    txHash: isText(s.txHash) ? s.txHash : null,
    failureReason: isText(s.failureReason) ? s.failureReason : null,
  }
}

// ---- the journey ------------------------------------------------------------

/** What the person sees for an approval. */
export type Tracked =
  /** `approval` is absent for a send approved on another phone. */
  | { kind: "send"; approval?: Approval; send: Send }
  /** Approved, but the server has not yet told us what happened. Not a failure. */
  | { kind: "checking"; approval: Approval }
  /** The server refused the approval before any send existed: nothing moved. */
  | { kind: "refused"; approval: Approval; code: string }

export interface Sender {
  quote(address: string, amount: string): Promise<Quote>
  /** Approve this exact quote. Repeated taps return the same approval's state. */
  approve(quote: Quote): Promise<Tracked>
  /** Reopen or retry: reads first; re-submits only with the stored key. */
  resume(quoteId: string): Promise<Tracked>
  /** Open a send by its server id, for sends approved on another phone. */
  open(sendId: string): Promise<Tracked>
  /** This account's sends: the server's list plus approvals still checking. Newest first. */
  list(): Promise<Tracked[]>
}

const queues = new Map<string, Promise<unknown>>()
function serialize<T>(scope: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(scope) ?? Promise.resolve()).then(fn)
  const tail = run.then(
    () => undefined,
    () => undefined,
  )
  queues.set(scope, tail)
  tail.then(() => {
    if (queues.get(scope) === tail) queues.delete(scope)
  })
  return run
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** 16 random bytes -> RFC 4122 version 4 UUID. */
export function uuidV4(bytes: ArrayLike<number>): string {
  if (bytes.length !== 16) throw new SendInvalid("KEY")
  // Arithmetic equivalents of the byte masks: x & 0xff, then the RFC 4122
  // version (high nibble 4) and variant (high bits 10) are set.
  const b = Array.from(bytes, (x) => ((Math.trunc(x) % 256) + 256) % 256 || 0)
  b[6] = (b[6] % 16) + 0x40
  b[8] = (b[8] % 64) + 0x80
  const h = b.map((x) => x.toString(16).padStart(2, "0")).join("")
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    h.slice(12, 16),
    h.slice(16, 20),
    h.slice(20),
  ].join("-")
}

export interface SenderDeps {
  /** Account scope: approvals are never shared between accounts or servers. */
  scope: string
  capability: Capability
  store: ApprovalStore
  transport: SendTransport
  newKey: () => Promise<string>
  now?: () => number
}

export function makeSender({
  scope,
  capability,
  store,
  transport,
  newKey,
  now = Date.now,
}: SenderDeps): Sender {
  if (capability.mode === "UNAVAILABLE" || !isText(capability.walletId)) {
    throw new SendRefused("UNAVAILABLE")
  }
  const walletId = capability.walletId
  const simulated = capability.simulated

  /**
   * Approvals made under the other mode (simulated vs real) are never read,
   * shown or re-submitted here: a simulated quote must never reach a LIVE
   * server, and a real approval is never answered by a simulation.
   */
  const sameMode = (a: Approval) => a.quote.simulated === simulated
  async function approvals() {
    return (await store.list()).filter(sameMode).map((a) =>
      // Older builds persisted every submit error as a terminal refusal.
      a.refused && !definitiveSubmitRefusal(a.refused) ? { ...a, refused: undefined } : a,
    )
  }
  async function find(quoteId: string) {
    return (await approvals()).find((a) => a.quoteId === quoteId)
  }

  /** Submit with the stored key. A refusal is final; any other error is "checking". */
  async function submit(approval: Approval): Promise<Tracked> {
    let raw: Send
    try {
      raw = await transport.submit(approval.quoteId, approval.idempotencyKey)
    } catch (err) {
      if (!(err instanceof SendRefused)) return { kind: "checking", approval }
      // The contract makes a quote submittable once; if a send exists it wins.
      let existing: Send | undefined
      try {
        existing = (await transport.sends()).find((s) => s.quoteId === approval.quoteId)
      } catch {
        return { kind: "checking", approval } // cannot rule out a send yet
      }
      if (existing) return adopt(approval, existing)
      if (!definitiveSubmitRefusal(err.code)) return { kind: "checking", approval }
      const refused = { ...approval, refused: err.code }
      await store.put(refused)
      return { kind: "refused", approval: refused, code: err.code }
    }
    return adopt(approval, raw)
  }

  async function adopt(approval: Approval, raw: unknown): Promise<Tracked> {
    try {
      const send = verifySend(raw, approval.quote)
      if (approval.sendId && approval.sendId !== send.id) throw new SendInvalid("SEND")
      const settled = TERMINAL.includes(send.status)
      if (approval.settled && !settled) return { kind: "checking", approval }
      if (approval.sendId === send.id && Boolean(approval.settled) === settled)
        return { kind: "send", approval, send }
      const saved = { ...approval, sendId: send.id, settled }
      await store.put(saved)
      return { kind: "send", approval: saved, send }
    } catch {
      // An invalid reply or a failed local acknowledgement cannot undo a submit.
      return { kind: "checking", approval }
    }
  }

  /**
   * A second approval of the same amount to the same address is refused while
   * an earlier one is still unresolved (never answered, submitting, pending or
   * uncertain): if the first did move funds, the second would pay twice. It is
   * allowed again once the earlier one has completed, failed or been refused.
   * Only reads here; nothing is re-submitted.
   */
  async function refuseWhileUnresolved(quote: Quote) {
    const earlier = (await approvals()).filter(
      (a) =>
        !a.refused &&
        !a.settled &&
        a.quote.address.toLowerCase() === quote.address.toLowerCase() &&
        micro(a.quote.amount) === micro(quote.amount),
    )
    for (const approval of earlier) {
      let state: Tracked
      try {
        state = await track(approval, false)
      } catch {
        throw new SendRefused("UNRESOLVED_SEND") // cannot tell: assume unresolved
      }
      if (!isSettled(state)) throw new SendRefused("UNRESOLVED_SEND")
    }
  }

  async function track(approval: Approval, resubmit: boolean): Promise<Tracked> {
    if (approval.refused) return { kind: "refused", approval, code: approval.refused }
    try {
      if (approval.sendId) {
        const raw = await transport.send(approval.sendId)
        return raw ? adopt(approval, raw) : { kind: "checking", approval }
      }
      // Read first. A missing item on the first page does not settle a transfer.
      const existing = (await transport.sends()).find(
        (s) => s.quoteId === approval.quoteId,
      )
      if (existing) return adopt(approval, existing)
    } catch {
      return { kind: "checking", approval }
    }
    return resubmit ? submit(approval) : { kind: "checking", approval }
  }

  return {
    async quote(address, amount) {
      if (!validRecipient(address)) throw new SendInvalid("ADDRESS")
      const parsed = parseSendAmount(amount)
      if (!parsed) throw new SendInvalid("AMOUNT")
      const n = micro(parsed) as number
      const min = micro(capability.minAmount)
      const max = micro(capability.maxAmount)
      if (min !== undefined && n < min) throw new SendRefused("BELOW_MINIMUM")
      if (max !== undefined && n > max) throw new SendRefused("ABOVE_MAXIMUM")
      const raw = await transport.quote(walletId, address, parsed)
      return verifyQuote(raw, { address, amount: parsed, simulated })
    },

    approve(quote) {
      return serialize(scope, async () => {
        if (quote.simulated !== simulated) throw new SendInvalid("QUOTE")
        const existing = await find(quote.id)
        if (existing) return track(existing, true) // duplicate tap or re-entry
        if (Date.parse(quote.expiresAt) <= now()) throw new SendRefused("QUOTE_EXPIRED")
        await refuseWhileUnresolved(quote)
        const key = await newKey()
        if (!UUID_V4.test(key)) throw new SendInvalid("KEY")
        const approval: Approval = {
          quoteId: quote.id,
          idempotencyKey: key,
          quote,
          approvedAt: new Date(now()).toISOString(),
        }
        await store.put(approval) // durable before the submit leaves the phone
        return submit(approval)
      })
    },

    resume(quoteId) {
      return serialize(scope, async () => {
        const approval = await find(quoteId)
        if (!approval) throw new SendInvalid("NOT_FOUND")
        return track(approval, true)
      })
    },

    list() {
      return serialize(scope, async () => {
        const mine = await approvals()
        let server: Send[] | undefined
        try {
          server = await transport.sends()
        } catch {
          server = undefined
        }
        const out: Tracked[] = []
        for (const approval of mine) {
          if (approval.refused) {
            out.push({ kind: "refused", approval, code: approval.refused })
          } else {
            const match = server?.find((s) => s.quoteId === approval.quoteId)
            out.push(
              match ? await adopt(approval, match) : { kind: "checking", approval },
            )
          }
        }
        for (const send of server ?? []) {
          if (
            !mine.some((a) => a.quoteId === send.quoteId) &&
            send.simulated === simulated
          ) {
            try {
              out.push({ kind: "send", send: verifySend(send) })
            } catch {
              // A malformed row is left out rather than shown with guessed values.
            }
          }
        }
        return out.sort((x, y) => Date.parse(startedAt(y)) - Date.parse(startedAt(x)))
      })
    },

    open(sendId) {
      return serialize(scope, async () => {
        const local = (await approvals()).find((a) => a.sendId === sendId)
        if (local) return track(local, false)
        const raw = await transport.send(sendId)
        if (!raw) throw new SendInvalid("NOT_FOUND")
        const send = verifySend(raw)
        if (send.simulated !== simulated) throw new SendInvalid("SEND")
        return { kind: "send" as const, send }
      })
    },
  }
}

/** When the person approved it (this phone) or the server created it. */
export const startedAt = (t: Tracked) =>
  t.approval?.approvedAt ?? (t.kind === "send" ? t.send.createdAt : "")

/** Is this send still moving? Checking and non-terminal sends keep polling. */
export const isSettled = (t: Tracked) =>
  t.kind === "refused" || (t.kind === "send" && TERMINAL.includes(t.send.status))
