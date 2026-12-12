import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn, FadeOut } from "react-native-reanimated"
import Svg, { Path } from "react-native-svg"

import { Key } from "@app/components/amount-input-screen/number-pad-reducer"
import { PillButton, RoundButton } from "@app/components/style-guide"
import type { VisaCardLoadAttempt, VisaCardStartedLoad } from "@app/hooks/use-visa-card"
import { useI18nContext } from "@app/i18n/i18n-react"
import type { TranslationFunctions } from "@app/i18n/i18n-types"
import { StyleGuide, useStyleGuide } from "@app/rne-theme/style-guide"
import { testProps } from "@app/utils/testProps"

import { haptic } from "./visa-card-parts"
import {
  appendAmountKey,
  centsOf,
  loadErrorHint,
  loadHint,
  loadOutcomeHint,
  VisaCardLoadErrorHint,
  VisaCardLoadHint,
  VisaCardView,
} from "./view-model"

/** Dollars and cents as the screen writes them: "$1.25". */
export const formatUsd = (cents: number): string =>
  `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`

/** Cents as the keypad would have typed them: "2", "1.50". */
export const amountTextOf = (cents: number): string =>
  cents % 100 === 0
    ? String(cents / 100)
    : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`

/**
 * The cents the keypad has not typed yet, drawn muted after the typed amount so
 * the card always reads as dollars and cents, like the Load button: "1.5" gives "0".
 */
export const amountRestOf = (typed: string): string => {
  const dot = typed.indexOf(".")
  if (dot < 0) return ".00"
  return "0".repeat(Math.max(0, 2 - (typed.length - dot - 1)))
}

/** The one hint line under the balance: always this tall, one line, never wraps. */
export const LOAD_HINT_LINE = 20

/** The tallest a key grows: the app keyboard's own cap. */
export const loadKeyMax = (sg: StyleGuide): number => sg.size.rowHeight + sg.space.lg

/**
 * The load region in numbers, from the height it was given: the hint line, the
 * keypad and the button row. The keys take what is left and shrink to fit,
 * never taller than the app keyboard's keys, so the region never overflows and
 * nothing in it scrolls.
 */
export const loadRegionLayout = (height: number, sg: StyleGuide) => {
  const gap = sg.space.xs
  const rowGap = sg.space.xs
  const action = sg.size.actionHeight
  const free = height - LOAD_HINT_LINE - action - 2 * gap
  const key = Math.max(0, Math.min(loadKeyMax(sg), Math.floor((free - 3 * rowGap) / 4)))
  return { gap, rowGap, action, hint: LOAD_HINT_LINE, key, keypad: 4 * key + 3 * rowGap }
}

/** Width over height of the physical card. */
export const CARD_RATIO = 1.586

/**
 * Keys at least this tall leave load mode exactly as it is drawn on a tall
 * phone. Shorter, and load mode fits itself to the screen.
 */
export const LOAD_KEY_FIT = 48

/** When fitting, the card never narrows below this share of its full width. */
export const LOAD_CARD_MIN = 0.62

/** When fitting, the balance is drawn at this share of its size. */
export const LOAD_BALANCE_SCALE = 0.75

/** The balance's own top margin, as the card's parts draw it. */
const BALANCE_TOP = 4

/** How load mode fits a short screen: a smaller card and balance, tighter gaps. */
export type LoadFit = {
  cardWidth: number
  gap: number
  balanceScale: number
  /** The room the balance line takes. */
  balanceHeight: number
  /** How much shorter the balance line is at its top and at its bottom. */
  balanceTrim: number
}

/**
 * Load mode on the card view's measured box. Where the screen as drawn would
 * give the keys LOAD_KEY_FIT or more, the answer is undefined and nothing
 * changes. Shorter, the footnote line goes, the gaps tighten to `sm`, the
 * balance is drawn at LOAD_BALANCE_SCALE, and the card, whole and in
 * proportion, narrows until the keys get LOAD_KEY_FIT, but never below
 * LOAD_CARD_MIN of its width; then the keys take what is left.
 */
export const loadFit = ({
  height,
  width,
  footnote,
  sg,
}: {
  height: number
  width: number
  footnote: boolean
  sg: StyleGuide
}): LoadFit | undefined => {
  if (!(height > 0) || !(width > 0)) return undefined
  // Padding above the card and, in load mode, below the button row.
  const chrome = sg.space.sm + sg.space.xs
  const line = footnote ? sg.space.sm + sg.type.caption.lineHeight : 0
  const balance = sg.type.balance.lineHeight + BALANCE_TOP
  const asDrawn = height - chrome - width / CARD_RATIO - line - balance - 2 * sg.space.xl
  if (loadRegionLayout(asDrawn, sg).key >= LOAD_KEY_FIT) return undefined
  const gap = sg.space.sm
  const balanceHeight = Math.round(sg.type.balance.lineHeight * LOAD_BALANCE_SCALE)
  const parts = loadRegionLayout(0, sg)
  const region =
    parts.hint + parts.action + 2 * parts.gap + 4 * LOAD_KEY_FIT + 3 * parts.rowGap
  // One point of slack, so rounding never costs the keys their last point.
  const room = height - chrome - balanceHeight - 2 * gap - region - 1
  const cardWidth = Math.round(
    Math.min(width, Math.max(width * LOAD_CARD_MIN, room * CARD_RATIO)),
  )
  return {
    cardWidth,
    gap,
    balanceScale: LOAD_BALANCE_SCALE,
    balanceHeight,
    balanceTrim: (sg.type.balance.lineHeight - balanceHeight) / 2,
  }
}

/** How long the amount takes to slide off the card into the balance. */
export const LOAD_LANDING_MS = 420

export type LoadTone = "muted" | "text" | "danger" | "accent"

/** What load mode draws on the card face. */
export type CardLoadFace = {
  amount: string
  /** The untyped cents, drawn muted after `amount`. */
  rest: string
  empty: boolean
  cash?: string
  breathing: boolean
  landing: boolean
}

const hintWords = (
  hint: VisaCardLoadHint | VisaCardLoadErrorHint,
  view: VisaCardView,
  LL: TranslationFunctions,
): string => {
  const limits = view.load
  switch (hint) {
    case "upTo":
      return LL.VisaCard.loadUpTo({ amount: formatUsd(limits?.maxCents ?? 0) })
    case "atLeast":
      return LL.VisaCard.loadAtLeast({ amount: formatUsd(limits?.minCents ?? 0) })
    case "leftToday":
      return LL.VisaCard.loadLeftToday({
        amount: formatUsd(Math.max(0, limits?.leftTodayCents ?? 0)),
      })
    case "notEnough":
      return LL.VisaCard.loadNotEnough()
    case "unfreeze":
      return LL.VisaCard.loadUnfreeze()
    case "busy":
      return LL.VisaCard.loadBusy()
    case "checking":
      return LL.VisaCard.loadChecking()
    case "off":
      return LL.VisaCard.loadOff()
    case "notAllowed":
      return LL.VisaCard.loadNotAllowed()
    default:
      return LL.VisaCard.loadGeneric()
  }
}

type LoadModeArgs = {
  view: VisaCardView
  busy: boolean
  still: boolean
  onLoad: (amountCents: number) => Promise<VisaCardLoadAttempt>
  /** The amount a held load key was made for; set until an outcome is seen. */
  heldCents?: number
  /** A load call is out, perhaps from before a close and reopen. */
  outstanding?: boolean
}

/**
 * Load mode's state, kept by the card view. The typed amount lives here and is
 * drawn on the card; one confirm makes one call (a second press while it is
 * out does nothing); the load it started is followed through the polled card
 * state until it settles. DONE lands the amount in the balance and closes.
 * While a load key is held the keys are locked and the amount is the held one,
 * so a resend can only send what the key was made for; once a reply comes, the
 * amount drawn is the server's.
 */
export const useLoadMode = ({
  view,
  busy,
  still,
  onLoad,
  heldCents,
  outstanding = false,
}: LoadModeArgs) => {
  const { LL } = useI18nContext()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [started, setStarted] = useState<VisaCardStartedLoad>()
  const [error, setError] = useState<VisaCardLoadErrorHint>()
  const [sending, setSending] = useState(false)
  const [landing, setLanding] = useState(false)
  const sendingRef = useRef(false)
  // Moves on every open and close, so a reply that lands after a close is dropped.
  const epochRef = useRef(0)

  const reset = useCallback(() => {
    epochRef.current += 1
    sendingRef.current = false
    setText("")
    setStarted(undefined)
    setError(undefined)
    setSending(false)
    setLanding(false)
  }, [])

  const enter = useCallback(() => {
    reset()
    setOpen(true)
  }, [reset])

  const close = useCallback(() => {
    reset()
    setOpen(false)
  }, [reset])

  const limits = view.load
  // Loading was turned off while the mode was open: it closes.
  useEffect(() => {
    if (open && !limits) close()
  }, [open, limits, close])

  const status =
    started && view.lastLoad?.id === started.id ? view.lastLoad.status : started?.status
  const outcome = status ? loadOutcomeHint(status) : undefined
  const pending = outcome === "busy"
  const held = heldCents !== undefined
  const working = sending || outstanding
  // The server's amount once it has answered, then the held one, then the typed one.
  let amountText = text
  if (started) amountText = amountTextOf(started.amountCents)
  else if (heldCents !== undefined) amountText = amountTextOf(heldCents)

  useEffect(() => {
    if (outcome === "done" && !landing) setLanding(true)
  }, [outcome, landing])
  // Once started, the landing closes the mode on its own timer, whatever the
  // load's state does next: a refetch mid-landing cannot leave it stuck.
  useEffect(() => {
    if (!landing) return undefined
    // The balance counts up with its own light tap; standing still, it cannot.
    if (still) haptic("impactLight")
    const timer = setTimeout(close, still ? 0 : LOAD_LANDING_MS)
    return () => clearTimeout(timer)
    // The landing runs once per load: only its start arms the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing])

  const cents = centsOf(amountText)
  // A held amount was checked when it first went out, and the server answers its
  // key with the load it already made, so only an open load or a freeze stop it.
  const heldLimits = limits && {
    ...limits,
    minCents: 0,
    maxCents: Infinity,
    leftTodayCents: Infinity,
    cashCents: undefined,
  }
  const check = limits
    ? loadHint({
        cents,
        limits: held && heldLimits ? heldLimits : limits,
        frozen: view.frozen,
        lastLoad: view.lastLoad,
      })
    : { hint: "upTo" as const, canConfirm: false }
  // A load still being checked is open: the next one waits for its outcome.
  const canConfirm =
    check.canConfirm &&
    !busy &&
    !working &&
    !pending &&
    outcome !== "checking" &&
    !landing

  let hint: { text: string; tone: LoadTone }
  if (landing) {
    hint = { text: LL.VisaCard.loadDone(), tone: "accent" }
  } else if (outcome === "returned" && started) {
    hint = {
      text: LL.VisaCard.loadReturned({ amount: formatUsd(started.amountCents) }),
      tone: "danger",
    }
  } else if (outcome === "failed") {
    hint = { text: LL.VisaCard.loadFailed(), tone: "text" }
  } else if (outcome === "checking") {
    hint = { text: LL.VisaCard.loadChecking(), tone: "muted" }
  } else if (pending || working || check.hint === "busy") {
    hint = { text: LL.VisaCard.loadBusy(), tone: "muted" }
  } else if (check.hint === "checking") {
    hint = { text: LL.VisaCard.loadChecking(), tone: "muted" }
  } else if (error) {
    hint = {
      text: hintWords(error, view, LL),
      tone: error === "generic" ? "danger" : "text",
    }
  } else if (held && check.canConfirm) {
    // A held load whose reply never came: the way on is to send it again.
    hint = { text: LL.VisaCard.loadGeneric(), tone: "danger" }
  } else {
    hint = {
      text: hintWords(check.hint, view, LL),
      tone: cents > 0 && !check.canConfirm ? "text" : "muted",
    }
  }

  const press = (key: Key) => {
    // A held key keeps its amount: no key changes it until an outcome.
    if (working || pending || landing || held) return
    setText((value) => appendAmountKey(value, key))
    setError(undefined)
    // A settled outcome gives way to the next attempt as soon as a key is typed.
    setStarted(undefined)
  }

  const confirm = (): Promise<void> => {
    if (sendingRef.current || !canConfirm) return Promise.resolve()
    sendingRef.current = true
    const epoch = epochRef.current
    setSending(true)
    setError(undefined)
    setStarted(undefined)
    const current = () => epochRef.current === epoch
    const sent = cents
    return onLoad(sent)
      .then((attempt) => {
        if (!current()) return
        if (attempt.kind === "started") {
          setStarted(attempt.load)
          setText(amountTextOf(attempt.load.amountCents))
        } else if (attempt.kind === "refused") {
          setText(amountTextOf(sent))
          setError(loadErrorHint(attempt.code))
        } else if (attempt.kind === "held") {
          setText(amountTextOf(attempt.amountCents))
          setError("generic")
        } else if (attempt.kind === "network") setError("generic")
      })
      .finally(() => {
        if (!current()) return
        sendingRef.current = false
        setSending(false)
      })
  }

  const cashCents = limits?.cashCents
  const breathing = working || pending
  // An amount the server answered or a key holds is final: drawn in full, in one
  // ink. Only one still being typed shows its missing cents muted.
  const final = Boolean(started) || held
  const typedAmount = amountText === "" ? "$0" : `$${amountText}`
  const shownAmount = final ? `$${amountText}${amountRestOf(amountText)}` : typedAmount
  // One object per change, so the memoised card draws again only when its face does.
  const face = useMemo<CardLoadFace | undefined>(
    () =>
      open
        ? {
            amount: shownAmount,
            rest: final ? "" : amountRestOf(amountText),
            empty: amountText === "",
            cash:
              cashCents === undefined
                ? undefined
                : LL.VisaCard.cashBalance({ amount: formatUsd(cashCents) }),
            breathing,
            landing,
          }
        : undefined,
    [open, final, shownAmount, amountText, cashCents, breathing, landing, LL],
  )

  return {
    open,
    enter,
    close,
    face,
    hint,
    press,
    confirm,
    canConfirm,
    working: working || pending,
    label:
      cents > 0
        ? LL.VisaCard.loadAmount({ amount: formatUsd(cents) })
        : LL.VisaCard.load(),
  }
}

export type LoadMode = ReturnType<typeof useLoadMode>

const KEYS: ReadonlyArray<ReadonlyArray<Key>> = [
  [Key[1], Key[2], Key[3]],
  [Key[4], Key[5], Key[6]],
  [Key[7], Key[8], Key[9]],
  [Key.Decimal, Key[0], Key.Backspace],
]

/** The delete key, drawn in the guide's line style: a tag with a cross. */
const BackspaceGlyph: React.FC<{ size: number; color: string; strokeWidth: number }> = ({
  size,
  color,
  strokeWidth,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7 6-7Z"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
    />
    <Path
      d="m12 9.5 5 5m0-5-5 5"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
    />
  </Svg>
)

/**
 * The amount keys, in the app keyboard's order and names, built from the
 * guide's tokens so they can shrink to the height the region has left.
 */
const LoadKeypad: React.FC<{ keyHeight?: number; onPress: (key: Key) => void }> = ({
  keyHeight,
  onPress,
}) => {
  const sg = useStyleGuide()
  const max = loadKeyMax(sg)
  const height = keyHeight ?? max
  const glyph = Math.max(18, Math.min(26, Math.round(height * 0.42)))
  return (
    <View
      style={[
        styles.keypad,
        { gap: sg.space.xs },
        keyHeight === undefined ? styles.grow : null,
        { maxHeight: 4 * max + 3 * sg.space.xs },
      ]}
      testID="visa-card-load-keypad"
    >
      {KEYS.map((row) => (
        <View
          key={row.join("")}
          style={[
            styles.keyRow,
            keyHeight === undefined ? styles.grow : { height: keyHeight },
          ]}
          testID="visa-card-load-key-row"
        >
          {row.map((key) => (
            <Pressable
              key={key}
              onPress={() => {
                haptic("selection")
                onPress(key)
              }}
              {...testProps(`Key ${key}`)}
              style={({ pressed }) => [
                styles.key,
                { borderRadius: sg.space.md * 2 },
                pressed ? { backgroundColor: sg.row.avatarFill } : null,
              ]}
            >
              {key === Key.Backspace ? (
                <BackspaceGlyph
                  size={glyph}
                  color={sg.secondaryButton.icon.color}
                  strokeWidth={1.9}
                />
              ) : (
                <Text
                  maxFontSizeMultiplier={1.3}
                  style={[
                    styles.keyText,
                    {
                      color: sg.color.text,
                      fontFamily: sg.font.semibold,
                      fontSize: glyph,
                    },
                  ]}
                >
                  {key}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  )
}

/**
 * The region under the balance while loading: one hint line, the keys and the
 * button row, sized from the height it is given so nothing scrolls and nothing
 * above it moves. It fades in and out over 150 ms, at once under Reduce Motion.
 */
export const LoadRegion: React.FC<{ mode: LoadMode; still: boolean }> = ({
  mode,
  still,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const [height, setHeight] = useState<number>()
  const layout = height === undefined ? undefined : loadRegionLayout(height, sg)
  const toneColor: Record<LoadTone, string> = {
    muted: sg.color.textMuted,
    text: sg.color.text,
    danger: sg.visaCard.danger,
    accent: sg.color.accentText,
  }
  return (
    <Animated.View
      entering={still ? undefined : FadeIn.duration(150)}
      exiting={still ? undefined : FadeOut.duration(150)}
      style={[styles.region, { gap: sg.space.xs }]}
      onLayout={(event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height)}
      testID="visa-card-load-region"
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        accessibilityLiveRegion="polite"
        testID="visa-card-load-hint"
        style={[
          styles.hint,
          {
            height: LOAD_HINT_LINE,
            lineHeight: LOAD_HINT_LINE,
            color: toneColor[mode.hint.tone],
            fontFamily: mode.hint.tone === "muted" ? sg.font.medium : sg.font.semibold,
            fontSize: sg.type.label.size,
          },
        ]}
      >
        {mode.hint.text}
      </Text>
      <View style={styles.keypadSlot}>
        <LoadKeypad keyHeight={layout?.key} onPress={mode.press} />
      </View>
      <View style={[styles.actions, { gap: sg.space.lg }]}>
        <RoundButton
          size="action"
          icon="close"
          accessibilityLabel={LL.VisaCard.loadClose()}
          onPress={mode.close}
          testID="visa-card-load-close"
        />
        <PillButton
          variant="primary"
          label={mode.label}
          icon="topUpCashOut"
          onPress={() => {
            mode.confirm().catch(() => undefined)
          }}
          disabled={!mode.canConfirm}
          loading={mode.working}
          glint
          style={styles.pill}
          testID="visa-card-load-confirm"
        />
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  region: {
    flex: 1,
    justifyContent: "space-between",
  },
  hint: {
    textAlign: "center",
  },
  keypadSlot: {
    flex: 1,
    justifyContent: "center",
  },
  keypad: {
    alignSelf: "stretch",
  },
  grow: {
    flex: 1,
  },
  keyRow: {
    flexDirection: "row",
  },
  key: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keyText: {
    fontVariant: ["tabular-nums"],
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
  },
  pill: {
    flex: 1,
  },
})
