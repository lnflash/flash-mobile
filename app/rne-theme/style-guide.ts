/**
 * The style guide's design values: Porcelain (light) and Obsidian (dark).
 *
 * Every page upgraded to the style guide takes its colours, surfaces, edge
 * highlights, shadows, corner sizes, spacing and type from here, through the
 * shared components in app/components/style-guide. A screen never writes one
 * of these values by hand. The rules a page must follow are in
 * docs/style-guide.md.
 *
 * Shadows are CSS box-shadow strings, drawn by React Native's `boxShadow`
 * style (New Architecture). An "inset" shadow is an edge highlight drawn
 * inside the surface; `Surface` draws it above the surface's gradient.
 */
import { useTheme } from "@rneui/themed"

/** A linear gradient: colours, their stops, and its CSS angle in degrees. */
export type Gradient = {
  colors: string[]
  locations?: number[]
  angle: number
}

/** One kind of surface: its fill, its edge and its depth. */
export type SurfaceLook = {
  radius: number
  fill?: string
  gradient?: Gradient
  borderColor: string
  /** Outer shadows, a CSS box-shadow list. */
  shadow?: string
  /** Edge highlights inside the surface, a CSS box-shadow list of insets. */
  inset?: string
}

/** A line icon's colour and stroke. */
export type IconLook = { color: string; strokeWidth: number }

/** A four-point glint: its fill, and an outline where it sits on a pale field. */
export type GlintLook = { fill: string; stroke?: string }

const font = {
  regular: "Inter-Regular",
  medium: "Inter-Medium",
  semibold: "Inter-SemiBold",
  bold: "Inter-Bold",
} as const

export type FontWeight = keyof typeof font

/** Type sizes. `tracking` is letter spacing in points. */
const type = {
  balance: { size: 56, tracking: -2.4, lineHeight: 64 },
  balanceFraction: { size: 30, tracking: -1 },
  button: { size: 16 },
  label: { size: 15 },
  rowTitle: { size: 14, lineHeight: 18 },
  caption: { size: 12, lineHeight: 16 },
} as const

const space = {
  xs: 4,
  tight: 6,
  sm: 8,
  md: 10,
  lg: 12,
  xl: 16,
  xxl: 18,
  page: 20,
} as const

/** Sizes of the shared parts, in points. Every touch target is 48 or more. */
const size = {
  headerHeight: 64,
  headerButton: 48,
  actionHeight: 64,
  heroHeight: 288,
  heroInset: 7,
  switchThumbWidth: 92,
  switchThumbHeight: 58,
  switchPadding: 5,
  coinSelected: 36,
  coinIdle: 32,
  cardPillHeight: 48,
  cardPicture: { width: 52, height: 33, radius: 5 },
  promptHeight: 56,
  promptBadge: 36,
  listHeaderHeight: 48,
  rowHeight: 56,
  rowAvatar: 38,
  rowBadge: 18,
  tabBarHeight: 68,
  tabItemHeight: 48,
  logo: { width: 91, height: 32 },
  moreItemWidth: 80,
  icon: {
    header: 24,
    action: 28,
    more: 22,
    seeAll: 20,
    prompt: 18,
    row: 18,
    rowBadge: 10,
    tab: 26,
  },
  glint: { hero: 15, button: 12, picture: 10 },
} as const

const idleCoinOpacity = 0.6

