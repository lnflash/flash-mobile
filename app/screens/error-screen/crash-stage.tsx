import React, { useCallback, useEffect, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native"
import ReactNativeHapticFeedback from "react-native-haptic-feedback"
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated"

import GLOW from "@app/components/success-animation/art/bolt-glow.png"
import REST from "@app/components/success-animation/art/bolt-rest.png"
import SPIN from "@app/components/success-animation/art/bolt-spin.png"
import { Surface } from "@app/components/style-guide/surface"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import { ENTER_MS, FACE_MS, FALL_MS, IDLE_MS, LEAVE_MS, POKE_MS, SPIN_MS } from "./config"
import { CrashFace, Face } from "./crash-face"
import {
  Arcs,
  Blob,
  Crater,
  Dust,
  Orbit,
  Parts,
  Rays,
  Sparks,
  SPIN_UP_MS,
} from "./crash-props"

/**
 * The crash, acted out. The Flash bolt falls in, hits the ground hard enough
 * to crack it and lose a few parts, and sits there seeing stars. Poke it and it
 * reacts; the fifth poke in a row charges it up. When the person tries again
 * the parts fly back and it launches.
 *
 * The bolt is the success screens' own art (success-animation/art): the crisp
 * rest frame, and the sheet of 6 x 6 cells with its motion-blurred spin.
 *
 * With Reduce Motion on it is a still picture; a poke changes only the face.
 */

const FRAMES = 34
const COLUMNS = 6

/** The foot of the bolt in its box, as fractions of the box. */
const FOOT = { x: 0.5, y: 0.93 }

const clamp = {
  extrapolateLeft: Extrapolation.CLAMP,
  extrapolateRight: Extrapolation.CLAMP,
}

const haptic = (type: "impactHeavy" | "impactLight" | "notificationSuccess") =>
  ReactNativeHapticFeedback.trigger(type, {
    enableVibrateFallback: false,
    ignoreAndroidSystemSettings: false,
  })

type Props = {
  width: number
  height: number
  /** Null until the phone has said; nothing moves before that. */
  reduceMotion: boolean | null
  /** Try again was pressed: launch. */
  leaving: boolean
}

export const CrashStage: React.FC<Props> = ({ width, height, reduceMotion, leaving }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const dark = sg.mode === "dark"
  const size = Math.min(width * 0.64, height * 0.74)
  const ground = height * 0.86
  const still = reduceMotion === true

  const t = useSharedValue(0)
  const idle = useSharedValue(0)
  const poke = useSharedValue(1)
  const spin = useSharedValue(1)
  const burst = useSharedValue(1)
  const go = useSharedValue(0)
  const clocks = { t, idle, poke, go }

  const [face, setFace] = useState<Face>("dizzy")
  const [says, setSays] = useState("")
  const pokes = useRef(0)
  const calm = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (reduceMotion === null) return
    if (reduceMotion) {
      t.value = ENTER_MS
      return
    }
    t.value = withTiming(ENTER_MS, { duration: ENTER_MS, easing: Easing.linear })
    idle.value = withRepeat(
      withTiming(1, { duration: IDLE_MS, easing: Easing.linear }),
      -1,
    )
    const hit = setTimeout(() => {
      haptic("impactHeavy")
      burst.value = 0
      burst.value = withTiming(1, { duration: 900, easing: Easing.linear })
    }, FALL_MS)
    return () => {
      clearTimeout(hit)
      // Reduce Motion can be switched on while this is showing.
      cancelAnimation(idle)
      idle.value = 0
    }
  }, [reduceMotion, t, idle, burst])

  useEffect(() => () => clearTimeout(calm.current), [])

  useEffect(() => {
    if (!leaving) return
    clearTimeout(calm.current)
    setSays("")
    setFace("ready")
    if (still) return
    go.value = withTiming(LEAVE_MS, { duration: LEAVE_MS, easing: Easing.linear })
  }, [leaving, still, go])

  const onPoke = useCallback(() => {
    if (leaving) return
    pokes.current += 1
    const steps: { face: Face; says: string }[] = [
      { face: "ouch", says: LL.errors.crashOuch() },
      { face: "cross", says: LL.errors.crashHey() },
      { face: "happy", says: LL.errors.crashTickles() },
      { face: "happy", says: LL.errors.crashAgain() },
      { face: "charged", says: LL.errors.crashCharged() },
    ]
    const step = steps[Math.min(pokes.current, steps.length) - 1]
    const charged = step.face === "charged"
    setFace(step.face)
    setSays(step.says)
    haptic(charged ? "notificationSuccess" : "impactLight")
    if (charged) pokes.current = 0
    clearTimeout(calm.current)
    calm.current = setTimeout(
      () => {
        pokes.current = 0
        setFace("dizzy")
        setSays("")
      },
      charged ? FACE_MS + SPIN_MS : FACE_MS,
    )
    if (still) return
    poke.value = 0
    poke.value = withTiming(1, { duration: POKE_MS, easing: Easing.linear })
    burst.value = 0
    burst.value = withTiming(1, { duration: 900, easing: Easing.linear })
    if (charged) {
      spin.value = 0
      spin.value = withTiming(1, { duration: SPIN_MS, easing: Easing.linear })
    }
  }, [LL, leaving, still, poke, burst, spin])

  /** The sheet's frame to show, or -1 for the crisp bolt at rest. */
  const frame = useDerivedValue(() => {
    if (go.value > SPIN_UP_MS) {
      const u = (go.value - SPIN_UP_MS) / (LEAVE_MS - SPIN_UP_MS)
      return Math.max(0, FRAMES - 1 - Math.floor(u * FRAMES))
    }
    if (t.value < FALL_MS) return Math.floor((t.value * 30) / 1000)
    if (spin.value < 1) return Math.min(FRAMES - 1, Math.floor(spin.value * FRAMES))
    return -1
  })

  const sheetStyle = useAnimatedStyle(() => {
    const f = frame.value
    const at = Math.max(f, 0)
    return {
      opacity: f < 0 ? 0 : 1,
      transform: [
        { translateX: -(at % COLUMNS) * size },
        { translateY: -Math.floor(at / COLUMNS) * size },
      ],
    }
  })
  const restStyle = useAnimatedStyle(() => ({ opacity: frame.value < 0 ? 1 : 0 }))

  const boltStyle = useAnimatedStyle(() => {
    const at = t.value
    const fallen = Math.min(1, at / FALL_MS)
    const fall = -(ground + size * 0.4) * (1 - fallen * fallen)
    const arc = (from: number, to: number) => {
      const u = interpolate(at, [from, to], [0, 1], clamp)
      return 4 * u * (1 - u)
    }
    const bounce = -size * (0.2 * arc(FALL_MS + 110, 900) + 0.05 * arc(960, 1160))
    const p = poke.value
    const hop = interpolate(p, [0.12, 0.7], [0, 1], clamp)
    const jump = -size * 0.17 * 4 * hop * (1 - hop)
    // Try again: crouch, then up and away.
    const rise = interpolate(go.value, [SPIN_UP_MS, LEAVE_MS], [0, 1], clamp)
    const crouch = interpolate(
      go.value,
      [0, SPIN_UP_MS * 0.8, SPIN_UP_MS + 60],
      [0, 0.2, -0.1],
      clamp,
    )
    // How flat it is: positive squashes, negative stretches. Volume is kept.
    const flat =
      interpolate(
        at,
        [FALL_MS - 160, FALL_MS - 1, FALL_MS + 45, FALL_MS + 120, 700, 895, 945, 1010],
        [0, -0.12, 0.38, -0.08, 0, 0, 0.13, 0],
        clamp,
      ) +
      interpolate(p, [0, 0.1, 0.24, 0.45, 0.7, 0.8, 1], [0, 0.16, -0.1, 0, 0, 0.14, 0]) +
      crouch
    const woozy = interpolate(at, [FALL_MS + 480, ENTER_MS], [0, 1], clamp)
    const sway = Math.sin(idle.value * Math.PI * 6) * 4.5 * woozy * (go.value > 0 ? 0 : 1)
    const wiggle = Math.sin(p * Math.PI * 5) * 9 * (1 - p)
    const topple = interpolate(at, [FALL_MS, 640, 900, 1160], [0, -9, 5, 0], clamp)
    return {
      // Fades in on the way down: the scroller would cut its top off square.
      opacity: interpolate(at, [FALL_MS * 0.35, FALL_MS * 0.7], [0, 1], clamp),
      transform: [
        { translateY: fall + bounce + jump - rise * rise * size * 0.35 },
        { rotate: `${sway + wiggle + topple}deg` },
        { scaleX: 1 + flat * 0.8 + rise * 0.15 },
        { scaleY: 1 - flat + rise * 0.15 },
      ],
    }
  })

  const shakeStyle = useAnimatedStyle(() => {
    const u = interpolate(t.value, [FALL_MS, FALL_MS + 380], [0, 1], clamp)
    const k = u > 0 && u < 1 ? (1 - u) * (1 - u) : 0
    return {
      transform: [
        { translateX: Math.sin(u * Math.PI * 7) * 7 * k },
        { translateY: Math.cos(u * Math.PI * 9) * 9 * k },
      ],
    }
  })

  const raysStyle = useAnimatedStyle(() => ({
    opacity:
      interpolate(t.value, [FALL_MS, FALL_MS + 90, ENTER_MS], [0, 1, 0.6], clamp) *
      interpolate(go.value, [0, LEAVE_MS], [1, 1.6], clamp),
    transform: [
      { rotate: `${idle.value * 60}deg` },
      { scale: interpolate(t.value, [FALL_MS, FALL_MS + 260], [0.4, 1], clamp) },
    ],
  }))

  const craterStyle = useAnimatedStyle(() => {
    const open = interpolate(t.value, [FALL_MS, FALL_MS + 130], [0, 1], clamp)
    const mend = interpolate(go.value, [0, SPIN_UP_MS], [1, 0], clamp)
    return {
      opacity: Math.min(open, mend) * (0.88 + 0.12 * Math.sin(idle.value * Math.PI * 8)),
      transform: [{ scale: (0.3 + 0.7 * open) * (0.3 + 0.7 * mend) }],
    }
  })

  const shadowStyle = useAnimatedStyle(() => {
    const near = interpolate(t.value, [0, FALL_MS], [0, 1], clamp)
    const away = interpolate(go.value, [SPIN_UP_MS, LEAVE_MS], [1, 0], clamp)
    return {
      opacity: near * near * away * (dark ? 0.9 : 0.45),
      transform: [{ scaleX: 0.4 + 0.6 * near }],
    }
  })

  const flashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      t.value,
      [FALL_MS - 1, FALL_MS + 25, FALL_MS + 260],
      [0, 1, 0],
      clamp,
    ),
    transform: [
      { scale: interpolate(t.value, [FALL_MS, FALL_MS + 260], [0.5, 1.1], clamp) },
    ],
  }))

  const bubbleStyle = useAnimatedStyle(() => {
    const p = still ? 1 : poke.value
    return {
      transform: [
        { scale: interpolate(p, [0, 0.35, 0.55, 0.75], [0.3, 1.12, 0.96, 1], clamp) },
        { rotate: "4deg" },
      ],
    }
  })

  const left = width / 2 - size * FOOT.x
  const top = ground - size * FOOT.y
  const box = { width: size, height: size }
  const at = { left: width / 2, top: ground }
  // No wider than the stage has room for: the scroller around it clips.
  const rays = Math.min(size * 1.9, 2 * (ground - size * 0.5))
  const glow = size * 1.5
  const crater = size * 1.25

  return (
    <View style={{ width, height }} testID="crash-stage">
      <Animated.View
        pointerEvents="none"
        style={[
          styles.abs,
          { left: width / 2 - rays / 2, top: ground - size * 0.5 - rays / 2 },
          raysStyle,
        ]}
      >
        <Rays size={rays} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, shakeStyle]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.abs,
            { left: width / 2 - crater / 2, top: ground - crater * 0.15 },
            craterStyle,
          ]}
        >
          <Crater width={crater} ink={dark ? "#050608" : "#3A2A06"} />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.abs,
            { left: width / 2 - size * 0.27, top: ground - size * 0.045 },
            shadowStyle,
          ]}
        >
          <Blob width={size * 0.54} height={size * 0.11} color="#000000" />
        </Animated.View>
        <Animated.Image
          source={GLOW}
          style={[
            styles.abs,
            {
              left: width / 2 - glow / 2,
              top: ground - size * 0.45 - glow / 2,
              width: glow,
              height: glow,
            },
            flashStyle,
          ]}
        />
        <Pressable
          onPress={onPoke}
          accessibilityRole="imagebutton"
          accessibilityLabel={LL.errors.crashPoke()}
          testID="crash-bolt"
          style={[styles.abs, box, { left, top }]}
        >
          <Animated.View style={[box, styles.foot, boltStyle]} pointerEvents="none">
            <Orbit {...clocks} size={size} front={false} still={still} />
            <View style={[StyleSheet.absoluteFill, styles.clip]}>
              <Animated.Image
                source={SPIN}
                style={[
                  styles.abs,
                  { width: size * COLUMNS, height: size * COLUMNS },
                  sheetStyle,
                ]}
              />
            </View>
            <Animated.View style={[StyleSheet.absoluteFill, restStyle]}>
              <Animated.Image source={REST} style={box} />
              <CrashFace face={face} size={size} idle={idle} />
            </Animated.View>
            <Orbit {...clocks} size={size} front still={still} />
          </Animated.View>
        </Pressable>
        <View style={[styles.abs, at]} pointerEvents="none">
          <Dust t={t} size={size} color={dark ? "#8C93A0" : "#B9B3A6"} />
          <Parts {...clocks} size={size} />
          {!still && <Arcs idle={idle} go={go} size={size} />}
        </View>
        <View
          style={[styles.abs, { left: width / 2, top: ground - size * 0.35 }]}
          pointerEvents="none"
        >
          <Sparks size={size} burst={burst} />
        </View>
        {says !== "" && (
          <Animated.View
            pointerEvents="none"
            accessibilityLiveRegion="polite"
            style={[
              styles.abs,
              styles.bubble,
              {
                left: width / 2 + size * 0.17,
                top: top + size * 0.1,
                maxWidth: width / 2 - size * 0.17 - sg.space.sm,
              },
              bubbleStyle,
            ]}
          >
            <Surface
              look={{ ...sg.secondaryButton.surface, radius: 18 }}
              contentStyle={{
                paddingHorizontal: sg.space.xl,
                paddingVertical: sg.space.md,
              }}
            >
              <Text
                maxFontSizeMultiplier={1.4}
                style={{
                  color: sg.secondaryButton.text,
                  fontFamily: sg.font.bold,
                  fontSize: sg.type.button.size,
                }}
              >
                {says}
              </Text>
            </Surface>
          </Animated.View>
        )}
      </Animated.View>
    </View>
  )
}

