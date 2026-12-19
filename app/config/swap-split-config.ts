import { getRemoteConfig } from "@react-native-firebase/remote-config"

import { SwapSplitSettings } from "@app/utils/swap-split"

/**
 * Remote Config for the Cash-to-Bitcoin swap run (app/utils/swap-split.ts).
 *
 * Read when a swap starts, not through FeatureFlagContext: these are numbers,
 * that context holds booleans only, and a swap wants the values active at the
 * moment it runs. FeatureFlagContextProvider does the fetch and activate; this
 * only reads what is active. No `setDefaults` here either, since a second call
 * would replace the provider's defaults: a key Remote Config has never
 * supplied reads as source "static" and falls back to the default below.
 */
export const SwapSplitEnabledKey = "swapSplitEnabled"
export const SwapSplitPartUsdKey = "swapSplitPartUsd"
export const SwapSplitMaxPartsKey = "swapSplitMaxParts"
export const SwapArrivalTimeoutSecondsKey = "swapArrivalTimeoutSeconds"

export const SWAP_SPLIT_DEFAULTS = {
  // Ships off: turned on remotely once the single-swap outcome data says a
  // size limit is real.
  enabled: false,
  // A starting guess from two data points (US$28 routed, US$475 did not).
  partUsd: 100,
  maxParts: 10,
  // IBEX reported its routing timeouts one to five minutes after accepting
  // the payment. Three minutes covers most of them without holding the user
  // on the screen for the whole five.
  arrivalTimeoutSeconds: 180,
} as const

// Bounds a mistyped console value cannot escape. A part under US$5 would turn
// one swap into dozens of payments; a wait under 30 s would call a healthy
// payment unconfirmed.
const PART_USD_MIN = 5
const PART_USD_MAX = 100_000
const MAX_PARTS_MIN = 2
const MAX_PARTS_MAX = 25
const ARRIVAL_TIMEOUT_MIN = 30
const ARRIVAL_TIMEOUT_MAX = 600

const readNumber = ({
  key,
  fallback,
  min,
  max,
}: {
  key: string
  fallback: number
  min: number
  max: number
}): number => {
  try {
    const value = getRemoteConfig().getValue(key)
    if (value.getSource() === "static") return fallback
    const parsed = value.asNumber()
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback
    return parsed
  } catch {
    return fallback
  }
}

const readBoolean = (key: string, fallback: boolean): boolean => {
  try {
    const value = getRemoteConfig().getValue(key)
    return value.getSource() === "static" ? fallback : value.asBoolean()
  } catch {
    return fallback
  }
}

export const readSwapSplitSettings = (): SwapSplitSettings => ({
  enabled: readBoolean(SwapSplitEnabledKey, SWAP_SPLIT_DEFAULTS.enabled),
  partCents: Math.round(
    readNumber({
      key: SwapSplitPartUsdKey,
      fallback: SWAP_SPLIT_DEFAULTS.partUsd,
      min: PART_USD_MIN,
      max: PART_USD_MAX,
    }) * 100,
  ),
  maxParts: Math.floor(
    readNumber({
      key: SwapSplitMaxPartsKey,
      fallback: SWAP_SPLIT_DEFAULTS.maxParts,
      min: MAX_PARTS_MIN,
      max: MAX_PARTS_MAX,
    }),
  ),
})

export const readSwapArrivalTimeoutMs = (): number =>
  readNumber({
    key: SwapArrivalTimeoutSecondsKey,
    fallback: SWAP_SPLIT_DEFAULTS.arrivalTimeoutSeconds,
    min: ARRIVAL_TIMEOUT_MIN,
    max: ARRIVAL_TIMEOUT_MAX,
  }) * 1000
