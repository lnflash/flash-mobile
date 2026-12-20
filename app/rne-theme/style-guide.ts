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
  /** The username under the logo on Home: small and quiet. */
  handle: { size: 11, lineHeight: 14, tracking: 0.2 },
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
  recipientDisc: 44,
  tabBarHeight: 68,
  tabItemHeight: 48,
  logo: { width: 91, height: 32 },
  moreItemWidth: 80,
  /** The islands More opens, at full size; the cards shrink on a short screen. */
  moreIslands: {
    edge: 16,
    gap: 14,
    width: 358,
    groupWidth: 330,
    cardWidth: 148,
    cardMinWidth: 96,
    cardGap: 12,
    cardPadTop: 18,
    cardPadSide: 14,
    cardLabelGap: 10,
    cardLabelBottom: 16,
    toolWidth: 100,
    toolPadTop: 14,
    toolPadBottom: 12,
    tile: 56,
    tileIcon: 30,
    toolLabelGap: 6,
    pillHeight: 52,
    pillPadV: 12,
    pillGap: 10,
    coin: 30,
    sparkle: 28,
    switchWidth: 44,
    switchHeight: 28,
    switchPad: 3,
    thumb: 22,
    close: 56,
    closeIcon: 22,
    closeGap: 20,
    rise: 24,
    labelSize: 15,
    labelLine: 20,
    toolLabelSize: 13,
    toolLabelLine: 16,
    /** The largest text size the labels take, as a multiple of the design's. */
    maxFontScale: 1.4,
    toolMaxFontScale: 1.3,
  },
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
  /**
   * The username under the logo on Home: its widest line, its gap below the
   * logo, the touch target's height (it ends at the header row's foot and
   * grows up over the logo), and the target's least width, for a short name.
   */
  handle: { maxWidth: 180, gap: 1, touch: 48, touchMinWidth: 48 },
} as const

const idleCoinOpacity = 0.6

/** A control that is off is drawn at this opacity. */
const disabledOpacity = 0.45

/**
 * The Visa card is black metal on either page: anodised black lit from the top
 * left, a crisp lit edge, a sweep of light, a platinum chip, light metal type.
 * Only how it stands on the page (shadow, rim) changes with the mode.
 */
const blackMetal = {
  edge: [
    "rgba(255, 255, 255, 0.85)",
    "rgba(255, 255, 255, 0)",
    "rgba(255, 255, 255, 0.2)",
  ],
  /** The crisp band that sweeps across the card. */
  specular: [
    "rgba(255, 255, 255, 0)",
    "rgba(255, 255, 255, 0.34)",
    "rgba(255, 255, 255, 0)",
  ],
  /** The soft light that follows a tilt. */
  glow: ["rgba(255, 255, 255, 0)", "rgba(255, 255, 255, 0.12)", "rgba(255, 255, 255, 0)"],
  /** Fine brushed lines. */
  grain: "rgba(255, 255, 255, 0.045)",
  ink: "#EEF1F5",
  inkMuted: "#B4BAC4",
  emboss: "rgba(0, 0, 0, 0.75)",
  chip: ["#CDD2D9", "#7F8690", "#B3B9C1", "#5A6069"],
  chipLine: "rgba(0, 0, 0, 0.45)",
  frost: {
    fill: "rgba(160, 192, 230, 0.36)",
    crystal: "rgba(222, 236, 255, 0.62)",
    text: "#F4F5F7",
  },
  /** Laid over the card while it cannot be used. */
  veil: "rgba(8, 9, 11, 0.5)",
}

/** The anodised black, lightest at the lit corner. */
const blackMetalGradient = {
  colors: ["#3E434B", "#1E2126", "#0A0B0E", "#24272D", "#101215"],
  locations: [0, 0.28, 0.55, 0.8, 1],
  angle: 120,
}

