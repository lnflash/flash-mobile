import React, { useEffect, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import ReactNativeHapticFeedback from "react-native-haptic-feedback"
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated"
import Svg, { Path, Rect } from "react-native-svg"

import {
  BigAmount,
  CashCoin,
  SgIcon,
  Surface,
  type SgIconName,
} from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import type { VisaCardLoad, VisaCardRecentPurchase } from "./view-model"

type HapticKind =
  | "selection"
  | "soft"
  | "rigid"
  | "impactLight"
  | "impactMedium"
  | "notificationSuccess"

/** A short tap of the phone's motor; the phone's own setting decides if it runs. */
export const haptic = (kind: HapticKind): void => {
  ReactNativeHapticFeedback.trigger(kind, {
    enableVibrateFallback: false,
    ignoreAndroidSystemSettings: false,
  })
}

/** The snowflake the guide has no symbol for, drawn in its line style. */
export const Snowflake: React.FC<{
  size: number
  color: string
  strokeWidth?: number
}> = ({ size, color, strokeWidth = 1.8 }) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
  >
    <Path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
    <Path d="M12 3l-2 2M12 3l2 2M12 21l-2-2M12 21l2-2" />
    <Path d="M4.2 7.5l.7 2.7M4.2 7.5l2.7-.7M19.8 16.5l-.7-2.7M19.8 16.5l-2.7.7" />
    <Path d="M19.8 7.5l-2.7-.7M19.8 7.5l-.7 2.7M4.2 16.5l2.7.7M4.2 16.5l.7-2.7" />
  </Svg>
)

/** The chip, drawn in the card's own metal. */
export const CardChip: React.FC<{ width: number }> = ({ width }) => {
  const { visaCard } = useStyleGuide()
  const height = width * 0.76
  return (
    <Svg width={width} height={height} viewBox="0 0 50 38" accessible={false}>
      <Rect x={0.5} y={0.5} width={49} height={37} rx={7} fill={visaCard.chip[1]} />
      <Rect x={1.5} y={1.5} width={47} height={35} rx={6} fill={visaCard.chip[0]} />
      <Rect x={16} y={1.5} width={18} height={35} fill={visaCard.chip[2]} />
      <Path
        d="M1.5 13h14.5M1.5 25h14.5M34 13h14.5M34 25h14.5M16 19h18M16 1.5v35M34 1.5v35"
        stroke={visaCard.chipLine}
        strokeWidth={1.1}
        fill="none"
      />
      <Rect
        x={1.5}
        y={1.5}
        width={47}
        height={35}
        rx={6}
        fill="none"
        stroke={visaCard.chip[3]}
        strokeOpacity={0.6}
      />
    </Svg>
  )
}

/** The contactless symbol: three arcs. */
export const Contactless: React.FC<{ size: number; color: string }> = ({
  size,
  color,
}) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={1.9}
    strokeLinecap="round"
    accessible={false}
  >
    <Path d="M7.5 8.5a5 5 0 0 1 0 7" />
    <Path d="M11 6a8.5 8.5 0 0 1 0 12" />
    <Path d="M14.5 3.5a12 12 0 0 1 0 17" />
  </Svg>
)

/** A symbol in a soft round, for a state that has something to say. */
export const SymbolDisc: React.FC<{
  icon: SgIconName
  tone: "plain" | "danger"
}> = ({ icon, tone }) => {
  const sg = useStyleGuide()
  const danger = tone === "danger"
  return (
    <Surface
      look={{
        ...sg.list.surface,
        radius: sg.size.actionHeight / 2,
        fill: danger ? sg.visaCard.dangerSoft : sg.list.surface.fill,
      }}
      style={{ width: sg.size.actionHeight, height: sg.size.actionHeight }}
      contentStyle={styles.center}
    >
      <SgIcon
        name={icon}
        size={sg.size.icon.more}
        look={
          danger
            ? { ...sg.list.headerIcon, color: sg.visaCard.danger }
            : sg.list.headerIcon
        }
      />
    </Surface>
  )
}

