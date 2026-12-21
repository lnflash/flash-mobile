import React, { useEffect } from "react"
import { StyleSheet, View } from "react-native"
import ReactNativeHapticFeedback from "react-native-haptic-feedback"
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated"
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg"

import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import FACE from "./art/bolt-face.png"
import GLOW from "./art/bolt-glow.png"
import SIDE_DEEP from "./art/bolt-side-deep.png"
import SIDE from "./art/bolt-side.png"
import { MARK_MS, SPIN_MS, STRIKE_MS } from "./config"

/**
 * The Flash success celebration (project files success-celebration/BRIEF.md):
 * the glossy bolt of the new logo spins in two turns and settles, flashing
 * as it lands, then a shine crosses it and the logo's sparkle twinkles.
 *
 * Cheap by design: the art is pre-rendered (scripts/success-bolt-art.cjs),
 * so each layer is an image drawn once, and only opacity and transforms move
 * on the UI thread from one shared value. The one animated SVG prop is the
 * shine's position, for a third of a second after the spin.
 */

/** The bolt that stands for the s in the wordmark (flash-logo.tsx). */
const BOLT = "M790 190L754 290H842L802 400"
/** The style guide's four-point glint (glint.tsx), on a 24 unit box. */
const STAR =
  "M12 0C12.7 7.6 16.4 11.3 24 12C16.4 12.7 12.7 16.4 12 24C11.3 16.4 7.6 12.7 0 12C7.6 11.3 11.3 7.6 12 0Z"
/** The art's square box around the bolt, in the wordmark's units. */
const BOX = 320
const VIEW_BOX = `638 135 ${BOX} ${BOX}`
/** The green body as the logo draws it: offset down and to the left. */
const BODY = { x: -20, y: 14 }
/** How far the body reaches back into the screen, seen side on while it spins. */
const DEPTH = 34
/** Slices of the body; enough that it reads solid when edge on. */
const SLICES = 10
/** Turns of the spin, slowing to a stop face on. */
const TURNS = 2

const SHEEN_START = SPIN_MS - 80
const SHEEN_END = SHEEN_START + 330
const STAR_START = SPIN_MS + 30

const clamp = {
  extrapolateLeft: Extrapolation.CLAMP,
  extrapolateRight: Extrapolation.CLAMP,
}
const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const

/** The ring of light that bursts out as the bolt lands. */
const RING = "#FFD400"

const AnimatedRect = Animated.createAnimatedComponent(Rect)

type Props = {
  /** Width and height of the bolt's box in points; the light spreads past it. */
  size?: number
  /** What a screen reader says for the mark; "Success!" when left out. */
  accessibilityLabel?: string
  testID?: string
}