export const porcelain = {
  mode: "light" as "light" | "dark",
  font,
  type,
  space,
  size,
  idleCoinOpacity,
  disabledOpacity,
  color: {
    page: "#ECEEF2",
    text: "#0F1216",
    balance: "#0F1216",
    textMuted: "#5E6470",
    /** The username under the logo on Home. */
    handle: "#555B66",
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
  /** A person to pay: a lit pill as tall as Send and Receive, with a green disc. */
  recipient: {
    surface: {
      radius: 32,
      gradient: { colors: ["#FFFFFF", "#F1F3F6"], angle: 180 },
      borderColor: "rgba(15, 23, 42, 0.08)",
      shadow: "0px 1px 2px rgba(15, 23, 42, 0.08), 0px 6px 14px rgba(15, 23, 42, 0.08)",
      inset: "inset 0px 1px 0px #FFFFFF, inset 0px -2px 0px rgba(15, 23, 42, 0.05)",
    } as SurfaceLook,
    disc: {
      radius: 22,
      gradient: { colors: ["#078560", "#00664A"], angle: 180 },
      borderColor: "#00573F",
      shadow: "0px 3px 8px rgba(0, 120, 86, 0.32)",
      inset:
        "inset 0px 1px 0px rgba(255, 255, 255, 0.4), inset 0px -2px 0px rgba(0, 0, 0, 0.15)",
    } as SurfaceLook,
    initial: "#FFFFFF",
    arrow: { color: "#007856", strokeWidth: 2.2 } as IconLook,
  },
  row: {
    avatarFill: "#F3F5F8",
    avatarBorder: "rgba(15, 23, 42, 0.06)",
    glyph: { color: "#3A404C", strokeWidth: 1.9 } as IconLook,
    routeBadge: { backgroundColor: "#F6F8F7", borderColor: "#DDE5E1" },
    routeArrow: "#1B725C",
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
  /**
   * The islands More opens: glass groups over a pale veil. The veil is near
   * opaque because the app draws no blur; it stands in for frosted glass.
   */
  moreIslands: {
    veil: [
      "rgba(236, 238, 242, 0.9)",
      "rgba(240, 242, 245, 0.95)",
      "rgba(246, 247, 249, 0.97)",
    ],
    island: {
      radius: 32,
      gradient: {
        colors: [
          "rgba(255, 255, 255, 0.96)",
          "rgba(246, 248, 250, 0.9)",
          "rgba(232, 236, 241, 0.88)",
        ],
        locations: [0, 0.55, 1],
        angle: 160,
      },
      borderColor: "#FFFFFF",
      shadow: "0px 2px 4px rgba(15, 23, 42, 0.05), 0px 18px 40px rgba(15, 23, 42, 0.16)",
      inset: "inset 0px 1.5px 0px #FFFFFF, inset 0px -2px 4px rgba(15, 23, 42, 0.05)",
    } as SurfaceLook,
    toolsIsland: {
      radius: 30,
      gradient: {
        colors: ["rgba(255, 255, 255, 0.88)", "rgba(240, 243, 246, 0.82)"],
        angle: 170,
      },
      borderColor: "#FFFFFF",
      shadow: "0px 2px 4px rgba(15, 23, 42, 0.04), 0px 12px 28px rgba(15, 23, 42, 0.12)",
      inset: "inset 0px 1.5px 0px #FFFFFF",
    } as SurfaceLook,
    pill: {
      radius: 26,
      gradient: {
        colors: ["rgba(255, 255, 255, 0.94)", "rgba(241, 243, 246, 0.88)"],
        angle: 180,
      },
      borderColor: "#FFFFFF",
      shadow: "0px 2px 4px rgba(15, 23, 42, 0.04), 0px 10px 22px rgba(15, 23, 42, 0.12)",
      inset: "inset 0px 1.5px 0px #FFFFFF",
    } as SurfaceLook,
    tile: {
      radius: 28,
      gradient: {
        colors: ["#FFFFFF", "#F4F6F9", "#DDE2E9"],
        locations: [0, 0.45, 1],
        angle: 160,
      },
      borderColor: "#FFFFFF",
      shadow: "0px 2px 4px rgba(15, 23, 42, 0.08), 0px 8px 16px rgba(15, 23, 42, 0.10)",
      inset: "inset 0px 1.5px 0px #FFFFFF, inset 0px -2px 3px rgba(15, 23, 42, 0.08)",
    } as SurfaceLook,
    cardShadow: "0px 9px 14px rgba(15, 23, 42, 0.30)",
    switchOn: { colors: ["#078560", "#00664A"], angle: 180 } as Gradient,
    switchOff: "rgba(15, 23, 42, 0.16)",
    thumb: "#FFFFFF",
    thumbShadow: "0px 1px 2px rgba(15, 23, 42, 0.25)",
    sparkle: {
      colors: ["#FFF7A6", "#FFD400", "#C98F00"],
      stops: [0, 0.52, 1],
      stroke: "#A87400",
    },
  },
  /** The first-open screen: a dimmed home card above a tall frosted sheet. */
  firstOpen: {
    heroHeight: 232,
    sheetGap: 32,
    /** The parts above the sheet that do not respond are drawn this faint. */
    backdropOpacity: 0.3,
    pressedOpacity: 0.7,
    /** Frosted by a see-through fill: a true blur would need a new dependency. */
    sheet: {
      radius: 44,
      gradient: {
        colors: ["rgba(250, 251, 252, 0.8)", "rgba(244, 246, 249, 0.92)", "#F4F6F9"],
        locations: [0, 0.3, 0.6],
        angle: 180,
      },
      borderColor: "#FFFFFF",
      shadow: "0px -1px 0px rgba(15, 23, 42, 0.07), 0px -24px 48px rgba(15, 23, 42, 0.1)",
      inset: "inset 0px 2px 0px #FFFFFF",
    } as SurfaceLook,
    handle: { top: 10, width: 40, height: 5, radius: 3, color: "#C3C8D0" },
    logoWidth: 200,
    divider: ["rgba(15, 23, 42, 0)", "rgba(15, 23, 42, 0.1)", "rgba(15, 23, 42, 0)"],
    cardRow: {
      radius: 24,
      gradient: { colors: ["#F7FBF9", "#E9F3EE"], angle: 180 },
      borderColor: "rgba(0, 120, 86, 0.22)",
      shadow: "0px 1px 2px rgba(15, 23, 42, 0.06), 0px 6px 14px rgba(15, 23, 42, 0.06)",
      inset: "inset 0px 1px 0px #FFFFFF",
    } as SurfaceLook,
    cardRowHeight: 68,
    cardPictureWidth: 66,
    nfcIcon: 28,
  },
  /** The name screen's card: the avatar and its badge, the address, the field. */
  nameCard: {
    height: 200,
    errorRing: "rgba(198, 40, 40, 0.22)",
    danger: "#C62828",
    avatar: {
      size: 68,
      letterSize: 30,
      iconSize: 30,
      surface: {
        radius: 34,
        fill: "#F3F5F8",
        borderColor: "rgba(15, 23, 42, 0.08)",
        shadow: "0px 4px 12px rgba(15, 23, 42, 0.10)",
        inset: "inset 0px 1px 0px #FFFFFF",
      } as SurfaceLook,
      letter: "#007856",
      letterIdle: "#5E6470",
      icon: { color: "#5E6470", strokeWidth: 1.9 } as IconLook,
    },
    badge: {
      size: 28,
      offset: -4,
      border: 2,
      borderColor: "#FFFFFF",
      okFill: "#007856",
      okIcon: { color: "#FFFFFF", strokeWidth: 3.6 } as IconLook,
      okIconSize: 14,
      errorFill: "#C62828",
      errorIcon: { color: "#FFFFFF", strokeWidth: 4 } as IconLook,
      errorIconSize: 12,
    },
    pill: {
      height: 52,
      paddingLeft: 12,
      paddingRight: 20,
      normal: {
        radius: 26,
        fill: "rgba(255, 255, 255, 0.7)",
        borderColor: "rgba(15, 23, 42, 0.07)",
        shadow: "0px 2px 6px rgba(15, 23, 42, 0.05)",
        inset: "inset 0px 1px 0px #FFFFFF, inset 0px -1px 0px rgba(15, 23, 42, 0.04)",
      } as SurfaceLook,
      error: {
        radius: 26,
        fill: "#FDECEC",
        borderColor: "#E9A3A3",
        shadow: "0px 2px 6px rgba(198, 40, 40, 0.10)",
        inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.8)",
      } as SurfaceLook,
    },
    address: {
      size: 22,
      minSize: 15,
      fitChars: 18,
      nameTracking: -0.5,
      hostTracking: -0.4,
      name: "#0F1216",
      host: "#565C67",
      placeholder: "#8A909B",
      errorName: "#B3261E",
      errorHost: "#5E6470",
      caret: { width: 2, height: 24, color: "#007856" },
    },
    bolt: {
      width: 18,
      height: 30,
      green: ["#4BE77C", "#13A94A", "#06702F"],
      greenStops: [0, 0.55, 1],
      yellow: ["#FFF7A6", "#FFEB2E", "#FFD400", "#F2B300"],
      yellowStops: [0, 0.35, 0.7, 1],
      shadow: "rgba(15, 18, 22, 0.2)",
      edge: "rgba(201, 143, 0, 0.35)",
      light: "rgba(255, 255, 255, 0.6)",
      errorOpacity: 0.45,
    },
    label: { size: 18, tracking: -0.2, gap: 24, indent: 6 },
    field: {
      gap: 14,
      height: 64,
      border: 2,
      paddingLeft: 18,
      fill: "#FFFFFF",
      text: 20,
      placeholder: "#8A909B",
      idleBorder: "rgba(15, 23, 42, 0.10)",
      shadow: "0px 6px 14px rgba(15, 23, 42, 0.06)",
      okRing: "0px 0px 0px 4px rgba(0, 120, 86, 0.14)",
      errorRing: "0px 0px 0px 4px rgba(198, 40, 40, 0.14)",
      iconSize: 22,
      icon: { color: "#5E6470", strokeWidth: 1.9 } as IconLook,
      status: 44,
      statusIconSize: 22,
      okSoft: "#E3F3EC",
      okIcon: { color: "#007856", strokeWidth: 2.8 } as IconLook,
      errorSoft: "#FDECEC",
      errorIcon: { color: "#C62828", strokeWidth: 2.2 } as IconLook,
    },
  },
  /** The Visa card screen: the card's metal and light, its frost, the test tools. */
  visaCard: {
    ...blackMetal,
    /** On Porcelain the black card stands on a soft, deep shadow. */
    surface: {
      radius: 22,
      gradient: blackMetalGradient,
      // A dark rim on the light page; the lit contour comes from the edge.
      borderColor: "rgba(10, 11, 14, 0.85)",
      shadow:
        "0px 1px 2px rgba(15, 23, 42, 0.22), 0px 12px 24px rgba(15, 23, 42, 0.24), 0px 34px 64px rgba(15, 23, 42, 0.30)",
      inset:
        "inset 0px 1.5px 0px rgba(255, 255, 255, 0.4), inset 0px -1.5px 0px rgba(0, 0, 0, 0.7)",
    } as SurfaceLook,
    testOutline: "rgba(15, 23, 42, 0.22)",
    tag: { fill: "#FFFFFF", text: "#4B515C" },
    danger: "#C62828",
    dangerSoft: "#FDECEC",
    sheet: {
      backdrop: "rgba(15, 18, 22, 0.55)",
      frame: "#0F1216",
      track: "rgba(15, 23, 42, 0.10)",
    },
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
  disabledOpacity,
  color: {
    page: "#050607",
    text: "#F4F5F7",
    balance: "#FFFFFF",
    textMuted: "#A3A8B3",
    /** The username under the logo on Home. */
    handle: "#A3A8B3",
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
  recipient: {
    surface: {
      radius: 32,
      gradient: { colors: ["#25292F", "#15181C"], angle: 180 },
      borderColor: "rgba(255, 255, 255, 0.12)",
      shadow: "0px 6px 14px rgba(0, 0, 0, 0.5)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.16)",
    },
    disc: {
      radius: 22,
      gradient: { colors: ["#46E0AC", "#0E9E6E"], angle: 180 },
      borderColor: "rgba(255, 255, 255, 0.3)",
      shadow: "0px 3px 10px rgba(30, 200, 140, 0.35)",
      inset:
        "inset 0px 1px 0px rgba(255, 255, 255, 0.6), inset 0px -2px 0px rgba(0, 0, 0, 0.18)",
    },
    initial: "#03140E",
    arrow: { color: "#3FD3A0", strokeWidth: 2.2 },
  },
  row: {
    avatarFill: "rgba(255, 255, 255, 0.05)",
    avatarBorder: "rgba(255, 255, 255, 0.1)",
    glyph: { color: "#C9CDD4", strokeWidth: 1.9 },
    routeBadge: { backgroundColor: "#191E21", borderColor: "#292F32" },
    routeArrow: "#91E4CA",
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
  moreIslands: {
    veil: ["rgba(5, 6, 7, 0.86)", "rgba(8, 9, 11, 0.92)", "rgba(10, 11, 14, 0.96)"],
    island: {
      radius: 32,
      gradient: {
        colors: [
          "rgba(40, 44, 51, 0.97)",
          "rgba(26, 29, 34, 0.96)",
          "rgba(17, 19, 23, 0.96)",
        ],
        locations: [0, 0.55, 1],
        angle: 160,
      },
      borderColor: "rgba(255, 255, 255, 0.12)",
      shadow: "0px 2px 4px rgba(0, 0, 0, 0.4), 0px 18px 40px rgba(0, 0, 0, 0.6)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.16)",
    },
    toolsIsland: {
      radius: 30,
      gradient: {
        colors: ["rgba(37, 41, 47, 0.96)", "rgba(21, 24, 28, 0.95)"],
        angle: 170,
      },
      borderColor: "rgba(255, 255, 255, 0.12)",
      shadow: "0px 2px 4px rgba(0, 0, 0, 0.35), 0px 12px 28px rgba(0, 0, 0, 0.5)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.16)",
    },
    pill: {
      radius: 26,
      gradient: { colors: ["#25292F", "#15181C"], angle: 180 },
      borderColor: "rgba(255, 255, 255, 0.12)",
      shadow: "0px 2px 4px rgba(0, 0, 0, 0.35), 0px 10px 22px rgba(0, 0, 0, 0.5)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.16)",
    },
    tile: {
      radius: 28,
      gradient: {
        colors: ["#343941", "#1F2228", "#121418"],
        locations: [0, 0.45, 1],
        angle: 160,
      },
      borderColor: "rgba(255, 255, 255, 0.14)",
      shadow: "0px 2px 4px rgba(0, 0, 0, 0.4), 0px 8px 16px rgba(0, 0, 0, 0.45)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.2)",
    },
    cardShadow: "0px 10px 18px rgba(0, 0, 0, 0.6)",
    switchOn: { colors: ["#46E0AC", "#0E9E6E"], angle: 180 },
    switchOff: "rgba(255, 255, 255, 0.18)",
    thumb: "#FFFFFF",
    thumbShadow: "0px 1px 2px rgba(0, 0, 0, 0.5)",
    sparkle: {
      colors: ["#FFF7A6", "#FFD400", "#C98F00"],
      stops: [0, 0.52, 1],
      stroke: "#A87400",
    },
  },
  firstOpen: {
    heroHeight: 232,
    sheetGap: 32,
    backdropOpacity: 0.3,
    pressedOpacity: 0.7,
    sheet: {
      radius: 44,
      gradient: {
        colors: ["rgba(22, 25, 30, 0.82)", "rgba(15, 17, 21, 0.94)", "#0E1013"],
        locations: [0, 0.3, 0.6],
        angle: 180,
      },
      borderColor: "rgba(255, 255, 255, 0.16)",
      shadow: "0px -1px 0px rgba(0, 0, 0, 0.6), 0px -24px 56px rgba(0, 0, 0, 0.6)",
      inset: "inset 0px 1.5px 0px rgba(255, 255, 255, 0.16)",
    },
    handle: { top: 10, width: 40, height: 5, radius: 3, color: "#4A4F57" },
    logoWidth: 200,
    divider: [
      "rgba(255, 255, 255, 0)",
      "rgba(255, 255, 255, 0.12)",
      "rgba(255, 255, 255, 0)",
    ],
    cardRow: {
      radius: 24,
      gradient: { colors: ["#17201D", "#101513"], angle: 180 },
      borderColor: "rgba(63, 211, 160, 0.28)",
      shadow: "0px 8px 20px rgba(0, 0, 0, 0.5)",
      inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.12)",
    },
    cardRowHeight: 68,
    cardPictureWidth: 66,
    nfcIcon: 28,
  },
  /** The name screen's card: the avatar and its badge, the address, the field. */
  nameCard: {
    height: 200,
    errorRing: "rgba(229, 72, 77, 0.30)",
    danger: "#E5484D",
    avatar: {
      size: 68,
      letterSize: 30,
      iconSize: 30,
      surface: {
        radius: 34,
        fill: "rgba(255, 255, 255, 0.06)",
        borderColor: "rgba(255, 255, 255, 0.14)",
        shadow: "0px 6px 16px rgba(0, 0, 0, 0.5)",
        inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.14)",
      },
      letter: "#3FD3A0",
      letterIdle: "#A3A8B3",
      icon: { color: "#A3A8B3", strokeWidth: 1.9 },
    },
    badge: {
      size: 28,
      offset: -4,
      border: 2,
      borderColor: "#0F1114",
      okFill: "#3FD3A0",
      okIcon: { color: "#03140E", strokeWidth: 3.6 },
      okIconSize: 14,
      errorFill: "#E5484D",
      errorIcon: { color: "#FFFFFF", strokeWidth: 4 },
      errorIconSize: 12,
    },
    pill: {
      height: 52,
      paddingLeft: 12,
      paddingRight: 20,
      normal: {
        radius: 26,
        fill: "rgba(255, 255, 255, 0.06)",
        borderColor: "rgba(255, 255, 255, 0.12)",
        shadow: "0px 4px 12px rgba(0, 0, 0, 0.4)",
        inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.12)",
      },
      error: {
        radius: 26,
        fill: "rgba(229, 72, 77, 0.10)",
        borderColor: "rgba(229, 72, 77, 0.45)",
        shadow: "0px 4px 12px rgba(0, 0, 0, 0.4)",
        inset: "inset 0px 1px 0px rgba(255, 255, 255, 0.08)",
      },
    },
    address: {
      size: 22,
      minSize: 15,
      fitChars: 18,
      nameTracking: -0.5,
      hostTracking: -0.4,
      name: "#FFFFFF",
      host: "#A3A8B3",
      placeholder: "#6B717C",
      errorName: "#FF8A85",
      errorHost: "#8E949F",
      caret: { width: 2, height: 24, color: "#3FD3A0" },
    },
    bolt: {
      width: 18,
      height: 30,
      green: ["#4BE77C", "#13A94A", "#06702F"],
      greenStops: [0, 0.55, 1],
      yellow: ["#FFF7A6", "#FFEB2E", "#FFD400", "#F2B300"],
      yellowStops: [0, 0.35, 0.7, 1],
      shadow: "rgba(15, 18, 22, 0.2)",
      edge: "rgba(201, 143, 0, 0.35)",
      light: "rgba(255, 255, 255, 0.6)",
      errorOpacity: 0.45,
    },
    label: { size: 18, tracking: -0.2, gap: 24, indent: 6 },
    field: {
      gap: 14,
      height: 64,
      border: 2,
      paddingLeft: 18,
      fill: "#15181C",
      text: 20,
      placeholder: "#6B717C",
      idleBorder: "rgba(255, 255, 255, 0.12)",
      shadow: "inset 0px 1px 0px rgba(255, 255, 255, 0.08)",
      okRing: "0px 0px 0px 4px rgba(63, 211, 160, 0.16)",
      errorRing: "0px 0px 0px 4px rgba(229, 72, 77, 0.18)",
      iconSize: 22,
      icon: { color: "#A3A8B3", strokeWidth: 1.9 },
      status: 44,
      statusIconSize: 22,
      okSoft: "rgba(63, 211, 160, 0.14)",
      okIcon: { color: "#3FD3A0", strokeWidth: 2.8 },
      errorSoft: "rgba(229, 72, 77, 0.14)",
      errorIcon: { color: "#FF8A85", strokeWidth: 2.2 },
    },
  },
  visaCard: {
    ...blackMetal,
    /** On Obsidian the lit rim and a deep shadow part the card from the page. */
    surface: {
      radius: 22,
      gradient: blackMetalGradient,
      borderColor: "rgba(255, 255, 255, 0.2)",
      shadow:
        "0px 0px 0px 1px rgba(0, 0, 0, 0.6), 0px 0px 24px rgba(255, 255, 255, 0.05), 0px 18px 40px rgba(0, 0, 0, 0.75)",
      inset:
        "inset 0px 1px 0px rgba(255, 255, 255, 0.34), inset 0px -1px 0px rgba(0, 0, 0, 0.7)",
    },
    testOutline: "rgba(255, 255, 255, 0.24)",
    tag: { fill: "#15171B", text: "#BCC2CC" },
    danger: "#FF7A75",
    dangerSoft: "rgba(229, 72, 77, 0.14)",
    sheet: {
      backdrop: "rgba(0, 0, 0, 0.72)",
      frame: "#0B0C0F",
      track: "rgba(255, 255, 255, 0.12)",
    },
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
