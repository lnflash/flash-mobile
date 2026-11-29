// The live status colours, in one place. Part A's style guide is being built
// on another branch; point these three at it when it lands. The native
// widget and notification take them as #RRGGBB, so keep them in that form.
import { light } from "@app/rne-theme/colors"

export const FLIGHT_COLORS = {
  accent: light.primary,
  failure: light.error,
  timeout: light.warning,
} as const

/** In the order the native side reads them: accent, failure, timeout. */
export const flightColorList = (): string[] => [
  FLIGHT_COLORS.accent,
  FLIGHT_COLORS.failure,
  FLIGHT_COLORS.timeout,
]
