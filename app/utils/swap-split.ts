/**
 * Splitting one large Cash-to-Bitcoin swap into a run of smaller ones.
 *
 * A swap is IBEX paying a Lightning invoice made by the phone's Bitcoin
 * wallet. On 2026-12-19 IBEX timed out routing every ~1,000,000 sat swap while
 * a ~60,000 sat one went through, so a large amount is sent as several
 * smaller payments, one after another. Pure functions only: the settings
 * come from Remote Config (app/config/swap-split-config.ts) and the run
 * itself lives in app/screens/conversion-flow/run-swap-parts.ts.
 */

export type SwapSplitSettings = {
  /** Off sends every swap as a single payment, as before. */
  enabled: boolean
  /** The largest single payment, in cents of the Cash wallet. */
  partCents: number
  /** The most payments one swap may be divided into. */
  maxParts: number
}

/**
 * The amounts, in whole cents, to send for a swap of `amountCents`.
 *
 * - one part when splitting is off, or the amount fits in one part;
 * - otherwise the fewest parts of at most `partCents` each, as equal as whole
 *   cents allow, largest first, always adding up to `amountCents`;
 * - never more than `maxParts`: past that the parts grow beyond `partCents`
 *   rather than the swap being refused. A bigger part may fail to route, and
 *   the run then stops with what it converted, which is still better than
 *   the single payment it replaces.
 */
export const planSwapParts = (
  amountCents: number,
  { enabled, partCents, maxParts }: SwapSplitSettings,
): number[] => {
  const total = Math.floor(amountCents)
  if (!Number.isFinite(total) || total <= 0) return []

  const size = Math.floor(partCents)
  const limit = Math.floor(maxParts)
  if (!enabled || !(size > 0) || !(limit > 1) || total <= size) return [total]

  const count = Math.min(Math.ceil(total / size), limit)
  const base = Math.floor(total / count)
  const extra = total - base * count
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0))
}
