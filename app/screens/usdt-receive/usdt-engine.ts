import { validRecipient, checksumAddress } from "./usdt-format"

export type ReceiptStatus = "AWAITING_PAYMENT" | "DETECTED" | "PAID"

export interface Receipt {
  id: string
  recipientWalletId: string
  amountMinor: number
  network: "ETHEREUM"
  address: string
  status: ReceiptStatus
}

export interface Entry {
  requestId: string
  wallet: string
  amountMinor: number
  receipt?: Receipt
  following?: boolean
}

export interface Store {
  read(): Promise<Entry | null>
  write(entry: Entry): Promise<void>
}

export interface Transport {
  supported(wallet: string): Promise<boolean>
  create(wallet: string, amountMinor: number, requestId: string): Promise<Receipt>
  status(id: string): Promise<Receipt>
}

export interface Receiver {
  restore(): Promise<Entry | null>
  create(amountMinor: number): Promise<Entry>
  newRequest(expectedRequestId: string, amountMinor: number): Promise<Entry>
  refresh(): Promise<Entry | null>
  follow(requestId: string): Promise<Entry>
}

export class ReceiveError extends Error {
  constructor(
    readonly code:
      | "INVALID_AMOUNT"
      | "INVALID_STATE"
      | "INVALID_RECEIPT"
      | "INVALID_ID"
      | "UNSUPPORTED"
      | "ACTIVE_REQUEST"
      | "STALE_REQUEST"
      | "NOT_FOUND",
    message: string,
  ) {
    super(message)
    this.name = "ReceiveError"
  }
}

const GRAPHQL_INT_MAX = 2147483647
const STATUSES: readonly ReceiptStatus[] = ["AWAITING_PAYMENT", "DETECTED", "PAID"]
const REQUEST_ID = /^[0-9a-f]{64}$/

function isLegalAmount(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= GRAPHQL_INT_MAX
}

function isNonEmptyString(s: unknown): s is string {
  return typeof s === "string" && s.length > 0
}

/** Exact decimal string -> cents. No exponents, signs, rounding, or whitespace. */
export function parseAmount(input: string): number | undefined {
  if (typeof input !== "string") return undefined
  const m = /^(0|[1-9][0-9]{0,9})(?:\.([0-9]{1,2}))?$/.exec(input)
  if (!m) return undefined
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))
  return isLegalAmount(cents) ? cents : undefined
}

function validateReceipt(raw: unknown, wallet: string, amountMinor: number): Receipt {
  const r = raw as Partial<Receipt> | null
  if (
    !r ||
    typeof r !== "object" ||
    typeof r.id !== "string" ||
    !REQUEST_ID.test(r.id) ||
    r.recipientWalletId !== wallet ||
    r.amountMinor !== amountMinor ||
    !isLegalAmount(r.amountMinor) ||
    r.network !== "ETHEREUM" ||
    typeof r.address !== "string" ||
    !validRecipient(r.address) ||
    !STATUSES.includes(r.status as ReceiptStatus)
  ) {
    throw new ReceiveError("INVALID_RECEIPT", "Receipt failed validation")
  }
  return {
    id: r.id,
    recipientWalletId: r.recipientWalletId,
    amountMinor: r.amountMinor,
    network: "ETHEREUM",
    address: checksumAddress(r.address),
    status: r.status as ReceiptStatus,
  }
}

function validateEntry(raw: unknown, wallet: string): Entry {
  const e = raw as Partial<Entry> | null
  if (
    !e ||
    typeof e !== "object" ||
    typeof e.requestId !== "string" ||
    !REQUEST_ID.test(e.requestId) ||
    e.wallet !== wallet ||
    !isLegalAmount(e.amountMinor) ||
    (e.following !== undefined && typeof e.following !== "boolean")
  ) {
    throw new ReceiveError("INVALID_STATE", "Stored entry failed validation")
  }
  const entry: Entry = { requestId: e.requestId, wallet, amountMinor: e.amountMinor }
  if (e.receipt !== undefined)
    entry.receipt = validateReceipt(e.receipt, wallet, e.amountMinor)
  if (e.following !== undefined) entry.following = e.following
  return entry
}

// Module-level queues so serialization survives component remounts.
const queues = new Map<string, Promise<void>>()

