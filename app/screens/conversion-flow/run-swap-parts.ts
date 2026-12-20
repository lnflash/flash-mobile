import type { UsdToBtcPart, UsdToBtcPayOutcome } from "@app/hooks/useSwap"
import type { IncomingPaymentOutcome } from "@app/utils/breez-sdk/wait-for-incoming-payment"

/**
 * The run of a Cash-to-Bitcoin swap: one payment, or several in a row when
 * the swap was split (app/utils/swap-split.ts).
 *
 * Each part is a whole swap of its own: a fresh invoice from the Bitcoin
 * wallet, IBEX's fee for it, the payment, and then a wait until the Bitcoin
 * wallet has actually received it. The next part starts only after that. So
 * money is never between the wallets when the run stops: a part has either
 * arrived, or is still in the Cash wallet, or (the one case reported as
 * "unconfirmed") was sent and had not been seen to arrive by the time the wait
 * ended.
 *
 * No React and no SDK in here: the screen hands in the four things it needs.
 */

/** What a run needs of a prepared part. */
export type SwapPart = Pick<UsdToBtcPart, "lnInvoice" | "cents" | "feeCents"> &
  Partial<Pick<UsdToBtcPart, "chargedCents">>

export type SwapRunPhase = "preparing" | "paying" | "waiting"

export type SwapRunProgress = {
  /** The part being worked on, from 0. */
  partIndex: number
  partCount: number
  phase: SwapRunPhase
  /** What has arrived in the Bitcoin wallet so far, as Cash wallet cents. */
  convertedCents: number
}

/**
 * Why a run ended before its last part arrived.
 *
 * - `failed`: the part was refused before or at payment.
 * - `fee-too-high`: the part's fee came back far above the usual, so it was
 *   not paid.
 * - `not-delivered`: the part was sent and the server then reported that the
 *   payment failed, so it will not arrive.
 * - `unconfirmed`: the part was sent, or may have been, and was not seen to
 *   arrive. It can still land, or IBEX can still fail it and leave the money
 *   in the Cash wallet. Neither the phone nor the server could tell which.
 * - `cancelled`: the screen went away before a part was paid, so the run did
 *   not pay it. Nobody is left to read this result.
 */
export type SwapRunStop =
  | { kind: "failed"; message: string | null }
  | { kind: "fee-too-high" }
  | { kind: "not-delivered" }
  | { kind: "unconfirmed" }
  | { kind: "cancelled" }

export type SwapRunResult = {
  totalCents: number
  partCount: number
  /** Parts that arrived in the Bitcoin wallet. */
  completedParts: number
  /** What arrived in the Bitcoin wallet, as Cash wallet cents. */
  convertedCents: number
  /** The amount of the part the run stopped on, when it stopped. */
  stoppedPartCents: number | null
  stop: SwapRunStop | null
}

/**
 * What the server says became of a payment it accepted. `unknown` covers a
 * server that cannot say, an older server without the lookup, and a failed
 * request: it never counts as a failure.
 */
export type SendVerdict = "success" | "failed" | "pending" | "unknown"

export type RunSwapPartsArgs = {
  /** Planned part amounts in cents, from planSwapParts. */
  parts: readonly number[]
  /**
   * The invoice the review screen already prepared for the whole amount. Used
   * for a one-part swap so the fee the user approved is the fee of the invoice
   * that gets paid.
   */
  prepared?: SwapPart
  /** The Cash wallet balance in cents when the run starts, when known. */
  startingBalanceCents?: number
  preparePart: (args: {
    cents: number
    availableCents?: number
  }) => Promise<{ data: SwapPart; err: null } | { data: null; err: string }>
  payPart: (lnInvoice: string) => Promise<UsdToBtcPayOutcome>
  /**
   * Resolves when the Bitcoin wallet has the payment or its own wait is over.
   * The signal is aborted when the run stops waiting for another reason, so
   * the watcher can let go of its listener and timers.
   */
  waitForArrival: (
    lnInvoice: string,
    signal?: AbortSignal,
  ) => Promise<IncomingPaymentOutcome>
  /**
   * Asks the server what became of a payment it accepted. Optional: without
   * it the only outcome a sent part can have is the one the phone sees.
   */
  readSendVerdict?: (lnInvoice: string) => Promise<SendVerdict>
  /** How often the server is asked while a part is awaited. */
  verdictPollMs?: number
  onProgress?: (progress: SwapRunProgress) => void
  /**
   * Asked before every part is prepared and again before it is paid. True
   * stops the run there: a run outlives the screen that started it unless it
   * is told the screen is gone, and it must not pay with nobody watching.
   */
  isCancelled?: () => boolean
  /** How long preparing a part may take before the run gives up on it. */
  prepareTimeoutMs?: number
  /** How long the pay request may go unanswered before it counts as unknown. */
  payTimeoutMs?: number
}