/** Knocks the words about as the bolt lands. They are never hidden. */
export const Jolt: React.FC<{
  reduceMotion: boolean | null
  children: React.ReactNode
}> = ({ reduceMotion, children }) => {
  const p = useSharedValue(0)
  useEffect(() => {
    if (reduceMotion !== false) return
    p.value = withDelay(FALL_MS, withTiming(1, { duration: 460, easing: Easing.linear }))
  }, [reduceMotion, p])
  const style = useAnimatedStyle(() => {
    const u = p.value
    return {
      transform: [
        { translateY: interpolate(u, [0, 0.22, 0.55, 0.8, 1], [0, -16, 5, -2, 0]) },
        { rotate: `${Math.sin(u * Math.PI * 4) * 3 * (1 - u)}deg` },
        { scale: interpolate(u, [0, 0.22, 0.55, 1], [1, 1.12, 0.97, 1]) },
      ],
    }
  })
  return <Animated.View style={style}>{children}</Animated.View>
}

/** The launch's light: it fills the whole screen just as the app restarts. */
export const LaunchFlash: React.FC = () => {
  const { width, height } = useWindowDimensions()
  const p = useSharedValue(0)
  useEffect(() => {
    p.value = withDelay(
      SPIN_UP_MS,
      withTiming(1, { duration: LEAVE_MS - SPIN_UP_MS, easing: Easing.in(Easing.quad) }),
    )
  }, [p])
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.7], [0, 1], clamp),
    transform: [{ scale: 0.4 + 5 * p.value }],
  }))
  return (
    <View style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none">
      <Animated.Image
        source={GLOW}
        style={[
          styles.abs,
          { top: height * 0.25 - width / 2, width, height: width },
          style,
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  bubble: { transformOrigin: "0% 100%" },
  clip: { overflow: "hidden" },
  // Squash, sway and hop all pivot on the point it stands on.
  foot: { transformOrigin: `${FOOT.x * 100}% ${FOOT.y * 100}%` },
})
