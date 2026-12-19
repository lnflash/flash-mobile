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
export type SwapPart = Pick<UsdToBtcPart, "lnInvoice" | "cents" | "feeCents">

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
 * - `failed`: the part was refused before or at payment. Nothing left the
 *   Cash wallet for it.
 * - `unconfirmed`: the part was sent, or may have been, and was not seen to
 *   arrive. It can still land, or IBEX can still fail it and leave the money
 *   in the Cash wallet. The phone cannot tell which.
 * - `cancelled`: the screen went away between two parts, so the run did not
 *   start the next one. Nobody is left to read this result.
 */
export type SwapRunStop =
  | { kind: "failed"; message: string | null }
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
  waitForArrival: (lnInvoice: string) => Promise<IncomingPaymentOutcome>
  onProgress?: (progress: SwapRunProgress) => void
  /**
   * Asked before every part after the first. True stops the run there: a run
   * outlives the screen that started it unless it is told the screen is gone,
   * and it must not go on paying with nobody watching.
   */
  isCancelled?: () => boolean
}

export const runSwapParts = async ({
  parts,
  prepared,
  startingBalanceCents,
  preparePart,
  payPart,
  waitForArrival,
  onProgress,
  isCancelled,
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
    if (partIndex > 0 && isCancelled?.()) {
      return result({ kind: "cancelled" }, null)
    }

    report(partIndex, "preparing", convertedCents)
    let part: SwapPart
    if (partCount === 1 && prepared) {
      part = prepared
    } else {
      try {
        const res = await preparePart({ cents: plannedCents, availableCents })
        if (!res.data) return result({ kind: "failed", message: res.err }, plannedCents)
        part = res.data
      } catch (err) {
        // Nothing has been paid for this part yet, whatever was thrown.
        return result(
          { kind: "failed", message: err instanceof Error ? err.message : null },
          plannedCents,
        )
      }
    }

    report(partIndex, "paying", convertedCents)
    const paid = await payPart(part.lnInvoice)
    if (paid.outcome === "rejected") {
      return result({ kind: "failed", message: paid.message }, part.cents)
    }
    if (paid.outcome === "unknown") {
      return result({ kind: "unconfirmed" }, part.cents)
    }

    if (paid.outcome === "sent") {
      report(partIndex, "waiting", convertedCents)
      const arrival = await waitForArrival(part.lnInvoice)
      if (arrival !== "arrived") return result({ kind: "unconfirmed" }, part.cents)
    }

    completedParts += 1
    convertedCents += part.cents
    if (availableCents !== undefined) availableCents -= part.cents + part.feeCents
  }

  return result(null, null)
}