export const SWAP_PREPARE_TIMEOUT_MS = 45_000
export const SWAP_PAY_TIMEOUT_MS = 60_000
export const SWAP_VERDICT_POLL_MS = 5_000
export const SWAP_VERDICT_TIMEOUT_MS = 10_000

/**
 * The most a part of a split swap may cost in fees: 1% of the part, and never
 * less than five cents so a small part's rounding is not mistaken for a
 * gouge. IBEX charged 0.10% to 0.32% on the swaps of 2026-12-19.
 */
export const maxPartFeeCents = (partCents: number): number =>
  Math.max(5, Math.ceil(partCents * 0.01))

const TIMED_OUT = Symbol("timed out")

// The network calls behind a part have no timeout of their own on Android,
// and the progress screen cannot be left while one is pending.
const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })

type AwaitedOutcome = "arrived" | "not-delivered" | "timeout"

/**
 * Waits for a sent part: until the Bitcoin wallet has it, or the server says
 * it failed, or the wait runs out. The phone seeing the payment is the only
 * thing that counts as arrived. The server's word matters when IBEX gives up
 * on a payment: then nothing ever arrives, and the server is the only one
 * that knows why. When the wait runs out the server is asked one last time.
 *
 * A server "success" does not end the wait. It says IBEX's side settled, not
 * that this wallet shows the money, and "converted" on screen has to mean the
 * balance is there. So after a success the server is no longer asked and the
 * wallet alone decides; if it never shows the payment the part is
 * "unconfirmed", as before.
 */
const awaitSentPart = async ({
  lnInvoice,
  waitForArrival,
  readSendVerdict,
  verdictPollMs,
}: {
  lnInvoice: string
  waitForArrival: RunSwapPartsArgs["waitForArrival"]
  readSendVerdict?: RunSwapPartsArgs["readSendVerdict"]
  verdictPollMs: number
}): Promise<AwaitedOutcome> => {
  if (!readSendVerdict) return waitForArrival(lnInvoice)

  const ask = async (): Promise<SendVerdict> => {
    // Whatever goes wrong with the question, the answer is "unknown".
    try {
      const verdict = await withTimeout(
        readSendVerdict(lnInvoice),
        SWAP_VERDICT_TIMEOUT_MS,
      )
      return verdict === TIMED_OUT ? "unknown" : verdict
    } catch {
      return "unknown"
    }
  }

  // Asked every verdictPollMs until the server says failed or settled, or
  // the wait ends. Only "failed" resolves this.
  let serverSettled = false
  let stopAsking = () => undefined as void
  const failed = new Promise<AwaitedOutcome>((resolve) => {
    let over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    stopAsking = () => {
      over = true
      if (timer) clearTimeout(timer)
    }
    const askLater = () => {
      timer = setTimeout(async () => {
        const verdict = await ask()
        if (over) return
        if (verdict === "failed") resolve("not-delivered")
        else if (verdict === "success") serverSettled = true
        else askLater()
      }, verdictPollMs)
    }
    askLater()
  })

  const watching = new AbortController()
  try {
    const first = await Promise.race([waitForArrival(lnInvoice, watching.signal), failed])
    if (first !== "timeout") return first
  } finally {
    stopAsking()
    // Ends the wallet watch when the server's answer won the race.
    watching.abort()
  }
  if (serverSettled) return "timeout"
  return (await ask()) === "failed" ? "not-delivered" : "timeout"
}

