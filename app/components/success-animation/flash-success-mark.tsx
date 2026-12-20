import React, { useEffect } from "react"
import { StyleSheet, View } from "react-native"
import ReactNativeHapticFeedback from "react-native-haptic-feedback"
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg"

import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"

import { MARK_MS, STRIKE_MS } from "./config"

/**
 * The Flash success celebration: the bolt from the app icon strikes in,
 * flashes, drops its green shadow and gives off one glint (brief:
 * project files success-celebration/BRIEF.md).
 *
 * Cheap by design: every layer is drawn once and only the opacity and
 * transform of native views move, on the UI thread, driven by one shared
 * value. Nothing waits for it to finish.
 */

/** The bolt that stands for the s in the wordmark (flash-logo.tsx). */
const BOLT = "M790 190L754 290H842L802 400"
/** The bevel's highlight line along the bolt (flash-logo.tsx). */
const BOLT_LIGHT =
  "M801 170.95A22 22 0 0 0 769.3 182.55L733.3 282.55A22 22 0 0 0 734.06 299.3M790 268H842A22 22 0 0 1 853 270.95M809.5 315L781.32 392.48A22 22 0 0 0 782.95 411"
/** The style guide's four-point glint (glint.tsx), on a 24 unit box. */
const STAR =
  "M12 0C12.7 7.6 16.4 11.3 24 12C16.4 12.7 12.7 16.4 12 24C11.3 16.4 7.6 12.7 0 12C7.6 11.3 11.3 7.6 12 0Z"

/** A square box around the bolt, in the wordmark's units. */
const BOX = { x: 638, y: 135, size: 320 }
const CX = BOX.x + BOX.size / 2
const CY = BOX.y + BOX.size / 2
const VIEW_BOX = `${BOX.x} ${BOX.y} ${BOX.size} ${BOX.size}`
/** Where the green shadow sits once it has slid out, as on the app icon. */
const SHADOW_OFFSET = { x: -20, y: 14 }
const STROKE = 64
/** The glint's centre, as a fraction of the box: the bolt's top corner. */
const GLINT_AT = { x: 0.6, y: 0.12 }
const GLINT_SCALE = 0.22

const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const

const clamp = {
  extrapolateLeft: Extrapolation.CLAMP,
  extrapolateRight: Extrapolation.CLAMP,
}