export const porcelain = {
  mode: "light" as "light" | "dark",
  font,
  type,
  space,
  size,
  idleCoinOpacity,
  color: {
    page: "#ECEEF2",
    text: "#0F1216",
    balance: "#0F1216",
    textMuted: "#5E6470",
    fraction: "#5E6470",
    accent: "#007856",
    accentText: "#006B4D",
    accentOnFill: "#FFFFFF",
    divider: "#EEF0F3",
  },
  headerButton: {
    radius: 24,
    gradient: { colors: ["#FFFFFF", "#E1E5EA"], angle: 145 },
    borderColor: "#FFFFFF",
    shadow: "0px 2px 6px rgba(16, 24, 40, 0.12)",
    inset: "inset 0px -1px 0px rgba(0, 0, 0, 0.06)",
  } as SurfaceLook,
  headerIcon: { color: "#0F1216", strokeWidth: 1.8 } as IconLook,
  hero: {
    surface: {
      radius: 36,
      gradient: {
        colors: ["#FFFFFF", "#F4F6F9", "#E2E7ED"],
        locations: [0, 0.5, 1],
        angle: 165,
      },
      borderColor: "#FFFFFF",
      shadow:
        "0px 2px 4px rgba(15, 23, 42, 0.05), 0px 12px 24px rgba(15, 23, 42, 0.08), 0px 32px 64px rgba(15, 23, 42, 0.12)",
      inset:
        "inset 0px 1.5px 0px #FFFFFF, inset 0px 0px 0px 1px rgba(255, 255, 255, 0.8), inset 0px -1px 0px rgba(15, 20, 30, 0.07)",
    } as SurfaceLook,
    /** The band of light across the card. */
    sheen: {
      colors: [
        "rgba(255, 255, 255, 0)",
        "rgba(255, 255, 255, 1)",
        "rgba(255, 255, 255, 0)",
      ],
      width: 190,
      height: 580,
      top: -130,
      left: -50,
      rotate: "28deg",
    },
    /** A bright line along the top edge; Porcelain has none. */
    edgeLine: null as string[] | null,
    ring: {
      radius: 30,
      borderColor: "rgba(15, 23, 42, 0.07)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.9)" as string | undefined,
    },
    glint: { fill: "#9EA7B4" } as GlintLook,
    glintTop: 20,
    glintRight: 26,
    /** The switch sits this much above the card's centre line. */
    switchLift: -12,
  },
  switchTrack: {
    radius: 34,
    fill: "rgba(15, 23, 42, 0.06)",
    borderColor: "rgba(15, 23, 42, 0)",
    inset: "inset 0px 1px 2px rgba(15, 23, 42, 0.12)",
    shadow: "0px 1px 0px #FFFFFF",
  } as SurfaceLook,
  switchThumb: {
    radius: 29,
    gradient: { colors: ["#FFFFFF", "#EFF2F5"], angle: 180 },
    borderColor: "#FFFFFF",
    shadow: "0px 1px 2px rgba(15, 23, 42, 0.14), 0px 4px 10px rgba(15, 23, 42, 0.08)",
    inset: "inset 0px 1.5px 0px #FFFFFF",
  } as SurfaceLook,
  coinShadow: "0px 1px 2px rgba(15, 23, 42, 0.3)",
  cardPill: {
    surface: {
      radius: 24,
      fill: "rgba(255, 255, 255, 0.75)",
      borderColor: "rgba(15, 23, 42, 0.08)",
      shadow: "0px 2px 6px rgba(15, 23, 42, 0.06)",
      inset: "inset 0px 1px 0px #FFFFFF",
    } as SurfaceLook,
    pictureShadow:
      "0px 0px 0px 1px rgba(255, 255, 255, 0.95), 0px 2px 5px rgba(15, 23, 42, 0.22)",
    glint: { fill: "#FFFFFF", stroke: "#C9D0DA" } as GlintLook,
  },
  primaryButton: {
    surface: {
      radius: 32,
      gradient: { colors: ["#078560", "#00664A"], angle: 180 },
      borderColor: "#00573F",
      shadow: "0px 1px 2px rgba(0, 0, 0, 0.10), 0px 8px 18px rgba(0, 120, 86, 0.28)",
      inset:
        "inset 0px 1px 0px rgba(255, 255, 255, 0.4), inset 0px -2px 0px rgba(0, 0, 0, 0.15)",
    } as SurfaceLook,
    text: "#FFFFFF",
    weight: "semibold" as FontWeight,
    icon: { color: "#FFFFFF", strokeWidth: 2.4 } as IconLook,
    glint: { fill: "#FFFFFF", stroke: "#BFE8D9" } as GlintLook,
  },
  secondaryButton: {
    surface: {
      radius: 32,
      gradient: { colors: ["#FFFFFF", "#F1F3F6"], angle: 180 },
      borderColor: "rgba(15, 23, 42, 0.08)",
      shadow: "0px 1px 2px rgba(15, 23, 42, 0.06), 0px 6px 14px rgba(15, 23, 42, 0.06)",
      inset: "inset 0px 1px 0px #FFFFFF",
    } as SurfaceLook,
    text: "#0F1216",
    weight: "semibold" as FontWeight,
    icon: { color: "#0F1216", strokeWidth: 2.4 } as IconLook,
  },
  prompt: {
    surface: {
      radius: 28,
      fill: "rgba(255, 255, 255, 0.72)",
      borderColor: "#FFFFFF",
      shadow:
        "0px 0px 0px 1px rgba(0, 120, 86, 0.2), 0px 4px 12px rgba(15, 23, 42, 0.05)",
    } as SurfaceLook,
    badgeBorder: "rgba(0, 120, 86, 0.35)",
    icon: { color: "#007856", strokeWidth: 2 } as IconLook,
    trailing: { color: "#5E6470", strokeWidth: 2 } as IconLook,
  },
  list: {
    surface: {
      radius: 28,
      fill: "#FFFFFF",
      borderColor: "#FFFFFF",
      shadow: "0px 1px 2px rgba(15, 23, 42, 0.04), 0px 10px 30px rgba(15, 23, 42, 0.06)",
    } as SurfaceLook,
    headerIcon: { color: "#0F1216", strokeWidth: 2 } as IconLook,
    seeAll: { color: "#007856", strokeWidth: 2.2 } as IconLook,
  },
  row: {
    avatarFill: "#F3F5F8",
    avatarBorder: "rgba(15, 23, 42, 0.06)",
    glyph: { color: "#3A404C", strokeWidth: 1.9 } as IconLook,
    badgeRing: "#FFFFFF",
    badgeArrowStroke: 3.5,
    inBadge: "#007856",
    inArrow: "#FFFFFF",
    outBadge: "#0F1216",
    outArrow: "#FFFFFF",
    inAmount: "#006B4D",
    outAmount: "#0F1216",
  },
  tabBar: {
    surface: {
      radius: 34,
      fill: "rgba(255, 255, 255, 0.9)",
      borderColor: "#FFFFFF",
      shadow:
        "0px 0px 0px 1px rgba(15, 23, 42, 0.06), 0px 10px 30px rgba(15, 23, 42, 0.12)",
      inset: "inset 0px 1px 0px #FFFFFF",
    } as SurfaceLook,
    activeFill: "rgba(0, 120, 86, 0.12)",
    active: { color: "#006B4D", strokeWidth: 2.2 } as IconLook,
    idle: { color: "#5E6470", strokeWidth: 1.8 } as IconLook,
  },
  /** The sheet that More opens. */
  sheet: {
    surface: {
      radius: 28,
      fill: "#F7F8FA",
      borderColor: "#FFFFFF",
      shadow: "0px -10px 30px rgba(15, 23, 42, 0.12)",
    } as SurfaceLook,
    scrim: "rgba(15, 18, 22, 0.4)",
  },
  logo: "bevel" as "bevel" | "lit",
}