/** A dot that breathes while something is on its way. */
export const PulseDot: React.FC<{ color: string; size?: number }> = ({
  color,
  size = 8,
}) => {
  const pulse = useSharedValue(0)
  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      // A few breaths, then still: an endless loop keeps the screen from idling.
      9,
      true,
    )
    return () => cancelAnimation(pulse)
  }, [pulse])
  const style = useAnimatedStyle(
    () => ({
      opacity: 0.35 + 0.65 * pulse.value,
      transform: [{ scale: 0.8 + 0.3 * pulse.value }],
    }),
    [pulse],
  )
  return (
    <Animated.View
      style={[
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        style,
      ]}
    />
  )
}

/** One short line about a state in flight: a spinner or a breathing dot, then words. */
export const StatusPill: React.FC<{ text: string; spinner?: boolean }> = ({
  text,
  spinner,
}) => {
  const sg = useStyleGuide()
  return (
    <Surface
      look={{ ...sg.list.surface, radius: sg.size.cardPillHeight / 2 }}
      style={[styles.selfCenter, { height: sg.size.cardPillHeight }]}
      contentStyle={[
        styles.pill,
        {
          minHeight: sg.size.cardPillHeight,
          paddingHorizontal: sg.space.page,
          gap: sg.space.md,
        },
      ]}
    >
      {spinner ? (
        <ActivityIndicator size="small" color={sg.color.textMuted} />
      ) : (
        <PulseDot color={sg.color.textMuted} />
      )}
      <Text
        style={{
          color: sg.color.text,
          fontFamily: sg.font.semibold,
          fontSize: sg.type.label.size,
        }}
      >
        {text}
      </Text>
    </Surface>
  )
}

/** The small tag that marks a test tool. */
export const TestTag: React.FC = () => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  return (
    <Surface
      look={{
        radius: 8,
        fill: sg.visaCard.tag.fill,
        borderColor: sg.visaCard.testOutline,
        shadow: sg.cardPill.surface.shadow,
      }}
      contentStyle={styles.tag}
    >
      <Text
        style={[
          styles.tagText,
          { color: sg.visaCard.tag.text, fontFamily: sg.font.bold },
        ]}
      >
        {LL.VisaCard.testTag()}
      </Text>
    </Surface>
  )
}

/** A dashed outline around the test tools, so they read apart from the real ones. */
export const TestTray: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const sg = useStyleGuide()
  const [size, setSize] = useState({ width: 0, height: 0 })
  const radius = sg.size.actionHeight / 2 + sg.space.xs
  return (
    <View
      style={[styles.tray, { padding: sg.space.xs, gap: sg.space.md }]}
      onLayout={(event) => setSize(event.nativeEvent.layout)}
    >
      {size.width > 0 ? (
        <Svg
          width={size.width}
          height={size.height}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          accessible={false}
        >
          <Rect
            x={0.75}
            y={0.75}
            width={size.width - 1.5}
            height={size.height - 1.5}
            rx={radius}
            fill="none"
            stroke={sg.visaCard.testOutline}
            strokeWidth={1.5}
            strokeDasharray="5 5"
          />
        </Svg>
      ) : null}
      {children}
    </View>
  )
}

/** A test tool: its round button with the TEST tag hung on its lower edge. */
export const TestTool: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <View style={styles.tool}>
    {children}
    <View style={styles.tagSpot} pointerEvents="none">
      <TestTag />
    </View>
  </View>
)

const toCents = (text?: string): number | undefined => {
  const match = /^(-?)\$(\d+)\.(\d{2})$/.exec(text ?? "")
  if (!match) return undefined
  const cents = Number(match[2]) * 100 + Number(match[3])
  return match[1] ? -cents : cents
}

const fromCents = (cents: number): string => {
  const sign = cents < 0 ? "-" : ""
  const absolute = Math.abs(cents)
  return `${sign}$${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(
    2,
    "0",
  )}`
}

/** How long the balance takes to count from one value to the next. */
export const COUNT_MS = 700

