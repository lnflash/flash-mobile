import React from "react"
import {
  Image,
  Modal,
  Platform,
  Pressable,
  PressableStateCallbackType,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import LinearGradient from "react-native-linear-gradient"
import Animated, {
  Easing,
  runOnJS,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context"
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from "react-native-svg"

import doctorBird from "@app/components/flashcard-v2-art/faces/doctor-bird.png"
import { FlashLogo, SgIcon, SgIconName, Surface } from "@app/components/style-guide"
import { ActionArtwork } from "@app/components/style-guide/action-artwork"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { gradientPoints, useStyleGuide } from "@app/rne-theme/style-guide"
import { CARD_RATIO } from "@app/screens/visa-card-screen/load-mode"
import { CardChip, Contactless } from "@app/screens/visa-card-screen/visa-card-parts"

export type MoreItem = {
  key: string
  /** Where it sits: the cards island, the tools row, or the pill row. */
  group: "card" | "tool" | "pill"
  icon: SgIconName
  label: string
  onPress: () => void
  /** A card's picture: the hummingbird eCash Card face, or the bare Visa card. */
  picture?: "ecash" | "visa"
  /** A pill with this set is a switch, on when true. */
  checked?: boolean
}

type Props = {
  isVisible: boolean
  onClose: () => void
  items: MoreItem[]
  /** Called once the islands have finished hiding. */
  onHidden?: () => void
}

const OPEN_MS = 240
const CLOSE_MS = 190

/** How wide each card picture is drawn: full size, or smaller on a short screen. */
export function moreCardWidth({
  islandWidth,
  room,
  full,
  min,
  padSide,
  gap,
}: {
  islandWidth: number
  /** The height left for the picture once everything else has its place. */
  room: number
  full: number
  min: number
  padSide: number
  gap: number
}): number {
  const column = (islandWidth - 2 * padSide - gap) / 2
  const byHeight = room * CARD_RATIO
  return Math.max(min, Math.floor(Math.min(full, column, byHeight)))
}

/** Inside spacing of the two kinds of pill. */
const PILL = {
  switchGap: 7,
  switchPadLeft: 8,
  switchPadRight: 6,
  buttonGap: 10,
  buttonPad: 12,
}

/**
 * A label's width before it has been measured: Inter SemiBold runs about
 * 0.42 of the type size per character.
 */
export const estimateLabelWidth = (text: string, fontSize: number): number =>
  text.length * fontSize * 0.42

/**
 * Whether the pills stand one above the other: only when a label, measured at
 * the size it is drawn, does not fit beside its icon (and switch) at half width.
 */
export function stackMorePills({
  groupWidth,
  pills,
  sizes,
}: {
  groupWidth: number
  /** Each pill's label width, and whether it carries the switch. */
  pills: Array<{ width: number; isSwitch: boolean }>
  sizes: {
    pillGap: number
    coin: number
    sparkle: number
    switchWidth: number
  }
}): boolean {
  if (pills.length < 2) return false
  const half = (groupWidth - sizes.pillGap) / 2
  return pills.some(({ width, isSwitch }) => {
    const room = isSwitch
      ? half -
        PILL.switchPadLeft -
        PILL.switchPadRight -
        sizes.coin -
        2 * PILL.switchGap -
        sizes.switchWidth
      : half - 2 * PILL.buttonPad - sizes.sparkle - PILL.buttonGap
    return width > room + 0.5
  })
}

/**
 * What More opens: a pale veil over Home and, at the bottom, three glass
 * islands that never touch (the cards, the money tools, two pills) above a
 * round close button. An island with nothing in it is not drawn.
 *
 * The overlay mounts and unmounts as one unit in its own modal. Its fade and
 * rise are shared values on views that stay mounted for as long as it is
 * shown; no layout animation runs here (ENG-929).
 */
export const MoreIslands: React.FC<Props> = ({ isVisible, onClose, items, onHidden }) => {
  const reduceMotion = useReduceMotion()
  const progress = useSharedValue(0)
  const [mounted, setMounted] = React.useState(false)
  const mountedRef = React.useRef(false)
  const hiddenRef = React.useRef(onHidden)
  hiddenRef.current = onHidden
  const timing = (ms: number) => (reduceMotion === false ? ms : 1)

  // Set when a close has finished fading, until the hide has been committed.
  const hidingRef = React.useRef(false)
  // From the moment a close starts, nothing in the overlay takes a touch.
  const [closing, setClosing] = React.useState(false)
  // Entries take a press only once the open has settled, so a second tap on
  // More cannot land on whatever sits over it.
  const readyRef = React.useRef(false)
  // Set the moment a close is asked for from inside the menu; a new open clears it.
  const closeAskedRef = React.useRef(false)
  const visibleRef = React.useRef(isVisible)
  visibleRef.current = isVisible
  const markReady = React.useCallback(() => {
    if (visibleRef.current && !closeAskedRef.current) readyRef.current = true
  }, [])
  // A close is under way as soon as it is asked for or the parent hides the
  // menu: shut the press path now, before any re-render or native update.
  if (!isVisible) readyRef.current = false
  const requestClose = React.useCallback(() => {
    closeAskedRef.current = true
    readyRef.current = false
    onClose()
  }, [onClose])

  const finish = React.useCallback(() => {
    mountedRef.current = false
    hidingRef.current = true
    setMounted(false)
  }, [])

  // Android reports the end once the hide is committed; iOS reports it through
  // the modal's own native dismissal, below.
  React.useEffect(() => {
    if (mounted || !hidingRef.current) return
    hidingRef.current = false
    if (Platform.OS !== "ios") hiddenRef.current?.()
  }, [mounted])

  const open = () => {
    progress.value = withTiming(
      1,
      { duration: timing(OPEN_MS), easing: Easing.out(Easing.cubic) },
      (done) => {
        if (done) runOnJS(markReady)()
      },
    )
  }

  React.useEffect(() => {
    if (isVisible) {
      closeAskedRef.current = false
      setClosing(false)
      if (mountedRef.current) {
        // Reopened while closing: turn the same views back around.
        open()
        return
      }
      mountedRef.current = true
      progress.value = 0
      setMounted(true)
      return
    }
    if (!mountedRef.current) return
    setClosing(true)
    progress.value = withTiming(
      0,
      { duration: timing(CLOSE_MS), easing: Easing.in(Easing.quad) },
      (done) => {
        if (done) runOnJS(finish)()
      },
    )
    // Only a change of visibility starts a fade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible])

  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      visible={mounted}
      onShow={open}
      onRequestClose={requestClose}
      onDismiss={Platform.OS === "ios" ? onHidden : undefined}
      testID="home-more-sheet"
    >
      {/* The modal's own window, measured for its own system bars. */}
      <SafeAreaProvider style={styles.fill}>
        <MoreIslandsBody
          items={items}
          onClose={requestClose}
          progress={progress}
          closing={closing}
          ready={readyRef}
        />
      </SafeAreaProvider>
    </Modal>
  )
}

const MoreIslandsBody: React.FC<{
  items: MoreItem[]
  onClose: () => void
  progress: SharedValue<number>
  closing: boolean
  ready: React.MutableRefObject<boolean>
}> = ({ items, onClose, progress, closing, ready }) => {
  const sg = useStyleGuide()
  const m = sg.size.moreIslands
  const look = sg.moreIslands
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  const { width, height, fontScale } = useWindowDimensions()
  // Labels grow with the phone's text size up to a cap, and the sums below
  // count that growth so the islands still fit.
  const scale = Math.min(Math.max(fontScale, 1), m.maxFontScale)
  const toolScale = Math.min(scale, m.toolMaxFontScale)

  const cards = items.filter((item) => item.group === "card")
  const tools = items.filter((item) => item.group === "tool")
  const pills = items.filter((item) => item.group === "pill")

  const islandWidth = Math.min(m.width, width - 2 * m.edge)
  const groupWidth = Math.min(m.groupWidth, islandWidth)
  const cardChrome =
    m.cardPadTop + m.cardLabelGap + m.labelLine * scale + m.cardLabelBottom
  const toolsHeight =
    m.toolPadTop +
    m.tile +
    m.toolLabelGap +
    2 * m.toolLabelLine * toolScale +
    m.toolPadBottom
  // The pill labels, measured off screen at the size they are drawn. Until
  // they report, an estimate stands in.
  const [measured, setMeasured] = React.useState<Record<string, number>>({})
  const labelSize = m.labelSize * scale
  const stackPills = stackMorePills({
    groupWidth,
    pills: pills.map((item) => ({
      width: measured[item.label] ?? estimateLabelWidth(item.label, labelSize),
      isSwitch: item.checked !== undefined,
    })),
    sizes: m,
  })
  const pillHeight = Math.max(m.pillHeight, m.labelLine * scale + 2 * m.pillPadV)
  const pillRows = stackPills ? pills.length : Math.min(1, pills.length)
  const pillsHeight = pillRows * pillHeight + Math.max(0, pillRows - 1) * m.pillGap
  const islandsAbove =
    (tools.length ? toolsHeight + m.gap : 0) + (pills.length ? pillsHeight + m.gap : 0)
  const room =
    height -
    insets.top -
    insets.bottom -
    2 * m.edge -
    m.close -
    m.closeGap -
    islandsAbove -
    cardChrome
  const cardWidth = moreCardWidth({
    islandWidth,
    room,
    full: m.cardWidth,
    min: m.cardMinWidth,
    padSide: m.cardPadSide,
    gap: m.cardGap,
  })
  const cardHeight = Math.round(cardWidth / CARD_RATIO)
  const column = (islandWidth - 2 * m.cardPadSide - m.cardGap) / 2
  const toolWidth = Math.min(m.toolWidth, (groupWidth - 12) / Math.max(1, tools.length))
  const pillWidth = stackPills ? groupWidth : (groupWidth - m.pillGap) / 2

  const veilStyle = useAnimatedStyle(() => ({ opacity: progress.value }), [progress])
  const riseStyle = useAnimatedStyle(
    () => ({
      opacity: progress.value,
      transform: [{ translateY: (1 - progress.value) * m.rise }],
    }),
    [progress, m.rise],
  )

  /** An entry's press: taken once, only after the open has settled and before any close. */
  const whenReady = (act: () => void) => () => {
    if (!ready.current) return
    // The first accepted press closes the path, so a second press in the
    // same frame cannot replace the chosen action.
    ready.current = false
    act()
  }
  const pressed = ({ pressed: down }: PressableStateCallbackType) =>
    down ? { opacity: sg.firstOpen.pressedOpacity } : null
  const label = {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: m.labelSize,
    lineHeight: m.labelLine,
  }

  return (
    <View
      style={styles.fill}
      pointerEvents={closing ? "none" : "auto"}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      testID="home-more-islands"
    >
      <Animated.View style={[StyleSheet.absoluteFill, veilStyle]}>
        <LinearGradient
          colors={look.veil}
          {...gradientPoints(180)}
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel={LL.common.close()}
          onPress={onClose}
          testID="home-more-dismiss"
        />
      </Animated.View>
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.stack,
          {
            gap: m.gap,
            paddingTop: insets.top + m.edge,
            paddingBottom: insets.bottom + m.edge,
          },
          riseStyle,
        ]}
      >
        {cards.length > 0 && (
          <Surface
            look={look.island}
            style={{ width: islandWidth }}
            contentStyle={[
              styles.row,
              {
                gap: m.cardGap,
                paddingTop: m.cardPadTop,
                paddingBottom: m.cardLabelBottom,
                paddingHorizontal: m.cardPadSide,
              },
            ]}
            testID="home-more-cards"
          >
            {cards.map((item) => (
              <Pressable
                key={item.key}
                onPress={whenReady(item.onPress)}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                testID={`home-more-${item.key}`}
                style={(state) => [
                  styles.center,
                  { width: column, gap: m.cardLabelGap },
                  pressed(state),
                ]}
              >
                <View
                  style={{
                    width: cardWidth,
                    height: cardHeight,
                    borderRadius: Math.round(cardWidth * 0.06),
                    boxShadow: look.cardShadow,
                  }}
                >
                  {item.picture === "visa" ? (
                    <VisaPicture width={cardWidth} height={cardHeight} />
                  ) : (
                    <Image
                      source={doctorBird}
                      resizeMode="cover"
                      style={{
                        width: cardWidth,
                        height: cardHeight,
                        borderRadius: Math.round(cardWidth * 0.06),
                      }}
                    />
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  maxFontSizeMultiplier={m.maxFontScale}
                  style={[label, styles.centerText]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </Surface>
        )}
        {tools.length > 0 && (
          <Surface
            look={look.toolsIsland}
            style={{ width: groupWidth }}
            contentStyle={[
              styles.spread,
              { paddingTop: m.toolPadTop, paddingBottom: m.toolPadBottom },
            ]}
            testID="home-more-tools"
          >
            {tools.map((item) => (
              <Pressable
                key={item.key}
                onPress={whenReady(item.onPress)}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                testID={`home-more-${item.key}`}
                style={(state) => [
                  styles.center,
                  { width: toolWidth, gap: m.toolLabelGap },
                  pressed(state),
                ]}
              >
                <Surface
                  look={look.tile}
                  style={{ width: m.tile, height: m.tile }}
                  contentStyle={styles.centerFill}
                >
                  <ActionArtwork name={item.icon} size={m.tileIcon} />
                </Surface>
                <Text
                  numberOfLines={2}
                  textBreakStrategy="balanced"
                  maxFontSizeMultiplier={m.toolMaxFontScale}
                  style={[
                    label,
                    styles.centerText,
                    { fontSize: m.toolLabelSize, lineHeight: m.toolLabelLine },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </Surface>
        )}
        {pills.length > 1 && (
          <View pointerEvents="none" style={styles.measure}>
            {pills.map((item) => (
              <Text
                key={item.key}
                accessible={false}
                importantForAccessibility="no-hide-descendants"
                maxFontSizeMultiplier={m.maxFontScale}
                style={[label, styles.measureText]}
                onLayout={(event) => {
                  const width = event.nativeEvent.layout.width
                  setMeasured((known) =>
                    known[item.label] === width
                      ? known
                      : { ...known, [item.label]: width },
                  )
                }}
              >
                {item.label}
              </Text>
            ))}
          </View>
        )}
        {pills.length > 0 && (
          <View
            style={[
              stackPills ? styles.column : styles.row,
              { gap: m.pillGap, width: groupWidth },
            ]}
          >
            {pills.map((item) => {
              const isSwitch = item.checked !== undefined
              return (
                <Pressable
                  key={item.key}
                  onPress={whenReady(item.onPress)}
                  accessibilityRole={isSwitch ? "switch" : "button"}
                  accessibilityLabel={item.label}
                  accessibilityState={isSwitch ? { checked: item.checked } : undefined}
                  testID={`home-more-${item.key}`}
                  style={(state) => [{ width: pillWidth }, pressed(state)]}
                >
                  <Surface
                    look={look.pill}
                    style={{ minHeight: pillHeight }}
                    contentStyle={[
                      styles.pill,
                      isSwitch ? styles.pillSwitch : styles.pillCentered,
                    ]}
                  >
                    {item.icon === "sparkle" ? (
                      <Sparkle size={m.sparkle} />
                    ) : (
                      <ActionArtwork
                        name={item.icon}
                        size={isSwitch ? m.coin : m.sparkle}
                      />
                    )}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      maxFontSizeMultiplier={m.maxFontScale}
                      style={[label, isSwitch ? styles.grow : null]}
                    >
                      {item.label}
                    </Text>
                    {isSwitch && <SwitchTrack on={item.checked === true} />}
                  </Surface>
                </Pressable>
              )
            })}
          </View>
        )}
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={LL.common.close()}
          testID="home-more-close"
          style={(state) => [{ marginTop: m.closeGap - m.gap }, pressed(state)]}
        >
          <Surface
            look={{ ...sg.primaryButton.surface, radius: m.close / 2 }}
            style={{ width: m.close, height: m.close }}
            contentStyle={styles.centerFill}
          >
            <SgIcon name="close" size={m.closeIcon} look={sg.primaryButton.icon} />
          </Surface>
        </Pressable>
      </Animated.View>
    </View>
  )
}

/** Ask Flash's mark: two gold four-point stars. */
const Sparkle: React.FC<{ size: number }> = ({ size }) => {
  const { moreIslands } = useStyleGuide()
  const gold = moreIslands.sparkle
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" accessible={false}>
      <Defs>
        <SvgGradient id="moreSparkle" x1="0.1" y1="0" x2="0.72" y2="1">
          {gold.colors.map((color, index) => (
            <Stop key={color} offset={gold.stops[index]} stopColor={color} />
          ))}
        </SvgGradient>
      </Defs>
      <Path
        d="M14 3c.8 6.2 3.8 9.2 10 10-6.2.8-9.2 3.8-10 10-.8-6.2-3.8-9.2-10-10 6.2-.8 9.2-3.8 10-10z"
        fill="url(#moreSparkle)"
        stroke={gold.stroke}
        strokeLinejoin="round"
      />
      <Path
        d="M25 19.5c.4 2.6 1.4 3.6 4 4-2.6.4-3.6 1.4-4 4-.4-2.6-1.4-3.6-4-4 2.6-.4 3.6-1.4 4-4z"
        fill="url(#moreSparkle)"
        stroke={gold.stroke}
        strokeLinejoin="round"
      />
    </Svg>
  )
}

/** The switch drawn inside the Bitcoin pill. The pill itself is the control. */
const SwitchTrack: React.FC<{ on: boolean }> = ({ on }) => {
  const sg = useStyleGuide()
  const m = sg.size.moreIslands
  const look = sg.moreIslands
  return (
    <View
      style={[
        styles.track,
        on ? styles.trackOn : styles.trackOff,
        {
          width: m.switchWidth,
          height: m.switchHeight,
          borderRadius: m.switchHeight / 2,
          padding: m.switchPad,
          backgroundColor: on ? undefined : look.switchOff,
        },
      ]}
    >
      {on && (
        <LinearGradient
          colors={look.switchOn.colors}
          {...gradientPoints(look.switchOn.angle)}
          style={StyleSheet.absoluteFill}
        />
      )}
      <View
        style={{
          width: m.thumb,
          height: m.thumb,
          borderRadius: m.thumb / 2,
          backgroundColor: look.thumb,
          boxShadow: look.thumbShadow,
        }}
      />
    </View>
  )
}

/**
 * The Visa card as the card screen draws it, small, still and bare: black
 * metal, the lit Flash logo, the contactless mark, the chip and VISA. No
 * number, expiry, name or balance.
 */
const VisaPicture: React.FC<{ width: number; height: number }> = ({ width, height }) => {
  const sg = useStyleGuide()
  const card = sg.visaCard
  const radius = Math.round(width * 0.06)
  const pad = Math.round(width * 0.065)
  return (
    <Surface
      look={{ ...card.surface, radius, shadow: undefined }}
      style={{ width, height }}
      contentStyle={[styles.visa, { padding: pad }]}
      testID="home-more-visa-picture"
    >
      <View style={styles.visaTop}>
        <FlashLogo width={Math.round(width * 0.23)} look="lit" />
        <Contactless size={Math.round(width * 0.065)} color={card.inkMuted} />
      </View>
      <CardChip width={Math.round(width * 0.125)} />
      <Text
        maxFontSizeMultiplier={1}
        style={[
          styles.visaBrand,
          {
            color: card.ink,
            fontFamily: sg.font.bold,
            fontSize: Math.round(width * 0.078),
            textShadowColor: card.emboss,
          },
        ]}
      >
        VISA
      </Text>
    </Surface>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  row: {
    flexDirection: "row",
    justifyContent: "center",
  },
  column: { alignItems: "stretch" },
  spread: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "flex-start",
  },
  center: { alignItems: "center" },
  centerFill: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  centerText: { textAlign: "center" },
  pill: { flexDirection: "row", alignItems: "center" },
  pillSwitch: {
    gap: PILL.switchGap,
    paddingLeft: PILL.switchPadLeft,
    paddingRight: PILL.switchPadRight,
  },
  pillCentered: {
    justifyContent: "center",
    gap: PILL.buttonGap,
    paddingHorizontal: PILL.buttonPad,
  },
  measure: { position: "absolute", left: 0, top: 0, width: 1000, opacity: 0 },
  measureText: { alignSelf: "flex-start" },
  grow: { flex: 1 },
  track: { flexDirection: "row", overflow: "hidden" },
  trackOn: { justifyContent: "flex-end" },
  trackOff: { justifyContent: "flex-start" },
  visa: { justifyContent: "space-between" },
  visaTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  visaBrand: {
    alignSelf: "flex-end",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 0.5,
  },
})
