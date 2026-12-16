import React, { useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextStyle, View } from "react-native"

import { CardHold, CardHoldAction, CardStage, PinDots } from "@app/components/card"
import { PinPad } from "@app/components/card/PinPad"
import { SuccessIconAnimation } from "@app/components/success-animation"
import { CashCoin, PillButton, RoundButton, Surface } from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { StyleGuide, useStyleGuide } from "@app/rne-theme/style-guide"

/** Where the keys type; none: nowhere, the keys are dimmed. */
export type EntryFocus = "amount" | "pin" | "none"

/** Equal-width digits, so amounts and chip labels do not jump (rule 8). */
const TABULAR_NUMS: TextStyle["fontVariant"] = ["tabular-nums"]

type EntryChip = {
  label: string
  onPress: () => void
  testID: string
  selected?: boolean
}

/**
 * The amount and PIN panel: the card, its unit switch and amount chips, the
 * PIN row when this card asks for one, the wallet line, the keys, and the
 * close and Top up actions. It holds nothing; every press calls back.
 */
export const TopUpEntry: React.FC<{
  design?: string | null
  amountText: string
  focus: EntryFocus
  onFocus: (focus: EntryFocus) => void
  chips: EntryChip[]
  /** The unit switch the screen builds, for a card that may choose; none, none. */
  unitSwitch?: React.ReactNode
  /** Undefined: this card asks no PIN, and no PIN row is drawn. */
  pinCount?: number
  onDigit: (digit: string) => void
  onBackspace: () => void
  onClear: () => void
  /** The amount key takes a decimal point while the keys type the amount. */
  onDecimal?: () => void
  /** Undefined: no Custom chip, and the card's amount stays pressable. */
  custom?: { selected: boolean; onPress: () => void }
  /** Given on a card that asks a PIN: the amount is set before Top up. */
  onSetAmount?: () => void
  canSetAmount?: boolean
  walletLine: string
  message?: React.ReactNode
  canGo: boolean
  busy: boolean
  onGo: () => void
  onClose: () => void
}> = ({
  design,
  amountText,
  focus,
  onFocus,
  chips,
  unitSwitch,
  pinCount,
  onDigit,
  onBackspace,
  onClear,
  onDecimal,
  custom,
  onSetAmount,
  canSetAmount,
  walletLine,
  message,
  canGo,
  busy,
  onGo,
  onClose,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const [panelHeight, setPanelHeight] = useState(0)
  const [controlsHeight, setControlsHeight] = useState(0)
  const [stageHeight, setStageHeight] = useState(0)
  const fit = topUpEntryFit({ panelHeight, controlsHeight, sg })
  const chipItems: EntryChip[] = custom
    ? [
        ...chips,
        {
          label: LL.FlashcardV2.topUpCustom(),
          onPress: custom.onPress,
          testID: "topup-chip-custom",
          selected: custom.selected,
        },
      ]
    : chips
  return (
    <View
      style={styles.fill}
      onLayout={(event) => setPanelHeight(event.nativeEvent.layout.height)}
      testID="topup-entry-frame"
    >
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.scrollPanel,
          { paddingHorizontal: sg.space.page, gap: fit.gap },
        ]}
        scrollEnabled={fit.scroll === true}
        alwaysBounceVertical={false}
        testID="topup-entry-scroll"
      >
        <View
          style={[styles.stage, { minHeight: 2 * sg.size.actionHeight }]}
          onLayout={(event) => setStageHeight(event.nativeEvent.layout.height)}
        >
          <CardStage
            design={design}
            scale={0.75}
            amount={amountText}
            state={focus === "amount" ? "focus" : "idle"}
            onPressAmount={custom === undefined ? () => onFocus("amount") : undefined}
            maxHeight={stageHeight > 0 ? stageHeight : undefined}
            accessibilityLabel={LL.FlashcardV2.topUpTitle()}
            testID="topup-stage"
          />
        </View>
        <View
          testID="topup-entry-controls"
          style={{ gap: sg.space.lg }}
          onLayout={(event) => setControlsHeight(event.nativeEvent.layout.height)}
        >
          {unitSwitch}
          <View style={[styles.chips, { gap: sg.space.sm }]}>
            {chipItems.map((chip) => (
              <Pressable
                key={chip.testID}
                onPress={chip.onPress}
                accessibilityRole="button"
                accessibilityLabel={chip.label}
                accessibilityState={{ selected: Boolean(chip.selected) }}
                testID={chip.testID}
                style={styles.chip}
              >
                <Surface
                  look={sg.secondaryButton.surface}
                  style={[
                    { minHeight: sg.size.cardPillHeight },
                    chip.selected
                      ? {
                          borderColor: sg.color.text,
                          borderWidth: sg.space.xs / 2,
                        }
                      : undefined,
                  ]}
                  contentStyle={[
                    styles.chipContent,
                    { gap: sg.space.sm, paddingHorizontal: sg.space.sm },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={{
                      color: sg.secondaryButton.text,
                      fontFamily: sg.font.semibold,
                      fontSize: sg.type.label.size,
                      fontVariant: TABULAR_NUMS,
                    }}
                  >
                    {chip.label}
                  </Text>
                </Surface>
              </Pressable>
            ))}
          </View>
          {pinCount !== undefined && (
            <PinDots
              count={pinCount}
              focused={focus === "pin"}
              muted={focus === "amount"}
              onPress={() => onFocus("pin")}
              testID="topup-pin-entry"
            />
          )}
          <View style={[styles.walletRow, { gap: sg.space.sm }]}>
            <CashCoin size={sg.size.icon.more} />
            <Text
              testID="topup-balance"
              style={{
                color: sg.color.textMuted,
                fontFamily: sg.font.medium,
                fontSize: sg.type.caption.size,
              }}
            >
              {walletLine}
            </Text>
          </View>
          {message}
        </View>
        <PinPad
          onDigit={onDigit}
          onBackspace={onBackspace}
          onClear={onClear}
          onDecimal={focus === "amount" ? onDecimal : undefined}
          disabled={focus === "none"}
          keyHeight={fit.keyHeight}
        />
        <View style={[styles.footer, { gap: sg.space.lg }]}>
          <RoundButton
            size="action"
            icon="close"
            accessibilityLabel={LL.common.close()}
            onPress={onClose}
            testID="topup-close-x"
          />
          {focus === "amount" && pinCount !== undefined && onSetAmount !== undefined ? (
            <PillButton
              variant="primary"
              glint
              icon="check"
              label={LL.FlashcardV2.topUpSetAmount()}
              disabled={!canSetAmount}
              onPress={onSetAmount}
              testID="topup-set-amount"
            />
          ) : (
            <PillButton
              variant="primary"
              glint
              icon="contactlessCard"
              label={LL.FlashcardV2.topUpGo()}
              disabled={!canGo || busy}
              loading={busy}
              onPress={onGo}
              testID="topup-go"
            />
          )}
        </View>
      </ScrollView>
    </View>
  )
}

/**
 * The confirm panel: what the top-up loads, the fee and where it is paid from,
 * then Pay. It holds nothing; the screen owns the payment.
 */
export const TopUpConfirmPanel: React.FC<{
  design?: string | null
  amountText: string
  feeText?: string
  fromText: string
  notes?: React.ReactNode
  message?: React.ReactNode
  /** The pay button's label; "Pay {amount}" when none is given. */
  payLabel?: string
  busy: boolean
  onPay: () => void
  onClose: () => void
}> = ({
  design,
  amountText,
  feeText,
  fromText,
  notes,
  message,
  payLabel,
  busy,
  onPay,
  onClose,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const label = {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
  }
  const value = {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.label.size,
    fontVariant: TABULAR_NUMS,
  }
  return (
    <View style={[styles.panel, { paddingHorizontal: sg.space.page, gap: sg.space.lg }]}>
      <ScrollView
        style={styles.fill}
        alwaysBounceVertical={false}
        testID="topup-confirm-scroll"
      >
        <View testID="topup-confirm-top" style={{ gap: sg.space.xl }}>
          <CardStage
            design={design}
            scale={0.75}
            amount={amountText}
            accessibilityLabel={LL.FlashcardV2.topUpTitle()}
            testID="topup-confirm"
          />
          <Surface
            look={sg.cardPill.surface}
            contentStyle={{ padding: sg.space.lg, gap: sg.space.sm }}
          >
            {feeText !== undefined && (
              <View style={styles.row}>
                <Text style={label}>{LL.FlashcardV2.topUpFeeRow()}</Text>
                <Text testID="topup-confirm-fee" style={value}>
                  {feeText}
                </Text>
              </View>
            )}
            <View style={styles.row}>
              <Text style={label}>{LL.FlashcardV2.topUpFromRow()}</Text>
              <View style={[styles.from, { gap: sg.space.sm }]}>
                <CashCoin size={sg.size.icon.more} />
                <Text style={value}>{fromText}</Text>
              </View>
            </View>
          </Surface>
          {notes}
          {message}
        </View>
      </ScrollView>
      <View style={[styles.footer, { gap: sg.space.lg }]}>
        <RoundButton
          size="action"
          icon="close"
          accessibilityLabel={LL.common.close()}
          onPress={onClose}
          testID="topup-cancel"
        />
        <PillButton
          variant="primary"
          glint
          icon="send"
          label={payLabel ?? LL.FlashcardV2.topUpPayAmount({ amount: amountText })}
          disabled={busy}
          loading={busy}
          onPress={onPay}
          testID="topup-pay"
        />
      </View>
    </View>
  )
}

/**
 * The progress panel: the card while the payment is made, the hold while the
 * card is read, and the result with its Done. It holds nothing.
 */
export const TopUpProgress: React.FC<{
  design?: string | null
  amountText: string
  stage: "working" | "hold" | "done"
  line: string
  busy: boolean
  action?: CardHoldAction
  onDone: () => void
}> = ({ design, amountText, stage, line, busy, action, onDone }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const cardState: "idle" | "working" | "done" =
    stage === "working"
      ? "working"
      : stage === "hold"
      ? busy
        ? "working"
        : "idle"
      : "done"
  const card = (
    <CardStage
      design={design}
      scale={0.75}
      amount={amountText}
      state={cardState}
      accessibilityLabel={LL.FlashcardV2.topUpTitle()}
      testID="topup-progress"
    />
  )
  const lineStyle = {
    color: sg.color.text,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    textAlign: "center" as const,
  }
  return (
    <View style={[styles.panel, { paddingHorizontal: sg.space.page, gap: sg.space.lg }]}>
      <ScrollView
        style={styles.fill}
        alwaysBounceVertical={false}
        testID="topup-progress-scroll"
      >
        <View testID="topup-progress-top" style={{ gap: sg.space.xl }}>
          {stage === "done" ? <SuccessIconAnimation>{card}</SuccessIconAnimation> : card}
          {stage === "working" && (
            <Text
              testID="topup-working"
              accessibilityLiveRegion="polite"
              style={lineStyle}
            >
              {line}
            </Text>
          )}
          {stage === "hold" && (
            <CardHold line={line} busy={busy} action={action} testID="topup-hold" />
          )}
          {stage === "done" && (
            <Text testID="topup-done" style={lineStyle}>
              {line}
            </Text>
          )}
        </View>
      </ScrollView>
      {stage === "done" && (
        <PillButton
          variant="primary"
          icon="check"
          label={LL.FlashcardV2.topUpDone()}
          onPress={onDone}
          testID="topup-close"
        />
      )}
    </View>
  )
}

/**
 * The room the entry has: the gap between its four rows and the height of a
 * key. The card stage takes what the controls, footer and keys leave, never
 * less than two action heights. When even 48-point keys and the small gap do
 * not fit (a short phone, large text, tall notes), `scroll` says so and the
 * entry scrolls, so Top up is never cut off (review 5, S3).
 */
export const topUpEntryFit = ({
  panelHeight,
  controlsHeight,
  sg,
}: {
  panelHeight: number
  controlsHeight: number
  sg: StyleGuide
}): { gap: number; keyHeight?: number; scroll?: boolean } => {
  if (panelHeight === 0) return { gap: sg.space.xl, keyHeight: undefined }
  for (const gap of [sg.space.xl, sg.space.lg]) {
    const room =
      panelHeight -
      controlsHeight -
      sg.size.actionHeight -
      3 * gap -
      2 * sg.size.actionHeight
    const key = Math.floor(room / 4)
    if (key >= sg.size.headerButton) {
      return { gap, keyHeight: Math.min(key, sg.size.rowHeight + sg.space.lg) }
    }
  }
  return { gap: sg.space.lg, keyHeight: sg.size.headerButton, scroll: true }
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  panel: {
    flex: 1,
    justifyContent: "space-between",
  },
  scrollPanel: {
    flexGrow: 1,
    justifyContent: "space-between",
  },
  stage: {
    flex: 1,
    minHeight: 0,
    justifyContent: "center",
  },
  chips: {
    flexDirection: "row",
  },
  chip: {
    flex: 1,
  },
  chipContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  walletRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  from: {
    flexDirection: "row",
    alignItems: "center",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
  },
})
