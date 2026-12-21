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
} from "react-native-reanimated"
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg"

import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import GLOW from "./art/bolt-glow.png"
import REST from "./art/bolt-rest.png"
import SPIN from "./art/bolt-spin.png"
import { MARK_MS, SPIN_MS, STRIKE_MS } from "./config"

/**
 * The Flash success celebration (project files success-celebration/BRIEF.md):
 * the glossy 3D bolt from the 0.9.5 release film strikes in as a motion-blurred
 * spin, five turns slowing to rest face on, then a shine crosses it and the
 * logo's sparkle twinkles.
 *
 * The spin is the film's own Blender model, rendered frame by frame
 * (scripts/success-bolt/bolt_spin.py) into one sheet of 6 x 6 cells. Playing it
 * moves the sheet inside a clipped box, so the UI thread only changes a
 * transform; the crisp rest frame takes over when the spin ends.
 */

/** The bolt that stands for the s in the wordmark (flash-logo.tsx). */
const BOLT = "M790 190L754 290H842L802 400"
/** The style guide's four-point glint (glint.tsx), on a 24 unit box. */
const STAR =
  "M12 0C12.7 7.6 16.4 11.3 24 12C16.4 12.7 12.7 16.4 12 24C11.3 16.4 7.6 12.7 0 12C7.6 11.3 11.3 7.6 12 0Z"
/** The art's square box around the bolt, in the wordmark's units. */
const VIEW_BOX = "638 135 320 320"

/** The sheet: 34 frames at 30 a second, six to a row. */
const FRAMES = 34
const COLUMNS = 6

const SHEEN_START = SPIN_MS - 40
const SHEEN_END = SHEEN_START + 320
const STAR_START = SPIN_MS + 50

const clamp = {
  extrapolateLeft: Extrapolation.CLAMP,
  extrapolateRight: Extrapolation.CLAMP,
}
const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const

/** The ring of light that bursts out as the bolt strikes. */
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

  const grow = (v: number) => {
    "worklet"
    return interpolate(v, [0, 140, 300], [0.55, 1.06, 1], clamp)
  }

  const boxStyle = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 40], [0, 1], clamp),
    transform: [{ scale: grow(t.value) }],
  }))

  const sheetStyle = useAnimatedStyle(() => {
    const f = Math.min(FRAMES - 1, Math.floor((t.value * 30) / 1000))
    return {
      opacity: t.value < SPIN_MS ? 1 : 0,
      transform: [
        { translateX: -(f % COLUMNS) * size },
        { translateY: -Math.floor(f / COLUMNS) * size },
      ],
    }
  })
  const restStyle = useAnimatedStyle(() => ({ opacity: t.value < SPIN_MS ? 0 : 1 }))

  const flashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 30, 220], [0, 1, 0], clamp),
    transform: [{ scale: interpolate(t.value, [0, 220], [0.3, 1.2], clamp) }],
  }))

  const ringStyle = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [20, 70, 520], [0, 0.7, 0], clamp),
    transform: [{ scale: interpolate(t.value, [20, 520], [0.4, 1.6], clamp) }],
  }))

  const restGlow = lit ? 0.7 : 0.4
  const glowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      t.value,
      [0, 120, SPIN_MS, MARK_MS],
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
      [STAR_START + 90, STAR_START + 240, MARK_MS - 100],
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
  const sheet = { width: size * COLUMNS, height: size * COLUMNS }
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
        <Animated.Image
          source={GLOW}
          style={[
            styles.abs,
            styles.flash,
            { left: -size / 2, top: -size / 2, width: glowSize, height: glowSize },
            flashStyle,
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
        <Animated.View style={[StyleSheet.absoluteFill, styles.clip, boxStyle]}>
          <Animated.Image source={SPIN} style={[styles.abs, sheet, sheetStyle]} />
          <Animated.Image
            source={REST}
            style={[StyleSheet.absoluteFill, box, restStyle]}
          />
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
        </Animated.View>
        <Animated.View
          style={[
            styles.abs,
            {
              left: size * 0.62 - star / 2,
              top: size * 0.08 - star / 2,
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
              left: size * 0.3 - smallStar / 2,
              top: size * 0.84 - smallStar / 2,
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

/** The white burst behind the strike: the glow's shape, drawn in white. */
const FLASH = "#FFFFFF"

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  clip: { overflow: "hidden" },
  flash: { tintColor: FLASH },
  ring: { borderColor: RING },
})
