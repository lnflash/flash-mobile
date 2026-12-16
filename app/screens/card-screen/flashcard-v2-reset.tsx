import React, { useEffect, useState } from "react"
import { AccessibilityInfo, Platform, View } from "react-native"
import { NfcError } from "react-native-nfc-manager"
import { makeStyles, Text } from "@rneui/themed"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { PrimaryBtn } from "@app/components/buttons"
import { PinPad } from "@app/components/card/PinPad"
import { Screen } from "@app/components/screen"
import { useFlashcard } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { useAppDispatch } from "@app/store/redux"
import { cardSetupCleared } from "@app/store/redux/slices/flashcardV2Slice"
import {
  CardError,
  CardNeedsUpdateError,
  PIN_MAX_LENGTH,
  WrongCardError,
  isValidCardPin,
  triesLeft,
} from "@app/utils/cashu-card"
import {
  PinOnlyResetRefused,
  PinOnlyResetUnknown,
  isPinOnlyCard,
  resetPinOnlyCard,
  settleLostReset,
} from "@app/utils/cashu-card-pin-only"
import { topUpStore } from "@app/utils/cashu-card-topup/connected"
import { unfinishedHolder3xTopUps } from "@app/utils/cashu-card-topup/engine"
import { SW_KEEP_HOLDING } from "@app/utils/cashu-card-topup/holder3x"
import { toastShow } from "@app/utils/toast"

type LLType = ReturnType<typeof useI18nContext>["LL"]

/** Anything unspent or owed: the card refuses its reset (spec/APDU.md RESET_CARD). */
const SW_CARD_IN_USE = 0x6a8d

type ResetFailure = {
  message: string
  /** Nothing more to try here: Close returns to the card screen. */
  final?: boolean
  /** The PIN typed is wrong: typed again. */
  retype?: boolean
  /**
   * RESET_CARD went out and its answer was lost: whether the card was reset
   * is not known. The next hold reads the card first (`settleLostReset`).
   */
  unknown?: boolean
}

/** What a reset tap that failed tells the holder. A card with no owner never blocks its PIN. */
export const resetFailure = (err: unknown, LL: LLType): ResetFailure => {
  if (err instanceof PinOnlyResetUnknown)
    return { message: LL.FlashcardV2.pinOnlyResetUnknown(), unknown: true }
  if (err instanceof PinOnlyResetRefused) {
    return err.reason === "funded"
      ? { message: LL.FlashcardV2.pinOnlyResetFunded(), final: true }
      : { message: LL.FlashcardV2.cardRefused(), final: true }
  }
  if (err instanceof WrongCardError) return { message: LL.FlashcardV2.wrongCard() }
  if (err instanceof CardNeedsUpdateError)
    return { message: LL.FlashcardV2.needsUpdateBody(), final: true }
  if (err instanceof CardError) {
    if (err.sw === SW_CARD_IN_USE)
      return { message: LL.FlashcardV2.pinOnlyResetFunded(), final: true }
    // The PIN's wait outlasted the tap: the same PIN, held again, goes on.
    if (err.sw === SW_KEEP_HOLDING)
      return { message: LL.FlashcardV2.holder3xKeepHolding() }
    if (triesLeft(err.sw) !== undefined)
      return { message: LL.FlashcardV2.pinOnlyWrongPin(), retype: true }
  }
  return { message: LL.FlashcardV2.pinOnlyResetFailed() }
}

/**
 * Reset an empty eCash Card that has a PIN and no owner, by its PIN
 * (`resetPinOnlyCard`; spec/APDU.md RESET_CARD, "the reset by the PIN"). The
 * card comes back as new, and can be set up again. A card holding money, or
 * with a top-up of it not finished, is refused before any tap: the reset
 * would strand that money. Change the card owes is not in the read here, so
 * a card owing change is refused by `resetPinOnlyCard` in the tap, before
 * VERIFY_PIN: no try is spent. The PIN lives in this screen's state only.
 */
