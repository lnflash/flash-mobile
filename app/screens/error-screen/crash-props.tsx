import React, { useState } from "react"
import { StyleSheet, View } from "react-native"
import Animated, {
  Extrapolation,
  interpolate,
  SharedValue,
  useAnimatedStyle,
} from "react-native-reanimated"
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg"

import { FALL_MS, IDLE_MS, LEAVE_MS } from "./config"

/**
 * What flies, lands and circles around the bolt. Everything here moves by
 * transform and opacity alone, from the stage's few clocks, on the UI thread.
 */

const clamp = {
  extrapolateLeft: Extrapolation.CLAMP,
  extrapolateRight: Extrapolation.CLAMP,
}

const GOLD = "#FFD400"
const AMBER = "#FF9F0A"
const GREEN = "#2BD47F"
const INK = "#1B1405"
const WHITE = "#FFFFFF"
const STEEL = { light: "#E8EDF3", mid: "#A9B3C1", dark: "#5C6675" }

const STAR = `M${Array.from({ length: 10 }, (_, i) => {
  const a = (i * Math.PI) / 5 - Math.PI / 2
  const r = i % 2 ? 5.2 : 11
  return `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`
}).join("L")}Z`

const RAYS = Array.from({ length: 12 }, (_, i) => {
  const a = (i * Math.PI) / 6
  const at = (angle: number) =>
    `${(100 + 100 * Math.cos(angle)).toFixed(2)} ${(100 + 100 * Math.sin(angle)).toFixed(
      2,
    )}`
  return `M100 100L${at(a - 0.11)}L${at(a + 0.11)}Z`
}).join("")

/** Comic rays behind the bolt, turning slowly. */
export const Rays: React.FC<{ size: number }> = ({ size }) => (
  <Svg width={size} height={size} viewBox="0 0 200 200">
    <Defs>
      <RadialGradient
        id="crashRays"
        cx={100}
        cy={100}
        r={100}
        gradientUnits="userSpaceOnUse"
      >
        <Stop offset={0} stopColor={GOLD} stopOpacity={0.55} />
        <Stop offset={0.55} stopColor={AMBER} stopOpacity={0.2} />
        <Stop offset={1} stopColor={AMBER} stopOpacity={0} />
      </RadialGradient>
    </Defs>
    <Path d={RAYS} fill="url(#crashRays)" />
  </Svg>
)

/** Where the bolt came down: broken ground with its light leaking out. */
export const Crater: React.FC<{ width: number; ink: string }> = ({ width, ink }) => (
  <Svg width={width} height={width * 0.3} viewBox="0 0 200 60">
    <Defs>
      <RadialGradient id="crashCrater">
        <Stop offset={0} stopColor={GOLD} stopOpacity={0.95} />
        <Stop offset={0.4} stopColor={AMBER} stopOpacity={0.45} />
        <Stop offset={1} stopColor={AMBER} stopOpacity={0} />
      </RadialGradient>
    </Defs>
    <Ellipse cx={100} cy={30} rx={98} ry={29} fill="url(#crashCrater)" />
    <Path
      d="M100 30L80 26L66 31L44 24L30 27L10 21M66 31L52 38L34 38L22 44M100 30L88 40L74 42L64 52M100 30L120 25L134 30L154 22L172 26L190 20M134 30L148 37L168 36L182 42M100 30L114 41L128 43L136 53M100 30L104 44L98 56M80 26L72 17L60 15M120 25L130 16L144 13"
      fill="none"
      stroke={ink}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
)

let blobs = 0

/** A soft-edged oval: the bolt's shadow, and the dust it raises. */
export const Blob: React.FC<{ width: number; height: number; color: string }> = ({
  width,
  height,
  color,
}) => {
  const [id] = useState(() => `crashBlob${(blobs += 1)}`)
  return (
    <Svg width={width} height={height} viewBox="0 0 10 10" preserveAspectRatio="none">
      <Defs>
        <RadialGradient id={id}>
          <Stop offset={0} stopColor={color} stopOpacity={1} />
          <Stop offset={0.5} stopColor={color} stopOpacity={0.6} />
          <Stop offset={1} stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={5} cy={5} rx={5} ry={5} fill={`url(#${id})`} />
    </Svg>
  )
}

