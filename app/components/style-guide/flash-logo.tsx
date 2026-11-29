import React from "react"
import { StyleSheet } from "react-native"
import Svg, {
  Defs,
  FeGaussianBlur,
  Filter,
  G,
  LinearGradient,
  Mask,
  Path,
  Rect,
  Stop,
} from "react-native-svg"

import { useStyleGuide } from "@app/rne-theme/style-guide"

/**
 * The glass Flash wordmark, redrawn from exact shapes
 * (design: Logo-Final, as placed on the approved home boards).
 *
 * Bevel on Porcelain, Lit-from-within on Obsidian (owner, 2026-11-28). This
 * is the header rendering: the large rendering's sparkle is left out.
 */

/** The letters F, l, a and h as one stroked path. */
const LETTERS =
  "M64 396V190A70 70 0 0 1 204 190M64 290H142M327 120V396M538 396A88 88 0 1 1 626 308V396M959 120V396M959 290A70 70 0 0 1 1099 290V396"
/** The bolt that stands for the s. */
const BOLT = "M790 190L754 290H842L802 400"
/** The bevel's highlight line along the letters. */
const LETTER_LIGHT =
  "M36.72 411.75A31.5 31.5 0 0 1 32.5 396V190A101.5 101.5 0 0 1 184.75 102.1M167.34 170.75A38.5 38.5 0 0 1 172.5 190A31.5 31.5 0 0 0 176.72 205.75M100 258.5H142A31.5 31.5 0 0 1 157.75 262.72M299.72 411.75A31.5 31.5 0 0 1 295.5 396V120A31.5 31.5 0 0 1 342.75 92.72M434.51 367.75A119.5 119.5 0 0 1 597.75 204.51M553.75 368.72A31.5 31.5 0 0 0 538 364.5A56.5 56.5 0 0 1 509.75 356.93M586.93 279.75A56.5 56.5 0 0 1 594.5 308V396A31.5 31.5 0 0 0 598.72 411.75M931.72 411.75A31.5 31.5 0 0 1 927.5 396V120A31.5 31.5 0 0 1 974.75 92.72M994.28 194.62A101.5 101.5 0 0 1 1079.75 202.1M1062.34 270.75A38.5 38.5 0 0 1 1067.5 290V396A31.5 31.5 0 0 0 1071.72 411.75"
/** The bevel's highlight line along the bolt. */
const BOLT_LIGHT =
  "M801 170.95A22 22 0 0 0 769.3 182.55L733.3 282.55A22 22 0 0 0 734.06 299.3M790 268H842A22 22 0 0 1 853 270.95M809.5 315L781.32 392.48A22 22 0 0 0 782.95 411"
/** The emerald light inside each bottom curve (Lit only). */
const BOTTOM_LIGHTS = [
  "M94.53 401.38A31 31 0 0 1 46.22 421.39",
  "M357.53 401.38A31 31 0 0 1 309.22 421.39",
  "M568.53 401.38A31 31 0 0 1 538 427A119 119 0 0 1 469.74 405.48",
  "M656.53 401.38A31 31 0 0 1 608.22 421.39",
  "M989.53 401.38A31 31 0 0 1 941.22 421.39",
  "M1129.53 401.38A31 31 0 0 1 1081.22 421.39",
]

