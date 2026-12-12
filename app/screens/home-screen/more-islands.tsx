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

  const finish = React.useCallback(() => {
    mountedRef.current = false
    setMounted(false)
    // iOS reports the end through the modal's own dismissal, below.
    if (Platform.OS !== "ios") hiddenRef.current?.()
  }, [])

  const open = () => {
    progress.value = withTiming(1, {
      duration: timing(OPEN_MS),
      easing: Easing.out(Easing.cubic),
    })
  }

  React.useEffect(() => {
    if (isVisible) {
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
      onRequestClose={onClose}
      onDismiss={Platform.OS === "ios" ? onHidden : undefined}
      testID="home-more-sheet"
    >
      {/* The modal's own window, measured for its own system bars. */}
      <SafeAreaProvider style={styles.fill}>
        <MoreIslandsBody items={items} onClose={onClose} progress={progress} />
      </SafeAreaProvider>
    </Modal>
  )
}

const MoreIslandsBody: React.FC<{
  items: MoreItem[]
  onClose: () => void
  progress: SharedValue<number>
}> = ({ items, onClose, progress }) => {
  const sg = useStyleGuide()
  const m = sg.size.moreIslands
  const look = sg.moreIslands
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()

  const cards = items.filter((item) => item.group === "card")
  const tools = items.filter((item) => item.group === "tool")
  const pills = items.filter((item) => item.group === "pill")

  const islandWidth = Math.min(m.width, width - 2 * m.edge)
  const groupWidth = Math.min(m.groupWidth, islandWidth)
  const cardChrome = m.cardPadTop + m.cardLabelGap + m.labelLine + m.cardLabelBottom
  const toolsHeight =
    m.toolPadTop + m.tile + m.toolLabelGap + 2 * m.toolLabelLine + m.toolPadBottom
  const islandsAbove =
    (tools.length ? toolsHeight + m.gap : 0) + (pills.length ? m.pillHeight + m.gap : 0)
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
  const pillWidth = (groupWidth - m.pillGap) / 2

  const veilStyle = useAnimatedStyle(() => ({ opacity: progress.value }), [progress])
  const riseStyle = useAnimatedStyle(
    () => ({
      opacity: progress.value,
      transform: [{ translateY: (1 - progress.value) * m.rise }],
    }),
    [progress, m.rise],
  )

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
                onPress={item.onPress}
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
                <Text numberOfLines={1} style={[label, styles.centerText]}>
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
                onPress={item.onPress}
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
        {pills.length > 0 && (
          <View style={[styles.row, { gap: m.pillGap, width: groupWidth }]}>
            {pills.map((item) => {
              const isSwitch = item.checked !== undefined
              return (
                <Pressable
                  key={item.key}
                  onPress={item.onPress}
                  accessibilityRole={isSwitch ? "switch" : "button"}
                  accessibilityLabel={item.label}
                  accessibilityState={isSwitch ? { checked: item.checked } : undefined}
                  testID={`home-more-${item.key}`}
                  style={(state) => [{ width: pillWidth }, pressed(state)]}
                >
                  <Surface
                    look={look.pill}
                    style={{ height: m.pillHeight }}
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
  spread: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "flex-start",
  },
  center: { alignItems: "center" },
  centerFill: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  centerText: { textAlign: "center" },
  pill: { flexDirection: "row", alignItems: "center" },
  pillSwitch: { gap: 7, paddingLeft: 8, paddingRight: 6 },
  pillCentered: { justifyContent: "center", gap: 10, paddingHorizontal: 12 },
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