export type StyleGuide = typeof porcelain

export const obsidian: StyleGuide = {
  mode: "dark",
  font,
  type,
  space,
  size,
  idleCoinOpacity,
  color: {
    page: "#050607",
    text: "#F4F5F7",
    balance: "#FFFFFF",
    textMuted: "#A3A8B3",
    fraction: "#8E949F",
    accent: "#3FD3A0",
    accentText: "#3FD3A0",
    accentOnFill: "#03140E",
    divider: "rgba(255, 255, 255, 0.06)",
  },
  headerButton: {
    radius: 24,
    gradient: { colors: ["#2C3037", "#111318"], angle: 145 },
    borderColor: "rgba(255, 255, 255, 0.14)",
    inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.2)",
  },
  headerIcon: { color: "#F4F5F7", strokeWidth: 1.8 },
  hero: {
    surface: {
      radius: 36,
      gradient: {
        colors: ["#1F242A", "#0F1114", "#08090B"],
        locations: [0, 0.58, 1],
        angle: 160,
      },
      borderColor: "rgba(255, 255, 255, 0.12)",
      shadow: "0px 0px 0px 1px rgba(0, 0, 0, 0.6), 0px 30px 60px rgba(0, 0, 0, 0.65)",
      inset:
        "inset 0px 1.5px 0px rgba(255, 255, 255, 0.3), inset 0px 0px 0px 1px rgba(255, 255, 255, 0.04), inset 0px -1px 0px rgba(255, 255, 255, 0.05)",
    },
    sheen: {
      colors: [
        "rgba(255, 255, 255, 0)",
        "rgba(255, 255, 255, 0.12)",
        "rgba(255, 255, 255, 0)",
      ],
      width: 160,
      height: 580,
      top: -140,
      left: -40,
      rotate: "32deg",
    },
    edgeLine: [
      "rgba(255, 255, 255, 0)",
      "rgba(255, 255, 255, 0.95)",
      "rgba(255, 255, 255, 0)",
    ],
    ring: {
      radius: 30,
      borderColor: "rgba(63, 211, 160, 0.22)",
      inset: undefined,
    },
    glint: { fill: "#FFFFFF" },
    glintTop: 19,
    glintRight: 26,
    switchLift: -12,
  },
  switchTrack: {
    radius: 34,
    fill: "rgba(255, 255, 255, 0.05)",
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  switchThumb: {
    radius: 29,
    gradient: { colors: ["#3C414A", "#23272D"], angle: 180 },
    borderColor: "rgba(255, 255, 255, 0.18)",
    shadow: "0px 4px 10px rgba(0, 0, 0, 0.5)",
    inset: "inset 0px 1.5px 0px rgba(255, 255, 255, 0.32)",
  },
  coinShadow: "0px 1px 3px rgba(0, 0, 0, 0.6)",
  cardPill: {
    surface: {
      radius: 24,
      fill: "rgba(255, 255, 255, 0.06)",
      borderColor: "rgba(255, 255, 255, 0.12)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.12)",
    },
    pictureShadow:
      "0px 0px 0px 1px rgba(255, 255, 255, 0.35), 0px 2px 6px rgba(0, 0, 0, 0.6)",
    glint: { fill: "#FFFFFF" },
  },
  primaryButton: {
    surface: {
      radius: 32,
      gradient: { colors: ["#46E0AC", "#0E9E6E"], angle: 180 },
      borderColor: "rgba(255, 255, 255, 0.3)",
      shadow:
        "0px 0px 0px 1px rgba(63, 211, 160, 0.25), 0px 10px 26px rgba(30, 200, 140, 0.3)",
      inset:
        "inset 0px 1px 0px rgba(255, 255, 255, 0.6), inset 0px -2px 0px rgba(0, 0, 0, 0.18)",
    },
    text: "#03140E",
    weight: "bold",
    icon: { color: "#03140E", strokeWidth: 2.5 },
    glint: { fill: "#FFFFFF" },
  },
  secondaryButton: {
    surface: {
      radius: 32,
      gradient: { colors: ["#25292F", "#15181C"], angle: 180 },
      borderColor: "rgba(255, 255, 255, 0.12)",
      shadow: "0px 8px 20px rgba(0, 0, 0, 0.5)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.16)",
    },
    text: "#F4F5F7",
    weight: "semibold",
    icon: { color: "#F4F5F7", strokeWidth: 2.4 },
  },
  prompt: {
    surface: {
      radius: 28,
      fill: "rgba(63, 211, 160, 0.05)",
      borderColor: "rgba(63, 211, 160, 0.38)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.06)",
    },
    badgeBorder: "rgba(63, 211, 160, 0.55)",
    icon: { color: "#3FD3A0", strokeWidth: 2 },
    trailing: { color: "#A3A8B3", strokeWidth: 2 },
  },
  list: {
    surface: {
      radius: 28,
      gradient: { colors: ["#121418", "#0B0C0F"], angle: 180 },
      borderColor: "rgba(255, 255, 255, 0.08)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.08)",
    },
    headerIcon: { color: "#F4F5F7", strokeWidth: 2 },
    seeAll: { color: "#3FD3A0", strokeWidth: 2.2 },
  },
  row: {
    avatarFill: "rgba(255, 255, 255, 0.05)",
    avatarBorder: "rgba(255, 255, 255, 0.1)",
    glyph: { color: "#C9CDD4", strokeWidth: 1.9 },
    badgeRing: "#0F1114",
    badgeArrowStroke: 3.5,
    inBadge: "#3FD3A0",
    inArrow: "#03140E",
    outBadge: "#F4F5F7",
    outArrow: "#050607",
    inAmount: "#3FD3A0",
    outAmount: "#F4F5F7",
  },
  tabBar: {
    surface: {
      radius: 34,
      fill: "rgba(24, 26, 31, 0.94)",
      borderColor: "rgba(255, 255, 255, 0.10)",
      shadow: "0px 12px 30px rgba(0, 0, 0, 0.6)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.14)",
    },
    activeFill: "rgba(63, 211, 160, 0.14)",
    active: { color: "#3FD3A0", strokeWidth: 2.2 },
    idle: { color: "#9CA2AD", strokeWidth: 1.8 },
  },
  sheet: {
    surface: {
      radius: 28,
      gradient: { colors: ["#16191E", "#0B0C0F"], angle: 180 },
      borderColor: "rgba(255, 255, 255, 0.10)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.14)",
    },
    scrim: "rgba(0, 0, 0, 0.6)",
  },
  logo: "lit",
}

/** The style guide for a theme mode. */
export const styleGuideFor = (mode: string | undefined): StyleGuide =>
  mode === "dark" ? obsidian : porcelain

/** The style guide for the theme in force: Porcelain in light mode, Obsidian in dark. */
export const useStyleGuide = (): StyleGuide => styleGuideFor(useTheme().theme.mode)

/**
 * A CSS gradient angle as react-native-linear-gradient's start and end
 * points: 180 runs top to bottom, 90 left to right.
 */
export const gradientPoints = (angle: number) => {
  const rad = (angle * Math.PI) / 180
  const dx = Math.sin(rad) / 2
  const dy = -Math.cos(rad) / 2
  const round = (n: number) => Math.round(n * 1000) / 1000
  return {
    start: { x: round(0.5 - dx), y: round(0.5 - dy) },
    end: { x: round(0.5 + dx), y: round(0.5 + dy) },
  }
}