export const runSwapParts = async ({
  parts,
  prepared,
  startingBalanceCents,
  preparePart,
  payPart,
  waitForArrival,
  readSendVerdict,
  verdictPollMs = SWAP_VERDICT_POLL_MS,
  onProgress,
  isCancelled,
  prepareTimeoutMs = SWAP_PREPARE_TIMEOUT_MS,
  payTimeoutMs = SWAP_PAY_TIMEOUT_MS,
}: RunSwapPartsArgs): Promise<SwapRunResult> => {
  const totalCents = parts.reduce((sum, cents) => sum + cents, 0)
  const partCount = parts.length

  let convertedCents = 0
  let completedParts = 0
  // An estimate, good enough to size the last part: the run knows what it sent
  // and the fees it was quoted, not what IBEX finally debited.
  let availableCents =
    startingBalanceCents !== undefined && Number.isFinite(startingBalanceCents)
      ? startingBalanceCents
      : undefined

  const result = (
    stop: SwapRunStop | null,
    stoppedPartCents: number | null,
  ): SwapRunResult => ({
    totalCents,
    partCount,
    completedParts,
    convertedCents,
    stoppedPartCents,
    stop,
  })

  const report = (partIndex: number, phase: SwapRunPhase, converted: number) =>
    onProgress?.({ partIndex, partCount, phase, convertedCents: converted })

  for (let partIndex = 0; partIndex < partCount; partIndex += 1) {
    const plannedCents = parts[partIndex]
    if (isCancelled?.()) return result({ kind: "cancelled" }, null)

    report(partIndex, "preparing", convertedCents)
    let part: SwapPart
    if (partCount === 1 && prepared) {
      part = prepared
    } else {
      try {
        const res = await withTimeout(
          preparePart({ cents: plannedCents, availableCents }),
          prepareTimeoutMs,
        )
        if (res === TIMED_OUT) {
          return result({ kind: "failed", message: null }, plannedCents)
        }
        if (!res.data) return result({ kind: "failed", message: res.err }, plannedCents)
        part = res.data
      } catch (err) {
        // Nothing has been paid for this part yet, whatever was thrown.
        return result(
          { kind: "failed", message: err instanceof Error ? err.message : null },
          plannedCents,
        )
      }

      // The review screen showed an estimate, not this part's fee, and nobody
      // is asked again between parts. A fee far above anything IBEX has
      // charged for a swap stops the run before it is paid.
      if (part.feeCents > maxPartFeeCents(part.cents)) {
        return result({ kind: "fee-too-high" }, part.cents)
      }
    }

    // Asked again here: preparing takes seconds, and the screen can go away
    // in them. Past this line the part is paid.
    if (isCancelled?.()) return result({ kind: "cancelled" }, null)

    report(partIndex, "paying", convertedCents)
    // A pay request that never answers is not known to have failed: the
    // server may have it. Treated as unknown, and watched for like one.
    const answered = await withTimeout(
      payPart(part.lnInvoice).catch((): UsdToBtcPayOutcome => ({ outcome: "unknown" })),
      payTimeoutMs,
    )
    const paid: UsdToBtcPayOutcome =
      answered === TIMED_OUT ? { outcome: "unknown" } : answered
    if (paid.outcome === "rejected") {
      return result({ kind: "failed", message: paid.message }, part.cents)
    }

    if (paid.outcome !== "settled") {
      // "sent", and "unknown" too: a payment whose answer was lost may well
      // have been made, so the wallet is watched for it either way.
      report(partIndex, "waiting", convertedCents)
      const outcome = await awaitSentPart({
        lnInvoice: part.lnInvoice,
        waitForArrival,
        readSendVerdict,
        verdictPollMs,
      })
      if (outcome === "not-delivered") {
        return result({ kind: "not-delivered" }, part.cents)
      }
      if (outcome !== "arrived") return result({ kind: "unconfirmed" }, part.cents)
    }

    completedParts += 1
    convertedCents += part.cents
    if (availableCents !== undefined) {
      availableCents -= (part.chargedCents ?? part.cents) + part.feeCents
    }
  }

  return result(null, null)
}