export const FlashSuccessMark: React.FC<Props> = ({
  size = 128,
  accessibilityLabel,
  testID = "flash-success-mark",
}) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  // The lit treatment is the dark theme's: the bolt glows brighter there.
  const lit = sg.logo === "lit"
  const reduceMotion = useReduceMotion()
  // Milliseconds into the celebration; MARK_MS is the finished picture.
  const t = useSharedValue(0)
  const unit = size / BOX

  useEffect(() => {
    // Wait for the preference so a Reduce Motion user never sees a frame move.
    if (reduceMotion === null) return
    if (reduceMotion) {
      t.value = MARK_MS
      return
    }
    t.value = withTiming(MARK_MS, { duration: MARK_MS, easing: Easing.linear })
    const tap = setTimeout(() => {
      ReactNativeHapticFeedback.trigger("impactLight", {
        enableVibrateFallback: false,
        ignoreAndroidSystemSettings: false,
      })
    }, STRIKE_MS)
    return () => clearTimeout(tap)
  }, [reduceMotion, t])

  /** The spin angle in degrees: fast at first, easing out to face on. */
  const angle = (v: number) => {
    "worklet"
    const p = interpolate(v, [0, SPIN_MS], [0, 1], clamp)
    return 360 * TURNS * Math.pow(1 - p, 4)
  }
  const grow = (v: number) => {
    "worklet"
    return interpolate(
      v,
      [0, STRIKE_MS, STRIKE_MS + 200, SPIN_MS],
      [0.35, 1.12, 0.98, 1],
      clamp,
    )
  }
  const perspective = size * 4

  const faceStyle = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 60], [0, 1], clamp),
    transform: [
      { perspective },
      { scale: grow(t.value) },
      { rotateY: `${angle(t.value)}deg` },
    ],
  }))

  const flashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 40, 260], [0, 0.95, 0], clamp),
    transform: [
      { perspective },
      { scale: grow(t.value) },
      { rotateY: `${angle(t.value)}deg` },
    ],
  }))

  const ringStyle = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [20, 70, 520], [0, 0.7, 0], clamp),
    transform: [{ scale: interpolate(t.value, [20, 520], [0.4, 1.55], clamp) }],
  }))

  const restGlow = lit ? 0.7 : 0.4
  const glowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      t.value,
      [0, 140, SPIN_MS, MARK_MS],
      [0, 1, restGlow + 0.05, restGlow],
      clamp,
    ),
  }))

  const starStyle = useAnimatedStyle(() => {
    const k = interpolate(
      t.value,
      [STAR_START, STAR_START + 170, MARK_MS],
      [0, 1, 0],
      clamp,
    )
    return {
      opacity: k,
      transform: [
        { scale: k },
        { rotate: `${interpolate(t.value, [STAR_START, MARK_MS], [0, 120], clamp)}deg` },
      ],
    }
  })
  const smallStarStyle = useAnimatedStyle(() => {
    const k = interpolate(
      t.value,
      [STAR_START + 90, STAR_START + 240, MARK_MS - 120],
      [0, 1, 0],
      clamp,
    )
    return { opacity: k, transform: [{ scale: k }] }
  })

  const sheenProps = useAnimatedProps(() => {
    const p = interpolate(t.value, [SHEEN_START, SHEEN_END], [0, 1], clamp)
    return { x: 498 + p * 420, opacity: p > 0 && p < 1 ? 1 : 0 }
  })

  const box = { width: size, height: size }
  const glowSize = size * 2
  const star = size * 0.26
  const smallStar = size * 0.14

  return (
    <View
      style={box}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel ?? LL.common.success()}
      testID={testID}
    >
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Animated.Image
          source={GLOW}
          style={[
            styles.abs,
            { left: -size / 2, top: -size / 2, width: glowSize, height: glowSize },
            glowStyle,
          ]}
        />
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.ring,
            { borderRadius: size / 2, borderWidth: Math.max(2, size * 0.025) },
            ringStyle,
          ]}
        />
        {Array.from({ length: SLICES }, (_, n) => (
          <BodySlice
            key={n}
            // Drawn from the back, so the nearest slice is painted last.
            depth={(SLICES - n) / SLICES}
            t={t}
            unit={unit}
            size={size}
            angle={angle}
            grow={grow}
            perspective={perspective}
          />
        ))}
        <Animated.Image source={FACE} style={[StyleSheet.absoluteFill, box, faceStyle]} />
        <Animated.View style={[StyleSheet.absoluteFill, flashStyle]}>
          <Svg width={size} height={size} viewBox={VIEW_BOX}>
            <Path d={BOLT} {...line} stroke="#FFFFFF" strokeWidth={66} />
          </Svg>
        </Animated.View>
        <Svg
          width={size}
          height={size}
          viewBox={VIEW_BOX}
          style={StyleSheet.absoluteFill}
        >
          <Defs>
            <Mask
              id="fsmBody"
              maskUnits="userSpaceOnUse"
              x={600}
              y={100}
              width={400}
              height={400}
            >
              <Path d={BOLT} {...line} stroke="#FFFFFF" strokeWidth={64} />
            </Mask>
            <LinearGradient id="fsmSheen" x1={0} y1={0} x2={1} y2={0}>
              <Stop offset={0} stopColor="#FFFFFF" stopOpacity={0} />
              <Stop offset={0.5} stopColor="#FFFFFF" stopOpacity={0.85} />
              <Stop offset={1} stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <G mask="url(#fsmBody)">
            <G rotation={20} origin="798, 295">
              <AnimatedRect
                y={60}
                width={70}
                height={480}
                fill="url(#fsmSheen)"
                animatedProps={sheenProps}
              />
            </G>
          </G>
        </Svg>
        <Animated.View
          style={[
            styles.abs,
            {
              left: size * 0.66 - star / 2,
              top: size * 0.06 - star / 2,
              width: star,
              height: star,
            },
            starStyle,
          ]}
        >
          <Svg width={star} height={star} viewBox="0 0 24 24">
            <Path
              d={STAR}
              fill="#FFFDE8"
              stroke={lit ? "none" : "#F2B300"}
              strokeWidth={0.6}
            />
          </Svg>
        </Animated.View>
        <Animated.View
          style={[
            styles.abs,
            {
              left: size * 0.26 - smallStar / 2,
              top: size * 0.78 - smallStar / 2,
              width: smallStar,
              height: smallStar,
            },
            smallStarStyle,
          ]}
        >
          <Svg width={smallStar} height={smallStar} viewBox="0 0 24 24">
            <Path d={STAR} fill={lit ? "#FFFDE8" : "#FFE14A"} />
          </Svg>
        </Animated.View>
      </View>
    </View>
  )
}

type SliceProps = {
  /** 1 is the back of the body, near 0 the slice just behind the face. */
  depth: number
  t: SharedValue<number>
  unit: number
  size: number
  angle: (v: number) => number
  grow: (v: number) => number
  perspective: number
}

/** One slice of the green body, placed where it falls as the bolt turns. */
const BodySlice: React.FC<SliceProps> = ({
  depth,
  t,
  unit,
  size,
  angle,
  grow,
  perspective,
}) => {
  const style = useAnimatedStyle(() => {
    const a = (angle(t.value) * Math.PI) / 180
    return {
      opacity: interpolate(t.value, [0, 60], [0, 1], clamp),
      transform: [
        { translateX: depth * (BODY.x * Math.cos(a) - DEPTH * Math.sin(a)) * unit },
        { translateY: depth * BODY.y * unit },
        { perspective },
        { scale: grow(t.value) },
        { rotateY: `${angle(t.value)}deg` },
      ],
    }
  })
  return (
    <Animated.Image
      source={depth > 0.5 ? SIDE_DEEP : SIDE}
      style={[StyleSheet.absoluteFill, { width: size, height: size }, style]}
    />
  )
}

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  ring: { borderColor: RING },
})