type Clocks = {
  /** Milliseconds since the screen opened. */
  t: SharedValue<number>
  /** 0 to 1, over and over. */
  idle: SharedValue<number>
  /** 0 to 1 through a poke. */
  poke: SharedValue<number>
  /** Milliseconds since Try again. */
  go: SharedValue<number>
}

const ORBIT = [
  { color: GOLD, edge: "#B97900" },
  { color: GREEN, edge: "#0B7A45" },
  { color: GOLD, edge: "#B97900" },
  { color: GREEN, edge: "#0B7A45" },
]
/** Laps of the head in one idle round; whole, so the round has no seam. */
const LAPS = 3

const OrbitStar: React.FC<
  Clocks & { index: number; size: number; front: boolean; still: boolean }
> = ({ index, size, front, still, idle, t, go }) => {
  const d = size * 0.13
  const style = useAnimatedStyle(() => {
    const a = (idle.value * LAPS + index / ORBIT.length) * Math.PI * 2 + 0.5
    const near = Math.sin(a)
    const shown =
      interpolate(t.value, [FALL_MS + 480, FALL_MS + 700], [0, 1], clamp) *
      interpolate(go.value, [0, 220], [1, 0], clamp)
    return {
      opacity: near >= 0 === front ? shown * (0.8 + 0.2 * near) : 0,
      transform: [
        { translateX: Math.cos(a) * size * 0.34 },
        { translateY: near * size * 0.075 },
        { rotate: `${still ? 0 : Math.sin(a * 2) * 25}deg` },
        { scale: 0.82 + 0.24 * near },
      ],
    }
  })
  return (
    <Animated.View
      style={[styles.abs, { left: size * 0.47 - d / 2, top: size * 0.06 - d / 2 }, style]}
    >
      <Svg width={d} height={d} viewBox="0 0 24 24">
        <Path
          d={STAR}
          fill={ORBIT[index].color}
          stroke={ORBIT[index].edge}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <Path
          d="M9.5 8.5L11.5 5"
          stroke={WHITE}
          strokeWidth={1.4}
          strokeLinecap="round"
        />
      </Svg>
    </Animated.View>
  )
}

/** Half of the stars circling the head: those in front of it, or behind. */
export const Orbit: React.FC<
  Clocks & { size: number; front: boolean; still: boolean }
> = (props) => (
  <View style={StyleSheet.absoluteFill} pointerEvents="none">
    {ORBIT.map((_, index) => (
      <OrbitStar key={index} index={index} {...props} />
    ))}
  </View>
)

/** Sparks that burst from the bolt when it lands and when it is poked. */
const SPARKS = Array.from({ length: 14 }, (_, i) => ({
  angle: -Math.PI * (0.04 + (0.92 * i) / 13),
  reach: [1, 0.68, 0.86, 0.6][i % 4],
  color: [GOLD, WHITE, AMBER, GREEN][i % 4],
}))

const Spark: React.FC<{ index: number; size: number; burst: SharedValue<number> }> = ({
  index,
  size,
  burst,
}) => {
  const { angle, reach, color } = SPARKS[index]
  const style = useAnimatedStyle(() => {
    const u = burst.value
    const out = 1 - (1 - u) * (1 - u)
    const x = Math.cos(angle) * reach * size * 0.72 * out
    const y = Math.sin(angle) * reach * size * 0.72 * out + size * 0.42 * u * u
    // Point along the way it is flying: out at first, then down as it falls.
    const vx = Math.cos(angle) * reach * 1.44 * (1 - u)
    const vy = Math.sin(angle) * reach * 1.44 * (1 - u) + 0.84 * u
    return {
      opacity: interpolate(u, [0, 0.04, 0.6, 1], [0, 1, 1, 0], clamp),
      transform: [
        { translateX: x },
        { translateY: y },
        { rotate: `${Math.atan2(vy, vx)}rad` },
        { scaleX: interpolate(u, [0, 0.2, 1], [0.6, 1.5, 0.3], clamp) },
      ],
    }
  })
  return (
    <Animated.View
      style={[styles.abs, styles.spark, { backgroundColor: color }, style]}
    />
  )
}

