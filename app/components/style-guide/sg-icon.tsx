import React from "react"
import Svg, { Circle, Path } from "react-native-svg"

import type { IconLook } from "@app/rne-theme/style-guide"

/**
 * The style guide's line symbols, drawn on a 24-point grid. Symbols come
 * first and words only where needed (docs/style-guide.md), so every symbol a
 * page uses is here, in one stroke style.
 */
const PATHS = {
  person: ["M4.5 20c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5"],
  eye: ["M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"],
  eyeOff: ["M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z", "M4 4l16 16"],
  send: ["M7 17L17 7M9 7h8v8"],
  receive: ["M17 7L7 17M15 17H7V9"],
  shield: ["M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", "M8.5 12l2.5 2.5 4.5-5"],
  chevron: ["M9 6l6 6-6 6"],
  close: ["M6 6l12 12M18 6L6 18"],
  clock: ["M12 7v5l3 2"],
  home: ["M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"],
  chat: ["M4 5h16v11H9l-5 4z"],
  map: ["M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"],
  scan: ["M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16"],
  contactlessCard: [
    "M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5z",
    "M6 14h3M13 10a4 4 0 0 1 0 4M16 8.5a7 7 0 0 1 0 7",
  ],
  store: ["M4 9l1.5-5h13L20 9zM5 9v11h14V9M10 20v-6h4v6"],
  bank: ["M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"],
  bolt: ["M13 2L4 14h7l-1 8 9-12h-7z"],
  chain: [
    "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1",
    "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  ],
  swap: ["M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"],
  topUpCashOut: ["M8 3v14M4 7l4-4 4 4M16 21V7M12 17l4 4 4-4"],
  price: ["M3 17l6-6 4 4 8-8M15 7h6v6"],
  sparkle: ["M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"],
  mail: ["M3 6h18v12H3z", "M3 7l9 6 9-6"],
  globe: ["M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"],
  invite: ["M3 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6", "M19 8v6M16 11h6"],
  upgrade: ["M12 20V6M6 12l6-6 6 6M5 3h14"],
  bitcoin: [
    "M9 7h5a2.5 2.5 0 0 1 0 5H9zM9 12h6a2.5 2.5 0 0 1 0 5H9zM9 7v10M11 5v2M11 17v2",
  ],
  edit: ["M4 20h4L19 9l-4-4L4 16z", "M13 7l4 4"],
  login: ["M14 4h5v16h-5", "M3 12h11M10 8l4 4-4 4"],
  at: ["M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-4 7.5"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  arrowRight: ["M5 12h14", "M13 6l6 6-6 6"],
  personOff: ["M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6", "M16.5 8.5l4.5 4.5M21 8.5l-4.5 4.5"],
  alert: ["M12 7.5v5.5", "M12 16.5v0.01"],
} as const

/** Circles some symbols carry beside their lines: [cx, cy, r]. */
const CIRCLES: Partial<
  Record<SgIconName, ReadonlyArray<readonly [number, number, number]>>
> = {
  person: [[12, 8.5, 3.8]],
  eye: [[12, 12, 3]],
  eyeOff: [[12, 12, 3]],
  clock: [[12, 12, 9]],
  map: [[12, 9.5, 2.5]],
  globe: [[12, 12, 9]],
  invite: [[9.5, 8, 3.5]],
  at: [[12, 12, 4]],
  personOff: [[9, 8, 3.5]],
  alert: [[12, 12, 9]],
}

export type SgIconName = keyof typeof PATHS

type Props = {
  name: SgIconName
  size: number
  look: IconLook
  testID?: string
}

/** A line symbol. Decorative: the control it sits in carries the label. */
export const SgIcon: React.FC<Props> = ({ name, size, look, testID }) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={look.color}
    strokeWidth={look.strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    testID={testID ?? `sg-icon-${name}`}
  >
    {(CIRCLES[name] ?? []).map(([cx, cy, r]) => (
      <Circle key={`${cx}-${cy}-${r}`} cx={cx} cy={cy} r={r} />
    ))}
    {PATHS[name].map((d) => (
      <Path key={d} d={d} />
    ))}
  </Svg>
)

/** The three dots of More, filled rather than drawn. */
export const MoreDots: React.FC<{ size: number; color: string }> = ({ size, color }) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={color}
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    testID="sg-icon-more"
  >
    <Circle cx={5} cy={12} r={2} />
    <Circle cx={12} cy={12} r={2} />
    <Circle cx={19} cy={12} r={2} />
  </Svg>
)