const line = {
  fill: "none",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const

type Props = {
  /** Width in points; the height follows at the wordmark's proportions. */
  width?: number
  testID?: string
}

/** The shared gradients and the two masks that cut the bevel's edge. */
const SharedDefs: React.FC = () => (
  <>
    <LinearGradient
      id="lgfY"
      gradientUnits="userSpaceOnUse"
      x1={722}
      y1={158}
      x2={874}
      y2={432}
    >
      <Stop offset={0} stopColor="#FFF7A6" />
      <Stop offset={0.35} stopColor="#FFEB2E" />
      <Stop offset={0.7} stopColor="#FFD400" />
      <Stop offset={1} stopColor="#F2B300" />
    </LinearGradient>
    <LinearGradient
      id="lgfG"
      gradientUnits="userSpaceOnUse"
      x1={0}
      y1={158}
      x2={0}
      y2={440}
    >
      <Stop offset={0} stopColor="#4BE77C" />
      <Stop offset={0.55} stopColor="#13A94A" />
      <Stop offset={1} stopColor="#06702F" />
    </LinearGradient>
    <Mask id="lgfMs" maskUnits="userSpaceOnUse" x={0} y={0} width={1160} height={520}>
      <Path d={LETTERS} {...line} stroke="#FFFFFF" strokeWidth={74} />
      <Path d={LETTERS} {...line} stroke="#000000" strokeWidth={69} />
      <Path
        d={LETTERS}
        {...line}
        stroke="#000000"
        strokeWidth={72}
        translate={[-12, -12]}
      />
    </Mask>
    <Mask id="lgfMc" maskUnits="userSpaceOnUse" x={0} y={0} width={1160} height={520}>
      <Path d={BOLT} {...line} stroke="#FFFFFF" strokeWidth={60} />
      <Path d={BOLT} {...line} stroke="#000000" strokeWidth={55} />
      <Path d={BOLT} {...line} stroke="#000000" strokeWidth={51} translate={[-9, -9]} />
    </Mask>
  </>
)

/** Bevel: dark glass letters with a cut edge, for light backgrounds. */
const Bevel: React.FC = () => (
  <>
    <Defs>
      <SharedDefs />
      <LinearGradient
        id="lgfSh"
        gradientUnits="userSpaceOnUse"
        x1={0}
        y1={76}
        x2={0}
        y2={440}
      >
        <Stop offset={0} stopColor="#FFFFFF" stopOpacity={1} />
        <Stop offset={1} stopColor="#FFFFFF" stopOpacity={0.6} />
      </LinearGradient>
      <LinearGradient
        id="lgfEl"
        gradientUnits="userSpaceOnUse"
        x1={0}
        y1={76}
        x2={0}
        y2={440}
      >
        <Stop offset={0} stopColor="#4A515B" />
        <Stop offset={0.45} stopColor="#1A1D22" />
        <Stop offset={1} stopColor="#0B0C0E" />
      </LinearGradient>
    </Defs>
    <Path
      d={LETTERS}
      {...line}
      stroke="#0F1216"
      strokeOpacity={0.12}
      strokeWidth={88}
      translate={[0, 10]}
    />
    <Path d={LETTERS} {...line} stroke="#000000" strokeWidth={88} />
    <Path d={LETTERS} {...line} stroke="url(#lgfEl)" strokeWidth={80} />
    <Rect
      x={0}
      y={56}
      width={1160}
      height={410}
      fill="#9AA3AE"
      fillOpacity={0.55}
      mask="url(#lgfMs)"
    />
    <Path d={LETTER_LIGHT} {...line} stroke="url(#lgfSh)" strokeWidth={7} />
    <Path
      d={BOLT}
      {...line}
      stroke="#0F1216"
      strokeOpacity={0.2}
      strokeWidth={64}
      translate={[-26, 20]}
    />
    <Path d={BOLT} {...line} stroke="url(#lgfG)" strokeWidth={64} translate={[-14, 10]} />
    <Path d={BOLT} {...line} stroke="url(#lgfY)" strokeWidth={64} />
    <Rect
      x={0}
      y={56}
      width={1160}
      height={410}
      fill="#C98F00"
      fillOpacity={0.75}
      mask="url(#lgfMc)"
    />
    <Path
      d={BOLT_LIGHT}
      {...line}
      stroke="#FFFFFF"
      strokeOpacity={0.92}
      strokeWidth={6}
    />
  </>
)

/** Lit from within: pale glass letters lit by emerald, for dark backgrounds. */
const Lit: React.FC = () => (
  <>
    <Defs>
      <SharedDefs />
      <LinearGradient
        id="lgfEd"
        gradientUnits="userSpaceOnUse"
        x1={0}
        y1={76}
        x2={0}
        y2={440}
      >
        <Stop offset={0} stopColor="#FFFFFF" />
        <Stop offset={0.55} stopColor="#E8EDF0" />
        <Stop offset={1} stopColor="#A6DCC8" />
      </LinearGradient>
      <LinearGradient id="lgfSm" x1={0} y1={0} x2={1} y2={0}>
        <Stop offset={0} stopColor="#007856" />
        <Stop offset={0.5} stopColor="#2FD99C" />
        <Stop offset={1} stopColor="#007856" />
      </LinearGradient>
      <Filter id="lgfCa" x="-20%" y="-60%" width="140%" height="220%">
        <FeGaussianBlur stdDeviation={14} />
      </Filter>
      <Filter id="lgfGl" x="-150%" y="-40%" width="400%" height="180%">
        <FeGaussianBlur stdDeviation={16} />
      </Filter>
    </Defs>
    <Path
      d={LETTERS}
      {...line}
      stroke="#00A06F"
      strokeOpacity={0.5}
      strokeWidth={84}
      translate={[0, 24]}
      filter="url(#lgfCa)"
    />
    <Path
      d={BOLT}
      {...line}
      stroke="#FFD400"
      strokeOpacity={0.55}
      strokeWidth={70}
      filter="url(#lgfGl)"
    />
    <Path d={LETTERS} {...line} stroke="#7F8894" strokeWidth={88} />
    <Path d={LETTERS} {...line} stroke="url(#lgfEd)" strokeWidth={80} />
    <Rect
      x={0}
      y={56}
      width={1160}
      height={410}
      fill="#6E7782"
      fillOpacity={0.85}
      mask="url(#lgfMs)"
    />
    <G fill="none" strokeLinecap="round" strokeWidth={6} stroke="url(#lgfSm)">
      {BOTTOM_LIGHTS.map((d) => (
        <Path key={d} d={d} />
      ))}
    </G>
    <Path d={LETTER_LIGHT} {...line} stroke="#9AA3AE" strokeWidth={11} />
    <Path d={LETTER_LIGHT} {...line} stroke="#FFFFFF" strokeWidth={7} />
    <Path d={BOLT} {...line} stroke="url(#lgfG)" strokeWidth={64} translate={[-14, 10]} />
    <Path d={BOLT} {...line} stroke="url(#lgfY)" strokeWidth={64} />
    <Path d={BOLT} {...line} stroke="#FFF26E" strokeWidth={34} />
    <Path d={BOLT} {...line} stroke="#FFFDE6" strokeWidth={16} />
    <Rect
      x={0}
      y={56}
      width={1160}
      height={410}
      fill="#C98F00"
      fillOpacity={0.75}
      mask="url(#lgfMc)"
    />
    <Path
      d={BOLT_LIGHT}
      {...line}
      stroke="#FFFFFF"
      strokeOpacity={0.92}
      strokeWidth={6}
    />
  </>
)

/** The Flash logo for the theme in force, named "Flash" for screen readers. */
export const FlashLogo: React.FC<Props> = ({ width, testID }) => {
  const sg = useStyleGuide()
  const w = width ?? sg.size.logo.width
  const h = (w * sg.size.logo.height) / sg.size.logo.width
  return (
    <Svg
      width={w}
      height={h}
      viewBox="0 56 1160 410"
      accessible
      accessibilityRole="image"
      accessibilityLabel="Flash"
      testID={testID ?? `flash-logo-${sg.logo}`}
      style={sg.logo === "lit" ? styles.glowRoom : undefined}
    >
      {sg.logo === "lit" ? <Lit /> : <Bevel />}
    </Svg>
  )
}

const styles = StyleSheet.create({
  // The Lit glows reach past the letters.
  glowRoom: {
    overflow: "visible",
  },
})