export const Sparks: React.FC<{ size: number; burst: SharedValue<number> }> = (props) => (
  <>
    {SPARKS.map((_, index) => (
      <Spark key={index} index={index} {...props} />
    ))}
  </>
)

const PUFFS = [
  { x: -0.62, y: -0.1, d: 0.26 },
  { x: -0.38, y: -0.2, d: 0.2 },
  { x: 0.38, y: -0.2, d: 0.21 },
  { x: 0.64, y: -0.09, d: 0.25 },
]

const Puff: React.FC<
  Pick<Clocks, "t"> & { index: number; size: number; color: string }
> = ({ index, size, color, t }) => {
  const { x, y, d } = PUFFS[index]
  const style = useAnimatedStyle(() => {
    const u = interpolate(t.value, [FALL_MS, FALL_MS + 700], [0, 1], clamp)
    const out = 1 - (1 - u) * (1 - u)
    return {
      opacity: interpolate(u, [0, 0.05, 1], [0, 0.5, 0], clamp),
      transform: [
        { translateX: x * size * out },
        { translateY: y * size * out },
        { scale: 0.4 + 0.9 * out },
      ],
    }
  })
  const box = d * size * 1.3
  return (
    <Animated.View style={[styles.abs, { left: -box / 2, top: -box / 2 }, style]}>
      <Blob width={box} height={box} color={color} />
    </Animated.View>
  )
}

export const Dust: React.FC<Pick<Clocks, "t"> & { size: number; color: string }> = (
  props,
) => (
  <>
    {PUFFS.map((_, index) => (
      <Puff key={index} index={index} {...props} />
    ))}
  </>
)

const TEETH = Array.from({ length: 8 }, (_, i) => `rotate(${i * 45} 12 12)`)

const Gear = (
  <G>
    {TEETH.map((turn) => (
      <Rect
        key={turn}
        x={9.9}
        y={1}
        width={4.2}
        height={6}
        rx={1.2}
        fill={STEEL.mid}
        stroke={INK}
        strokeWidth={0.9}
        transform={turn}
      />
    ))}
    <Circle cx={12} cy={12} r={7.6} fill={STEEL.mid} stroke={INK} strokeWidth={0.9} />
    <Path
      d="M6.6 11A5.6 5.6 0 0 1 11 6.5"
      fill="none"
      stroke={STEEL.light}
      strokeWidth={1.6}
      strokeLinecap="round"
    />
    <Circle cx={12} cy={12} r={3} fill={STEEL.dark} stroke={INK} strokeWidth={0.9} />
  </G>
)

const Spring = (
  <G fill="none" strokeLinecap="round" strokeLinejoin="round">
    <Path d="M5 21H19L5 17.5L19 14L5 10.5L19 7L5 3.5H19" stroke={INK} strokeWidth={3.6} />
    <Path
      d="M5 21H19L5 17.5L19 14L5 10.5L19 7L5 3.5H19"
      stroke={STEEL.light}
      strokeWidth={1.9}
    />
  </G>
)

const Screw = (
  <G stroke={INK} strokeWidth={0.9} strokeLinejoin="round">
    <Path d="M9.4 8H14.6V19L12 23L9.4 19Z" fill={STEEL.mid} />
    <Path
      d="M9.4 12.4L14.6 10.6M9.4 15.6L14.6 13.8M9.4 18.8L14.6 17"
      fill="none"
      stroke={STEEL.dark}
      strokeWidth={1.2}
    />
    <Rect x={5.6} y={2.4} width={12.8} height={6} rx={2.6} fill={STEEL.light} />
    <Path d="M9 5.4H15" strokeWidth={1.4} strokeLinecap="round" />
  </G>
)

