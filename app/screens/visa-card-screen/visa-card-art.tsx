import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Dimensions, StyleSheet, Text, View } from "react-native"
import { Gesture, GestureDetector } from "react-native-gesture-handler"
import LinearGradient from "react-native-linear-gradient"
import Animated, {
  Easing,
  Extrapolation,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated"
import Svg, {
  Defs,
  LinearGradient as SvgGradient,
  Pattern,
  Rect,
  Stop,
} from "react-native-svg"

import { CashCoin, FlashLogo, Glint, Surface } from "@app/components/style-guide"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { gradientPoints, useStyleGuide } from "@app/rne-theme/style-guide"

import { REVEAL_ZONE, RevealFace } from "./card-reveal"
import { CARD_RATIO, LOAD_LANDING_MS, type CardLoadFace } from "./load-mode"
import { CardChip, Contactless, Snowflake, haptic } from "./visa-card-parts"

/** Where frost crystals settle, as fractions of the card, with their size. */
const CRYSTALS: ReadonlyArray<[number, number, number]> = [
  [0.07, 0.2, 0.06],
  [0.36, 0.12, 0.035],
  [0.93, 0.38, 0.07],
  [0.6, 0.22, 0.03],
  [0.2, 0.8, 0.045],
  [0.78, 0.84, 0.04],
]

type Props = {
  last4?: string
  expiry?: string
  /** The name as it is typed, set on the card before it exists. */
  holder?: string
  frozen: boolean
  /** A band of light passes over and over, while something is on its way. */
  shimmer: boolean
  /** A veil over the card while it cannot be used. */
  muted?: boolean
  /** The card was just made: a stronger arrival and a tap of success. */
  celebrate?: boolean
  /** The one-time link whose page draws the number, expiry and code on the face. */
  reveal?: string
  /** The shown-number layout with placeholder dots only, for the state gallery. */
  revealPreview?: boolean
  /** The number has been asked for and its link is not here yet. */
  pending?: boolean
  onRevealFail?: () => void
  /** Load mode: the typed amount stands in the number zone, Cash beneath it. */
  load?: CardLoadFace
  /**
   * Load mode on a short screen: the card is drawn this wide, centred, whole and
   * in proportion. Unset, it fills the width it is given.
   */
  fitWidth?: number
}

const noop = () => undefined

/**
 * The card: one physical object in black metal on either page, with a lit
 * contour, layered shadow, a platinum chip, the glass Flash logo lit from
 * within and VISA set in type. It rises in when it appears, tilts toward a
 * finger, catches a sweep of light, and frosts over from its lower edge when
 * frozen. When the number is asked for, the provider's page is laid over the
 * number zone and the masked dots resolve into it under a pass of light.
 * Every motion runs on the UI thread and stands still under Reduce Motion.
 */
const VisaCardArtBase: React.FC<Props> = ({
  last4,
  expiry,
  holder,
  frozen,
  shimmer,
  muted,
  celebrate,
  reveal,
  revealPreview,
  pending,
  onRevealFail = noop,
  load,
  fitWidth,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const reduceMotion = useReduceMotion()
  const still = reduceMotion === true
  const card = sg.visaCard
  const [measured, setMeasured] = useState(() =>
    Math.max(0, Dimensions.get("window").width - 2 * sg.space.page),
  )
  // A fitted card is drawn at its given width in the same commit as its frame,
  // and the full width stays known for when the fit ends.
  const width = fitWidth ?? measured
  const height = width / CARD_RATIO
  const pad = Math.round(width * 0.065)

  const size = useSharedValue({ width, height })
  const enter = useSharedValue(0)
  const sweep = useSharedValue(0)
  const tiltX = useSharedValue(0)
  const tiltY = useSharedValue(0)
  const press = useSharedValue(0)
  const frost = useSharedValue(frozen ? 1 : 0)
  const digits = useSharedValue(0)
  const [frostShown, setFrostShown] = useState(frozen)
  const wasFrozen = useRef(frozen)

  useEffect(() => {
    size.value = { width, height }
  }, [size, width, height])

  // Arrival: up from below, tipped back, settling flat; then one pass of light.
  useEffect(() => {
    if (still) {
      enter.value = 1
      return
    }
    enter.value = 0
    enter.value = withSpring(
      1,
      celebrate ? { damping: 11, stiffness: 90 } : { damping: 16, stiffness: 120 },
    )
    if (!shimmer) {
      sweep.value = 0
      sweep.value = withDelay(
        celebrate ? 420 : 300,
        withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.quad) }),
      )
    }
    if (celebrate) haptic("notificationSuccess")
    // Arrival plays once per card on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, celebrate])

  // The number's page has drawn it (or the gallery shows its dots).
  const [loaded, setLoaded] = useState(false)
  // While something is on its way, the number included, the light keeps passing.
  const glimmer = shimmer || pending === true || (Boolean(reveal) && !loaded)
  useEffect(() => {
    if (!glimmer || still) return undefined
    sweep.value = 0
    sweep.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: 0 }),
        withTiming(0, { duration: 350 }),
      ),
      -1,
    )
    return () => cancelAnimation(sweep)
  }, [glimmer, still, sweep])

  // Frost spreads from the lower edge, toward the freeze button, and melts back.
  useEffect(() => {
    if (wasFrozen.current === frozen) return
    wasFrozen.current = frozen
    if (frozen) {
      setFrostShown(true)
      haptic("rigid")
      frost.value = withTiming(1, {
        duration: still ? 150 : 950,
        easing: Easing.inOut(Easing.quad),
      })
    } else {
      haptic("soft")
      frost.value = withTiming(
        0,
        { duration: still ? 150 : 520, easing: Easing.in(Easing.quad) },
        (done) => {
          if (done) runOnJS(setFrostShown)(false)
        },
      )
    }
  }, [frozen, frost, still])

  // Load mode: the number gives way to the amount being typed, in place. The
  // swap is a plain render with no fade: a face that mounts while a fade is
  // still running can miss its last frame on the New Architecture and stay
  // transparent, and the amount on the card is the one thing this mode is for.
  const breath = useSharedValue(0)
  const land = useSharedValue(0)
  const loadOpen = Boolean(load)
  // Leaving resets the landing, so the next face mounts fully drawn.
  useEffect(() => {
    if (loadOpen) return
    cancelAnimation(land)
    land.value = 0
  }, [loadOpen, land])
  // Sending: the amount breathes until the load settles. A close snaps it back,
  // so a quick reopen draws the amount fully.
  const breathing = load?.breathing === true
  useEffect(() => {
    if (!breathing || still) {
      cancelAnimation(breath)
      breath.value = still || !loadOpen ? 0 : withTiming(0, { duration: 200 })
      return undefined
    }
    breath.value = withRepeat(
      withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    )
    return () => cancelAnimation(breath)
  }, [breathing, still, loadOpen, breath])
  // Loaded: the amount slides down off the card into the balance beneath.
  const landing = load?.landing === true
  useEffect(() => {
    if (!landing) return
    land.value = still
      ? 1
      : withTiming(1, { duration: LOAD_LANDING_MS, easing: Easing.in(Easing.cubic) })
  }, [landing, still, land])

  const resolve = useCallback(() => setLoaded(true), [])
  const showing = Boolean(reveal) || revealPreview === true
  // While the real details show, screen readers skip the masked ones beneath.
  const hiddenWhileShowing = {
    accessibilityElementsHidden: showing,
    importantForAccessibility: showing
      ? ("no-hide-descendants" as const)
      : ("auto" as const),
  }

  // A new link starts masked; the gallery's placeholder dots show at once.
  useEffect(() => {
    setLoaded(Boolean(revealPreview) && !reveal)
  }, [reveal, revealPreview])

  // The page has drawn the number: the dots give way to it as light crosses the card.
  useEffect(() => {
    if (!loaded || !showing) {
      digits.value = still || reveal ? 0 : withTiming(0, { duration: 220 })
      return
    }
    digits.value = still
      ? withTiming(1, { duration: 150 })
      : withDelay(60, withTiming(1, { duration: 460, easing: Easing.out(Easing.cubic) }))
    if (!still && !shimmer) {
      sweep.value = 0
      sweep.value = withTiming(1, { duration: 720, easing: Easing.inOut(Easing.quad) })
    }
    haptic("soft")
  }, [loaded, showing, still, shimmer, reveal, digits, sweep])

  // The tilt follows the finger but never claims the touch: a gesture that is
  // never activated cannot win against the system back swipe, a scroll or a
  // tap on a neighbour, and it is cancelled the moment one of them takes over.
  const tilt = useMemo(
    () =>
      Gesture.Manual()
        .enabled(!still)
        .onTouchesDown((event) => {
          const touch = event.allTouches[0]
          const { width: w, height: h } = size.value
          if (!touch || w <= 0 || h <= 0) return
          const x = Math.min(1, Math.max(-1, (touch.x / w - 0.5) * 2))
          const y = Math.min(1, Math.max(-1, (touch.y / h - 0.5) * 2))
          tiltY.value = withTiming(x * 9, { duration: 160 })
          tiltX.value = withTiming(-y * 7, { duration: 160 })
          press.value = withTiming(1, { duration: 140 })
          runOnJS(haptic)("selection")
        })
        .onTouchesMove((event) => {
          const touch = event.allTouches[0]
          const { width: w, height: h } = size.value
          if (!touch || w <= 0 || h <= 0) return
          tiltY.value = Math.min(1, Math.max(-1, (touch.x / w - 0.5) * 2)) * 9
          tiltX.value = -Math.min(1, Math.max(-1, (touch.y / h - 0.5) * 2)) * 7
        })
        .onTouchesUp((_event, manager) => manager.fail())
        .onTouchesCancelled((_event, manager) => manager.fail())
        .onFinalize(() => {
          tiltX.value = withSpring(0, { damping: 9, stiffness: 140 })
          tiltY.value = withSpring(0, { damping: 9, stiffness: 140 })
          press.value = withTiming(0, { duration: 220 })
          if (!glimmer) {
            sweep.value = 0
            sweep.value = withTiming(1, {
              duration: 850,
              easing: Easing.out(Easing.quad),
            })
          }
        }),
    [still, glimmer, size, tiltX, tiltY, press, sweep],
  )

  const cardStyle = useAnimatedStyle(
    () => ({
      opacity: interpolate(enter.value, [0, 0.35], [0, 1], Extrapolation.CLAMP),
      transform: [
        { perspective: 900 },
        { translateY: (1 - enter.value) * 36 },
        { rotateX: `${(1 - enter.value) * 18 + tiltX.value}deg` },
        { rotateY: `${tiltY.value}deg` },
        { scale: (0.92 + 0.08 * enter.value) * (1 - 0.02 * press.value) },
      ],
    }),
    [enter, tiltX, tiltY, press],
  )

  const band = Math.max(1, width * 0.3)
  const sweepStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          translateX: interpolate(
            sweep.value,
            [0, 1],
            [-band * 1.6, size.value.width + band * 0.6],
          ),
        },
        { rotate: "20deg" },
      ],
    }),
    [sweep, size, band],
  )
  const glowStyle = useAnimatedStyle(
    () => ({
      transform: [
        { translateX: size.value.width * 0.12 + tiltY.value * size.value.width * 0.035 },
        { translateY: tiltX.value * -3 },
        { rotate: "20deg" },
      ],
    }),
    [size, tiltX, tiltY],
  )

  // From the middle of the lower edge out to the far corners, and a little more.
  const reach = 2.1 * Math.sqrt((width / 2) * (width / 2) + height * height)
  const frostStyle = useAnimatedStyle(
    () => ({
      transform: [{ scale: frost.value }],
    }),
    [frost],
  )
  const crystalStyle = useAnimatedStyle(
    () => ({
      opacity: interpolate(frost.value, [0.35, 1], [0, 1], Extrapolation.CLAMP),
    }),
    [frost],
  )
  const labelStyle = useAnimatedStyle(
    () => ({
      opacity: interpolate(frost.value, [0.55, 1], [0, 1], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(frost.value, [0.55, 1], [0.85, 1], Extrapolation.CLAMP) },
      ],
    }),
    [frost],
  )

  const maskedStyle = useAnimatedStyle(
    () => ({ opacity: loadOpen ? 0 : 1 - digits.value }),
    [digits, loadOpen],
  )
  const amountStyle = useAnimatedStyle(
    () => ({
      opacity: (1 - 0.5 * breath.value) * (1 - land.value),
      transform: [
        { translateY: land.value * size.value.height * 0.32 },
        { scale: 1 - 0.12 * land.value },
      ],
    }),
    [breath, land, size],
  )
  const shownStyle = useAnimatedStyle(
    () => ({
      opacity: digits.value,
      transform: [{ translateY: (1 - digits.value) * 3 }],
    }),
    [digits],
  )
  const zone = {
    left: pad,
    bottom: pad,
    width: Math.round(width * REVEAL_ZONE.width),
    height: Math.round(width * REVEAL_ZONE.height),
  }

  const emboss = {
    textShadowColor: card.emboss,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 0.5,
  }
  const issued = Boolean(last4)
  const shownHolder = holder?.trim().toUpperCase()

  return (
    <View
      style={[
        styles.wrap,
        fitWidth === undefined ? null : [styles.fitted, { width: fitWidth }],
      ]}
      onLayout={(event) => {
        if (fitWidth === undefined) setMeasured(event.nativeEvent.layout.width)
      }}
      testID="visa-card-art-wrap"
    >
      <GestureDetector gesture={tilt}>
        <Animated.View style={cardStyle}>
          <Surface
            look={card.surface}
            style={{ height }}
            contentStyle={[styles.content, { padding: pad }]}
            testID="visa-card-art"
            backdrop={
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Svg width={width} height={height} accessible={false}>
                  <Defs>
                    <Pattern
                      id="visaGrain"
                      width={6}
                      height={3}
                      patternUnits="userSpaceOnUse"
                    >
                      <Rect width={6} height={1} fill={card.grain} />
                    </Pattern>
                    <SvgGradient id="visaEdge" x1="0" y1="0" x2="1" y2="1">
                      <Stop offset={0} stopColor={card.edge[0]} />
                      <Stop offset={0.5} stopColor={card.edge[1]} />
                      <Stop offset={1} stopColor={card.edge[2]} />
                    </SvgGradient>
                  </Defs>
                  <Rect width={width} height={height} fill="url(#visaGrain)" />
                  <Rect
                    x={1.25}
                    y={1.25}
                    width={Math.max(0, width - 2.5)}
                    height={Math.max(0, height - 2.5)}
                    rx={card.surface.radius - 1}
                    fill="none"
                    stroke="url(#visaEdge)"
                    strokeWidth={2}
                  />
                </Svg>
                <Animated.View
                  style={[
                    styles.band,
                    { width: width * 0.9, height: height * 2.4, top: -height * 0.7 },
                    glowStyle,
                  ]}
                >
                  <LinearGradient
                    colors={card.glow}
                    {...gradientPoints(90)}
                    style={StyleSheet.absoluteFill}
                  />
                </Animated.View>
                <Animated.View
                  style={[
                    styles.band,
                    { width: band, height: height * 2.4, top: -height * 0.7 },
                    sweepStyle,
                  ]}
                  testID={shimmer ? "visa-card-shimmer" : undefined}
                >
                  <LinearGradient
                    colors={card.specular}
                    {...gradientPoints(90)}
                    style={StyleSheet.absoluteFill}
                  />
                </Animated.View>
              </View>
            }
          >
            <View style={styles.top}>
              <FlashLogo width={Math.round(width * 0.23)} look="lit" />
              <Contactless size={Math.round(width * 0.065)} color={card.inkMuted} />
            </View>
            <CardChip width={Math.round(width * 0.125)} />
            <View style={styles.bottom}>
              {/* Load mode hides the details with a plain parent that is never
                  animated: Reanimated keeps the last value it wrote to a view and
                  puts it back on every commit, over any plain style on that view. */}
              <View style={[styles.detailsSlot, loadOpen && styles.hidden]}>
                <Animated.View style={[styles.details, maskedStyle]}>
                  {shownHolder ? (
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.holder,
                        emboss,
                        {
                          color: card.inkMuted,
                          fontFamily: sg.font.semibold,
                          fontSize: Math.round(width * 0.034),
                        },
                      ]}
                    >
                      {shownHolder}
                    </Text>
                  ) : null}
                  <Text
                    numberOfLines={1}
                    {...hiddenWhileShowing}
                    testID="visa-card-masked-number"
                    style={[
                      styles.number,
                      emboss,
                      {
                        color: issued ? card.ink : card.inkMuted,
                        fontFamily: sg.font.semibold,
                        fontSize: Math.round(width * 0.05),
                      },
                    ]}
                  >
                    {issued ? `••••  ${last4}` : "••••  ••••  ••••  ••••"}
                  </Text>
                  {expiry ? (
                    <Text
                      numberOfLines={1}
                      {...hiddenWhileShowing}
                      style={[
                        styles.expiry,
                        emboss,
                        {
                          color: card.inkMuted,
                          fontFamily: sg.font.medium,
                          fontSize: Math.round(width * 0.034),
                        },
                      ]}
                      testID="visa-card-expiry"
                    >
                      {expiry}
                    </Text>
                  ) : null}
                </Animated.View>
              </View>
              <Text
                style={[
                  styles.brand,
                  emboss,
                  {
                    color: card.ink,
                    fontFamily: sg.font.bold,
                    fontSize: Math.round(width * 0.078),
                  },
                ]}
              >
                VISA
              </Text>
            </View>
            {load ? (
              <View
                pointerEvents="none"
                style={[
                  styles.loadFace,
                  { left: pad, bottom: pad, width: Math.round(width * 0.66) },
                ]}
                testID="visa-card-load-face"
              >
                <Animated.Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  testID="visa-card-load-amount"
                  style={[
                    styles.loadAmount,
                    emboss,
                    {
                      color: load.empty ? card.inkMuted : card.ink,
                      fontFamily: sg.font.bold,
                      fontSize: Math.round(width * 0.1),
                      lineHeight: Math.round(width * 0.118),
                    },
                    amountStyle,
                  ]}
                >
                  {load.amount}
                  {load.rest ? (
                    <Text testID="visa-card-load-rest" style={{ color: card.inkMuted }}>
                      {load.rest}
                    </Text>
                  ) : null}
                </Animated.Text>
                {load.cash ? (
                  <View style={[styles.cashRow, { gap: Math.round(width * 0.018) }]}>
                    <CashCoin
                      size={
                        fitWidth === undefined
                          ? Math.round(width * 0.05)
                          : Math.max(13, Math.round(width * 0.05))
                      }
                    />
                    <Text
                      numberOfLines={1}
                      testID="visa-card-load-cash"
                      style={[
                        styles.expiry,
                        emboss,
                        {
                          color: card.inkMuted,
                          fontFamily: sg.font.medium,
                          // A fitted card keeps its Cash line readable.
                          fontSize:
                            fitWidth === undefined
                              ? Math.round(width * 0.036)
                              : Math.max(11, Math.round(width * 0.036)),
                        },
                      ]}
                    >
                      {load.cash}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            {showing ? (
              <Animated.View
                pointerEvents="none"
                style={[styles.zone, zone, shownStyle]}
                testID="visa-card-revealed"
              >
                {reveal ? (
                  <RevealFace url={reveal} onShown={resolve} onFail={onRevealFail} />
                ) : (
                  <View style={styles.previewDigits}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.number,
                        emboss,
                        {
                          color: card.ink,
                          fontFamily: sg.font.semibold,
                          fontSize: Math.round(zone.width * 0.08),
                        },
                      ]}
                    >
                      {"••••  ••••  ••••  ••••"}
                    </Text>
                    <View style={[styles.previewRow, { gap: zone.width * 0.08 }]}>
                      {["••/••", "•••"].map((dots) => (
                        <Text
                          key={dots}
                          style={[
                            styles.expiry,
                            emboss,
                            {
                              color: card.inkMuted,
                              fontFamily: sg.font.medium,
                              fontSize: Math.round(zone.width * 0.054),
                            },
                          ]}
                        >
                          {dots}
                        </Text>
                      ))}
                    </View>
                  </View>
                )}
              </Animated.View>
            ) : null}
            {muted ? (
              <View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { backgroundColor: card.veil }]}
              />
            ) : null}
            {frostShown ? (
              <View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, styles.center]}
                testID={frozen ? "visa-card-frozen" : undefined}
              >
                <Animated.View
                  style={[
                    styles.frost,
                    {
                      width: reach,
                      height: reach,
                      borderRadius: reach / 2,
                      left: width / 2 - reach / 2,
                      top: height - reach / 2,
                      backgroundColor: card.frost.fill,
                    },
                    frostStyle,
                  ]}
                />
                <Animated.View style={[StyleSheet.absoluteFill, crystalStyle]}>
                  {CRYSTALS.map(([x, y, s]) => (
                    <View
                      key={`${x}-${y}`}
                      style={[
                        styles.crystal,
                        {
                          left: x * width - (s * width) / 2,
                          top: y * height - (s * width) / 2,
                        },
                      ]}
                    >
                      <Snowflake
                        size={Math.round(s * width)}
                        color={card.frost.crystal}
                        strokeWidth={1.4}
                      />
                    </View>
                  ))}
                </Animated.View>
                <Animated.View
                  style={[styles.frozenLabel, { gap: sg.space.sm }, labelStyle]}
                >
                  <Snowflake size={Math.round(width * 0.11)} color={card.frost.text} />
                  <Text
                    style={[
                      styles.frozenText,
                      { color: card.frost.text, fontFamily: sg.font.semibold },
                    ]}
                  >
                    {LL.VisaCard.frozen()}
                  </Text>
                </Animated.View>
              </View>
            ) : null}
          </Surface>
          <Glint
            size={sg.size.glint.hero}
            look={sg.hero.glint}
            style={[styles.glint, { right: width * 0.16 }]}
            testID="visa-card-glint"
          />
        </Animated.View>
      </GestureDetector>
    </View>
  )
}