function serialize<T>(scope: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(scope) ?? Promise.resolve()
  const run = prev.then(fn)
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

// eslint-disable-next-line max-params -- explicit wallet, storage, transport and cryptographic id source
export function makeReceiver(
  wallet: string,
  store: Store,
  transport: Transport,
  newId: () => string | Promise<string>,
): Receiver {
  if (!isNonEmptyString(wallet))
    throw new ReceiveError("INVALID_STATE", "Wallet is required")
  const scope = wallet

  async function readStrict(): Promise<Entry | null> {
    const raw = await store.read() // read errors propagate; never treated as empty
    return raw === null ? null : validateEntry(raw, wallet)
  }

  async function freshRequestId(): Promise<string> {
    const id = await newId()
    if (typeof id !== "string" || !REQUEST_ID.test(id)) {
      throw new ReceiveError("INVALID_ID", "Generated request id is invalid")
    }
    return id
  }

  async function submit(draft: Entry): Promise<Entry> {
    if (!(await transport.supported(wallet))) {
      throw new ReceiveError("UNSUPPORTED", "Wallet does not support USDT receive")
    }
    const receipt = validateReceipt(
      await transport.create(wallet, draft.amountMinor, draft.requestId),
      wallet,
      draft.amountMinor,
    )
    const entry: Entry = { ...draft, receipt }
    await store.write(entry)
    return entry
  }

  async function startDraft(amountMinor: number): Promise<Entry> {
    const draft: Entry = { requestId: await freshRequestId(), wallet, amountMinor }
    await store.write(draft) // id is durable before any network call
    return submit(draft)
  }

  function requireAmount(amountMinor: number): void {
    if (!isLegalAmount(amountMinor))
      throw new ReceiveError("INVALID_AMOUNT", "Invalid amount")
  }

  async function loadStatus(existing: Entry): Promise<Entry> {
    const original = existing.receipt
    if (!original) return existing
    if (original.status === "PAID") return existing // terminal

    // Transport errors propagate; stored state is left untouched.
    const next = validateReceipt(
      await transport.status(original.id),
      wallet,
      existing.amountMinor,
    )
    if (
      next.id !== original.id ||
      next.recipientWalletId !== original.recipientWalletId ||
      next.amountMinor !== original.amountMinor ||
      next.address !== original.address ||
      next.network !== original.network
    ) {
      throw new ReceiveError("INVALID_RECEIPT", "Status receipt does not match original")
    }
    // Server is authoritative: DETECTED -> AWAITING_PAYMENT is accepted (reorg).
    if (next.status === original.status) return existing
    const entry: Entry = { ...existing, receipt: next }
    await store.write(entry)
    return entry
  }

  return {
    restore() {
      return serialize(scope, readStrict)
    },

    create(amountMinor) {
      requireAmount(amountMinor)
      return serialize(scope, async () => {
        const existing = await readStrict()
        if (!existing) return startDraft(amountMinor)
        if (existing.amountMinor !== amountMinor) {
          throw new ReceiveError(
            "ACTIVE_REQUEST",
            "An existing request is active; use newRequest to replace it",
          )
        }
        if (existing.receipt) return existing // duplicate tap
        return submit(existing) // retry / post-crash draft reuses the same id
      })
    },

    newRequest(expectedRequestId, amountMinor) {
      requireAmount(amountMinor)
      return serialize(scope, async () => {
        const existing = await readStrict()
        if (!existing || existing.requestId !== expectedRequestId) {
          throw new ReceiveError(
            "STALE_REQUEST",
            "Current request does not match expected id",
          )
        }
        const verified = existing.receipt ? await loadStatus(existing) : existing
        if (verified.receipt?.status === "DETECTED") {
          throw new ReceiveError(
            "ACTIVE_REQUEST",
            "A payment is in flight on the current request",
          )
        }
        return startDraft(amountMinor)
      })
    },

    refresh() {
      return serialize(scope, async () => {
        const entry = await readStrict()
        return entry ? loadStatus(entry) : null
      })
    },

    follow(requestId) {
      return serialize(scope, async () => {
        const existing = await readStrict()
        if (!existing || existing.requestId !== requestId) {
          throw new ReceiveError("NOT_FOUND", "No matching request to follow")
        }
        if (existing.following === true) return existing
        const entry: Entry = { ...existing, following: true }
        await store.write(entry)
        return entry
      })
    },
  }
}