/** Parts that came off: how far each lands from the bolt, and how it lies. */
const PARTS = [
  { art: Gear, x: -0.6, y: -0.03, d: 0.2, high: 0.75, lies: 380, delay: 0 },
  { art: Spring, x: 0.61, y: -0.05, d: 0.17, high: 0.95, lies: 450, delay: 60 },
  { art: Screw, x: 0.44, y: 0.075, d: 0.14, high: 0.6, lies: -290, delay: 30 },
]

const Part: React.FC<Clocks & { index: number; size: number }> = ({
  index,
  size,
  t,
  poke,
  go,
}) => {
  const { art, x, y, d, high, lies, delay } = PARTS[index]
  const from = FALL_MS + delay
  const style = useAnimatedStyle(() => {
    // Out and down, one low bounce; Try again plays it back into the bolt.
    const out = interpolate(t.value, [from, from + 620], [0, 1], clamp)
    const hop = interpolate(t.value, [from + 620, from + 840], [0, 1], clamp)
    const back = interpolate(go.value, [index * 40, 330 + index * 40], [0, 1], clamp)
    const w = out * (1 - back * back)
    const jolt = interpolate(poke.value, [0.55, 0.75, 0.95], [0, 1, 0], clamp)
    return {
      opacity: w > 0.02 ? 1 : 0,
      transform: [
        { translateX: x * size * w },
        {
          translateY:
            size *
            (y * w -
              high * 4 * w * (1 - w) -
              0.1 * 4 * hop * (1 - hop) -
              0.05 * jolt -
              0.25 * back * back),
        },
        { rotate: `${lies * w + jolt * (index - 1) * 14}deg` },
      ],
    }
  })
  const box = d * size
  return (
    <Animated.View style={[styles.abs, { left: -box / 2, top: -box * 0.8 }, style]}>
      <Svg width={box} height={box} viewBox="0 0 24 24">
        {art}
      </Svg>
    </Animated.View>
  )
}

export const Parts: React.FC<Clocks & { size: number }> = (props) => (
  <>
    {PARTS.map((_, index) => (
      <Part key={index} index={index} {...props} />
    ))}
  </>
)

/** Stray current that snaps out of the crater now and then. */
const ARCS = [
  { d: "M0 40L9 26L4 24L16 6L12 18L18 19L6 40", x: -0.3, at: 0.3, way: 1 },
  { d: "M0 40L9 26L4 24L16 6L12 18L18 19L6 40", x: 0.36, at: 0.68, way: -1 },
]
const ARC_MS = 420 / IDLE_MS

const Arc: React.FC<Pick<Clocks, "idle" | "go"> & { index: number; size: number }> = ({
  index,
  size,
  idle,
  go,
}) => {
  const { d, x, at, way } = ARCS[index]
  const style = useAnimatedStyle(() => {
    const u = (idle.value - at) / ARC_MS
    const on = u > 0 && u < 1 && go.value === 0
    return {
      opacity: on ? interpolate(u, [0, 0.12, 0.45, 0.6, 1], [0, 1, 0.45, 1, 0]) : 0,
      transform: [{ scaleX: way }, { scale: on ? 0.8 + 0.35 * u : 1 }],
    }
  })
  const h = size * 0.26
  return (
    <Animated.View
      style={[styles.abs, { left: x * size - h / 4, top: -h * 0.92 }, style]}
    >
      <Svg width={h / 2} height={h} viewBox="-2 0 22 44">
        <Path d={d} fill={WHITE} stroke={GOLD} strokeWidth={1.6} strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  )
}

export const Arcs: React.FC<Pick<Clocks, "idle" | "go"> & { size: number }> = (props) => (
  <>
    {ARCS.map((_, index) => (
      <Arc key={index} index={index} {...props} />
    ))}
  </>
)

/** When, in the launch, the bolt has gathered itself and starts to spin up. */
export const SPIN_UP_MS = LEAVE_MS * 0.38

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  spark: { left: -7, top: -2, width: 14, height: 4, borderRadius: 2 },
})