/**
 * The balance as shown: it counts from the number on screen to a new value in
 * 0.7 seconds, and starts at the real value, so a first draw is never
 * animated. A new value mid-count carries on from the number shown, and the
 * last frame is always the real value itself.
 */
export const useCountingAmount = (text: string | undefined, still: boolean): string => {
  const [shown, setShown] = useState(text ?? "")
  const shownNow = useRef(text ?? "")
  useEffect(() => {
    const show = (value: string) => {
      shownNow.current = value
      setShown(value)
    }
    const from = toCents(shownNow.current)
    const to = toCents(text)
    if (from === undefined || to === undefined || from === to || still) {
      show(text ?? "")
      return undefined
    }
    if (to > from) haptic("impactLight")
    const start = Date.now()
    let frame = 0
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / COUNT_MS)
      const eased = 1 - (1 - t) ** 3
      show(t < 1 ? fromCents(Math.round(from + (to - from) * eased)) : text ?? "")
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [text, still])
  return shown
}

/**
 * The balance under the card. The count lives here, so each of its frames
 * redraws these two lines of type and nothing else on the screen. The real
 * balance is always the one in the tree for screen readers; while it counts,
 * the eye sees the count drawn over it.
 */
export const CountingBalance: React.FC<{
  text?: string
  still: boolean
  /**
   * Load mode on a short screen: drawn at `scale`, its line `trim` shorter at
   * the top and at the bottom, so the type keeps its own box and never shrinks.
   */
  fit?: { scale: number; trim: number }
}> = ({ text, still, fit }) => {
  const real = text ?? ""
  const shown = useCountingAmount(text, still)
  const counting = shown !== real
  return (
    <View
      style={[
        styles.amount,
        fit
          ? {
              marginTop: -fit.trim,
              marginBottom: -fit.trim,
              transform: [{ scale: fit.scale }],
            }
          : null,
      ]}
    >
      <View style={counting ? styles.underCount : null}>
        <BigAmount text={real} testID="visa-card-balance" />
      </View>
      {counting ? (
        <View
          style={styles.count}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID="visa-card-balance-count"
        >
          <BigAmount text={shown} />
        </View>
      ) : null}
    </View>
  )
}

/** The slide a row makes when it arrives: once, on the UI thread. */
const useRowEntrance = (index: number, still: boolean) => {
  const enter = useSharedValue(still ? 1 : 0)
  useEffect(() => {
    if (still) {
      enter.value = 1
      return
    }
    enter.value = withDelay(
      120 + index * 80,
      withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }),
    )
  }, [enter, index, still])
  return useAnimatedStyle(
    () => ({
      opacity: enter.value,
      transform: [{ translateX: (1 - enter.value) * 28 }],
    }),
    [enter],
  )
}

type RowProps = {
  purchase: VisaCardRecentPurchase
  subtitle: string
  index: number
  still: boolean
  testID: string
}

/**
 * One purchase, in the home list's form: a shop in a round, a badge for what
 * happened, the name, its state, the amount. Pending breathes; declined is red
 * and struck through. Each row slides in once, on the UI thread.
 */