type Props = {
  /** Width and height in points. */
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
  const reduceMotion = useReduceMotion()
  // Milliseconds into the celebration; MARK_MS is the finished picture.
  const t = useSharedValue(0)
  const unit = size / BOX.size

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

  // The bolt and its white flash move as one.
  const boltTransform = (v: number) => {
    "worklet"
    // Falls faster as it goes, as a strike does, then lands with a small bounce.
    const fall = interpolate(v, [0, STRIKE_MS], [0, 1], clamp)
    return [
      { translateY: -0.28 * size * (1 - fall * fall) },
      {
        scale: interpolate(
          v,
          [0, STRIKE_MS, STRIKE_MS + 90, STRIKE_MS + 230],
          [0.72, 1.08, 0.97, 1],
          clamp,
        ),
      },
    ]
  }

  const boltStyle = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 90], [0, 1], clamp),
    transform: boltTransform(t.value),
  }))

  const flashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      t.value,
      [STRIKE_MS - 20, STRIKE_MS + 20, STRIKE_MS + 230],
      [0, 0.9, 0],
      clamp,
    ),
    transform: boltTransform(t.value),
  }))

  const shadowStyle = useAnimatedStyle(() => {
    const out = Easing.out(Easing.cubic)(
      interpolate(t.value, [STRIKE_MS, STRIKE_MS + 220], [0, 1], clamp),
    )
    return {
      opacity: interpolate(t.value, [STRIKE_MS - 30, STRIKE_MS], [0, 1], clamp),
      transform: [
        { translateX: SHADOW_OFFSET.x * unit * out },
        { translateY: SHADOW_OFFSET.y * unit * out },
      ],
    }
  })

  const ringStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      t.value,
      [STRIKE_MS - 10, STRIKE_MS + 30, STRIKE_MS + 400],
      [0, 0.6, 0],
      clamp,
    ),
    transform: [
      {
        scale: interpolate(
          t.value,
          [STRIKE_MS - 10, STRIKE_MS + 400],
          [0.5, 1.35],
          clamp,
        ),
      },
    ],
  }))

  const glowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      t.value,
      [STRIKE_MS - 10, STRIKE_MS + 100, MARK_MS],
      [0, 0.9, 0.5],
      clamp,
    ),
  }))

  const glintStyle = useAnimatedStyle(() => {
    const p = [STRIKE_MS + 130, STRIKE_MS + 310, MARK_MS - 50]
    return {
      opacity: interpolate(t.value, p, [0, 1, 0], clamp),
      transform: [
        { scale: interpolate(t.value, p, [0, 1, 0], clamp) },
        { rotate: `${interpolate(t.value, [p[0], p[2]], [0, 90], clamp)}deg` },
      ],
    }
  })

  const glintSize = size * GLINT_SCALE
  const layer = { width: size, height: size }

  return (
    <View
      style={layer}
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
        <Animated.View style={[StyleSheet.absoluteFill, glowStyle]}>
          <Svg width={size} height={size} viewBox={VIEW_BOX}>
            <Defs>
              <RadialGradient
                id="fsmGlow"
                cx={CX}
                cy={CY}
                r={150}
                gradientUnits="userSpaceOnUse"
              >
                <Stop offset={0} stopColor="#FFEB2E" stopOpacity={0.45} />
                <Stop offset={0.6} stopColor="#FFD400" stopOpacity={0.12} />
                <Stop offset={1} stopColor="#FFD400" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={CX} cy={CY} r={150} fill="url(#fsmGlow)" />
          </Svg>
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, ringStyle]}>
          <Svg width={size} height={size} viewBox={VIEW_BOX}>
            <Circle
              cx={CX}
              cy={CY}
              r={140}
              fill="none"
              stroke="#FFD400"
              strokeWidth={8}
            />
          </Svg>
        </Animated.View>
        <Animated.View
          style={[StyleSheet.absoluteFill, shadowStyle]}
          renderToHardwareTextureAndroid
        >
          <Svg width={size} height={size} viewBox={VIEW_BOX}>
            <Defs>
              <LinearGradient
                id="fsmG"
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
            </Defs>
            <Path d={BOLT} {...line} stroke="url(#fsmG)" strokeWidth={STROKE} />
          </Svg>
        </Animated.View>
        <Animated.View
          style={[StyleSheet.absoluteFill, boltStyle]}
          renderToHardwareTextureAndroid
        >
          <Svg width={size} height={size} viewBox={VIEW_BOX}>
            <Defs>
              <LinearGradient
                id="fsmY"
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
            </Defs>
            <Path d={BOLT} {...line} stroke="url(#fsmY)" strokeWidth={STROKE} />
            <Path
              d={BOLT_LIGHT}
              {...line}
              stroke="#FFFFFF"
              strokeOpacity={0.92}
              strokeWidth={6}
            />
          </Svg>
        </Animated.View>
        <Animated.View
          style={[StyleSheet.absoluteFill, flashStyle]}
          renderToHardwareTextureAndroid
        >
          <Svg width={size} height={size} viewBox={VIEW_BOX}>
            <Path d={BOLT} {...line} stroke="#FFFFFF" strokeWidth={STROKE + 4} />
          </Svg>
        </Animated.View>
        <Animated.View
          style={[
            styles.glint,
            {
              width: glintSize,
              height: glintSize,
              left: size * GLINT_AT.x - glintSize / 2,
              top: size * GLINT_AT.y - glintSize / 2,
            },
            glintStyle,
          ]}
        >
          <Svg width={glintSize} height={glintSize} viewBox="0 0 24 24">
            <Path d={STAR} fill="#FFF7A6" stroke="#F2B300" strokeWidth={0.8} />
          </Svg>
        </Animated.View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  glint: { position: "absolute" },
})