export const FlashcardV2ResetScreen = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const styles = useStyles()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const dispatch = useAppDispatch()
  const { cashuCard, runCardOperation, forgetCashuCard } = useFlashcard()
  // The card the screen opened on: a read on the way must not move the reset.
  const [card] = useState(cashuCard)
  const [entry, setEntry] = useState("")
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [finished, setFinished] = useState(false)
  // The last reset's answer was lost: the next hold reads the card first.
  const [unsure, setUnsure] = useState(false)

  useEffect(() => {
    if (error && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(error)
  }, [error])

  // Said at once, before a PIN is typed: a card holding money is not reset.
  useEffect(() => {
    if (!card || !isPinOnlyCard(card)) {
      setError(LL.FlashcardV2.cardRefused())
      setFinished(true)
    } else if (card.balance > 0 || card.unspent > 0) {
      setError(LL.FlashcardV2.pinOnlyResetFunded())
      setFinished(true)
    }
    // Once, for the card the screen opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reset = async () => {
    if (!card || busy) return
    setBusy(true)
    setError(undefined)
    try {
      // A reset gives the card a new secret, so pieces made for it and not
      // on it yet could never be loaded: those are finished first.
      const owed = await unfinishedHolder3xTopUps({ store: topUpStore }, card.pubkey)
      if (owed.length > 0) {
        setError(LL.FlashcardV2.finishTopUpFirst())
        setFinished(true)
        return
      }
      const pin = entry
      const { keyKept } = await runCardOperation(
        (transceive, report, tap) =>
          (unsure ? settleLostReset : resetPinOnlyCard)(transceive, {
            tap,
            pin,
            onWait: () => report(LL.FlashcardV2.holder3xKeepHolding()),
          }),
        card.pubkey,
        {
          holder3x: true,
          initialMessage: LL.FlashcardV2.pinOnlyResetHold(),
          // A reset that kept the card's key leaves the same card, cleared: when
          // the read after it is lost, the screen shows the card as the reset
          // left it, not the read from before.
          assume: ({ keyKept }) =>
            keyKept ? { pinState: "unset", hasOwner: false, recordSet: false } : {},
        },
      )
      setEntry("")
      setUnsure(false)
      dispatch(cardSetupCleared({ pubkey: card.pubkey }))
      // A card that came back under a new key is a new card to this phone.
      if (!keyKept) forgetCashuCard()
      const message = LL.FlashcardV2.pinOnlyResetDone()
      toastShow({ position: "top", type: "success", message })
      AccessibilityInfo.announceForAccessibility(message)
      navigation.goBack()
    } catch (err) {
      if (err instanceof NfcError.UserCancel) return
      // The lost reset went through: the card came back under a new key and
      // reads cleared. A different card with a PIN or an owner is not it.
      if (unsure && err instanceof WrongCardError && err.blank === true) {
        dispatch(cardSetupCleared({ pubkey: card.pubkey }))
        forgetCashuCard()
        setUnsure(false)
        setEntry("")
        setError(LL.FlashcardV2.pinOnlyResetNewNumber())
        setFinished(true)
        return
      }
      const failure = resetFailure(err, LL)
      setError(failure.message)
      if (failure.retype) setEntry("")
      if (failure.final) setFinished(true)
      // Once unsure, it stays so until a hold settles it: a later failure
      // (the PIN typed again, say) does not make the reset known.
      if (failure.unknown) setUnsure(true)
    } finally {
      setBusy(false)
    }
  }

  const onDigit = (d: string) => {
    setError(undefined)
    setEntry((e) => (e.length < PIN_MAX_LENGTH ? e + d : e))
  }

  return (
    <Screen backgroundColor={guide.color.page}>
      <View style={styles.header}>
        <Text
          type="h02"
          style={styles.title}
          testID="reset-title"
          accessibilityRole="header"
        >
          {LL.FlashcardV2.pinOnlyReset()}
        </Text>
        {!finished && (
          <>
            <Text type="caption" style={styles.hint} testID="reset-body">
              {LL.FlashcardV2.pinOnlyResetBody()}
            </Text>
            {/* Only this phone's own top-ups are checked before the tap: one
                paid on another phone is locked to the key a reset replaces. */}
            <Text type="caption" style={styles.hint} testID="reset-other-phone-warning">
              {LL.FlashcardV2.pinOnlyResetOtherPhone()}
            </Text>
            <Text
              type="h01"
              style={styles.dots}
              testID="pin-entry"
              accessibilityLabel={LL.FlashcardV2.pinEntered({ count: entry.length })}
            >
              {"●".repeat(entry.length)}
              <Text type="h01" style={styles.empty}>
                {"○".repeat(Math.max(0, 4 - entry.length))}
              </Text>
            </Text>
          </>
        )}
        <View
          style={styles.status}
          testID="reset-status"
          accessibilityLiveRegion="polite"
        >
          {error && (
            <Text type="p2" style={styles.error} testID="reset-error">
              {error}
            </Text>
          )}
        </View>
      </View>
      {!finished && (
        <PinPad
          onDigit={onDigit}
          onBackspace={() => setEntry((e) => e.slice(0, -1))}
          onClear={() => setEntry("")}
        />
      )}
      <View style={styles.footer}>
        {finished ? (
          <PrimaryBtn
            label={LL.common.close()}
            onPress={() => navigation.goBack()}
            testID="reset-close"
          />
        ) : (
          <PrimaryBtn
            label={LL.FlashcardV2.pinOnlyReset()}
            disabled={!isValidCardPin(entry) || busy}
            loading={busy}
            onPress={reset}
            testID="reset-submit"
          />
        )}
      </View>
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const guide = styleGuideFor(mode)
  return {
    header: {
      alignItems: "center",
      paddingTop: guide.space.page,
      paddingHorizontal: guide.space.page,
      gap: guide.space.sm,
    },
    title: {
      color: guide.color.text,
      fontFamily: guide.font.semibold,
      textAlign: "center",
    },
    hint: {
      color: guide.color.textMuted,
      fontFamily: guide.font.regular,
      fontSize: guide.type.caption.size,
      lineHeight: guide.type.caption.lineHeight,
      textAlign: "center",
    },
    dots: {
      color: guide.color.text,
      letterSpacing: guide.space.tight,
      marginVertical: guide.space.lg,
    },
    empty: {
      color: guide.color.textMuted,
    },
    status: {
      alignItems: "center",
      gap: guide.space.sm,
    },
    error: {
      color: guide.nameCard.danger,
      fontFamily: guide.font.medium,
      textAlign: "center",
    },
    footer: {
      padding: guide.space.page,
    },
  }
})