const PurchaseRowBase: React.FC<RowProps> = ({
  purchase,
  subtitle,
  index,
  still,
  testID,
}) => {
  const sg = useStyleGuide()
  const style = useRowEntrance(index, still)

  const declined = purchase.status === "declined"
  const pending = purchase.status === "pending"
  const incoming = purchase.credit
  const amount = `${incoming ? "+" : "−"}${purchase.amount.replace(/^-/, "")}`

  let badgeFill = sg.row.outBadge
  let badgeIcon: SgIconName = "send"
  let badgeStroke = sg.row.outArrow
  if (declined) {
    badgeFill = sg.visaCard.danger
    badgeIcon = "close"
    badgeStroke = sg.row.outArrow
  } else if (pending) {
    badgeFill = sg.row.avatarFill
    badgeIcon = "clock"
    badgeStroke = sg.color.textMuted
  } else if (incoming) {
    badgeFill = sg.row.inBadge
    badgeIcon = "receive"
    badgeStroke = sg.row.inArrow
  }

  let amountColor = sg.row.outAmount
  if (declined) amountColor = sg.visaCard.danger
  else if (pending) amountColor = sg.color.textMuted
  else if (incoming) amountColor = sg.row.inAmount

  const avatar = sg.size.rowAvatar
  const badge = sg.size.rowBadge
  return (
    <Animated.View style={style}>
      <Pressable
        accessibilityRole="text"
        accessibilityLabel={[purchase.merchant, subtitle, amount]
          .filter(Boolean)
          .join(", ")}
        testID={testID}
        style={[
          styles.row,
          {
            minHeight: sg.size.rowHeight,
            paddingVertical: sg.space.xs,
            gap: sg.space.md,
            paddingRight: sg.space.md,
            borderTopColor: sg.color.divider,
          },
        ]}
      >
        <View style={{ width: avatar + 4, height: avatar + 4 }}>
          <View
            style={[
              styles.center,
              styles.avatar,
              {
                width: avatar,
                height: avatar,
                borderRadius: avatar / 2,
                backgroundColor: sg.row.avatarFill,
                borderColor: sg.row.avatarBorder,
              },
            ]}
          >
            <SgIcon name="store" size={18} look={sg.row.glyph} />
          </View>
          <View
            style={[
              styles.center,
              styles.badge,
              {
                width: badge,
                height: badge,
                borderRadius: badge / 2,
                backgroundColor: badgeFill,
                borderColor: sg.row.badgeRing,
              },
            ]}
          >
            <SgIcon
              name={badgeIcon}
              size={badge - 8}
              look={{ color: badgeStroke, strokeWidth: sg.row.badgeArrowStroke }}
            />
          </View>
        </View>
        <View style={styles.text}>
          <Text
            numberOfLines={1}
            style={{
              color: sg.color.text,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.rowTitle.size,
              lineHeight: sg.type.rowTitle.lineHeight,
            }}
          >
            {purchase.merchant}
          </Text>
          {subtitle ? (
            <View style={[styles.subtitle, { gap: sg.space.tight }]}>
              {pending ? <PulseDot color={sg.color.textMuted} size={6} /> : null}
              <Text
                numberOfLines={1}
                style={{
                  color: declined ? sg.visaCard.danger : sg.color.textMuted,
                  fontFamily: declined ? sg.font.semibold : sg.font.regular,
                  fontSize: sg.type.caption.size,
                  lineHeight: sg.type.caption.lineHeight,
                }}
              >
                {subtitle}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={[
            {
              color: amountColor,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.label.size,
              fontVariant: ["tabular-nums"],
            },
            declined ? styles.struck : null,
          ]}
        >
          {amount}
        </Text>
      </Pressable>
    </Animated.View>
  )
}

/** A row draws again only when its own purchase or words change. */
export const PurchaseRow = React.memo(PurchaseRowBase)

type LoadRowProps = {
  load: VisaCardLoad
  index: number
  still: boolean
  testID: string
}

/**
 * One load from Cash, drawn in the purchase row's own form: the green Cash
 * coin where a shop's art sits, the row's words, and the money as a credit.
 * A load still on its way breathes like a pending purchase; one that came back
 * says so; a settled load is a plain credit. One component serves the card's
 * recent rows and the whole history.
 */
const LoadRowBase: React.FC<LoadRowProps> = ({ load, index, still, testID }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const style = useRowEntrance(index, still)

  const pending = load.status === "PENDING" || load.status === "CHECKING"
  const returned = load.status === "RETURNED"
  const failed = load.status === "FAILED"

  let subtitle = ""
  if (returned) subtitle = LL.VisaCard.loadRowReturned()
  else if (failed) subtitle = LL.VisaCard.loadFailed()
  else if (pending) subtitle = LL.VisaCard.pending()

  let badgeFill = sg.row.inBadge
  let badgeIcon: SgIconName = "receive"
  let badgeStroke = sg.row.inArrow
  if (failed) {
    badgeFill = sg.visaCard.danger
    badgeIcon = "close"
    badgeStroke = sg.row.outArrow
  } else if (pending) {
    badgeFill = sg.row.avatarFill
    badgeIcon = "clock"
    badgeStroke = sg.color.textMuted
  } else if (returned) {
    badgeFill = sg.row.outBadge
    badgeIcon = "send"
    badgeStroke = sg.row.outArrow
  }

  let amountColor = sg.row.inAmount
  if (failed) amountColor = sg.visaCard.danger
  else if (pending || returned) amountColor = sg.color.textMuted

  const amount = `+${fromCents(load.amountCents)}`
  const avatar = sg.size.rowAvatar
  const badge = sg.size.rowBadge
  return (
    <Animated.View style={style}>
      <Pressable
        accessibilityRole="text"
        accessibilityLabel={[LL.VisaCard.loadRow(), subtitle, amount]
          .filter(Boolean)
          .join(", ")}
        testID={testID}
        style={[
          styles.row,
          {
            minHeight: sg.size.rowHeight,
            paddingVertical: sg.space.xs,
            gap: sg.space.md,
            paddingRight: sg.space.md,
            borderTopColor: sg.color.divider,
          },
        ]}
      >
        <View style={{ width: avatar + 4, height: avatar + 4 }}>
          <CashCoin size={avatar} />
          <View
            style={[
              styles.center,
              styles.badge,
              {
                width: badge,
                height: badge,
                borderRadius: badge / 2,
                backgroundColor: badgeFill,
                borderColor: sg.row.badgeRing,
              },
            ]}
          >
            <SgIcon
              name={badgeIcon}
              size={badge - 8}
              look={{ color: badgeStroke, strokeWidth: sg.row.badgeArrowStroke }}
            />
          </View>
        </View>
        <View style={styles.text}>
          <Text
            numberOfLines={1}
            style={{
              color: sg.color.text,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.rowTitle.size,
              lineHeight: sg.type.rowTitle.lineHeight,
            }}
          >
            {LL.VisaCard.loadRow()}
          </Text>
          {subtitle ? (
            <View style={[styles.subtitle, { gap: sg.space.tight }]}>
              {pending ? <PulseDot color={sg.color.textMuted} size={6} /> : null}
              <Text
                numberOfLines={1}
                style={{
                  color: failed ? sg.visaCard.danger : sg.color.textMuted,
                  fontFamily: failed ? sg.font.semibold : sg.font.regular,
                  fontSize: sg.type.caption.size,
                  lineHeight: sg.type.caption.lineHeight,
                }}
              >
                {subtitle}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={[
            {
              color: amountColor,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.label.size,
              fontVariant: ["tabular-nums"],
            },
            // A load that came back never landed: struck through like a declined purchase.
            failed || returned ? styles.struck : null,
          ]}
        >
          {amount}
        </Text>
      </Pressable>
    </Animated.View>
  )
}

/** A load row draws again only when its own load changes. */
export const LoadRow = React.memo(LoadRowBase)

const styles = StyleSheet.create({
  amount: {
    alignItems: "center",
    marginTop: 4,
  },
  // Not fully clear, so iOS keeps the real balance for VoiceOver during a count.
  underCount: {
    opacity: 0.01,
  },
  count: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  selfCenter: {
    alignSelf: "center",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  tag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  tagText: {
    fontSize: 9,
    letterSpacing: 0.8,
  },
  tray: {
    flexDirection: "row",
    alignItems: "center",
  },
  tool: {
    alignItems: "center",
  },
  tagSpot: {
    position: "absolute",
    bottom: -7,
    alignItems: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
  },
  avatar: {
    borderWidth: 1,
  },
  badge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    borderWidth: 2,
  },
  text: {
    flex: 1,
  },
  subtitle: {
    flexDirection: "row",
    alignItems: "center",
  },
  struck: {
    textDecorationLine: "line-through",
  },
})