/** The card draws again only when what it shows changes, never for the balance count. */
export const VisaCardArt = React.memo(VisaCardArtBase)

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "stretch",
  },
  fitted: {
    alignSelf: "center",
  },
  content: {
    flex: 1,
    justifyContent: "space-between",
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bottom: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  details: {
    flexShrink: 1,
    gap: 2,
  },
  // Takes the details' place in the bottom row: shrinks like them, no size of its own.
  detailsSlot: {
    flexShrink: 1,
  },
  hidden: {
    opacity: 0,
  },
  holder: {
    letterSpacing: 1.5,
  },
  number: {
    letterSpacing: 1.5,
    fontVariant: ["tabular-nums"],
  },
  expiry: {
    letterSpacing: 1,
    fontVariant: ["tabular-nums"],
  },
  brand: {
    letterSpacing: 1,
  },
  band: {
    position: "absolute",
    left: 0,
  },
  zone: {
    position: "absolute",
  },
  loadFace: {
    position: "absolute",
    gap: 2,
  },
  loadAmount: {
    letterSpacing: -0.5,
    fontVariant: ["tabular-nums"],
  },
  cashRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  previewDigits: {
    flex: 1,
    justifyContent: "flex-end",
    gap: 4,
  },
  previewRow: {
    flexDirection: "row",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  frost: {
    position: "absolute",
  },
  crystal: {
    position: "absolute",
  },
  frozenLabel: {
    flexDirection: "row",
    alignItems: "center",
  },
  frozenText: {
    fontSize: 20,
    letterSpacing: 0.5,
  },
  glint: {
    position: "absolute",
    top: -7,
  },
})
