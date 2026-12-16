import React, { useCallback, useEffect, useState } from "react"
import {
  AccessibilityInfo,
  Platform,
  TextStyle,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { Screen } from "@app/components/screen"
import { IconBtn } from "@app/components/buttons"
import { PillButton, Surface } from "@app/components/style-guide"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { FlashcardV2Art, flashcardV2ArtWidth } from "@app/components/flashcard-v2-art"
import HideableArea from "@app/components/hideable-area/hideable-area"
import {
  CardOwnership,
  CashuCardPreview,
  CashuCardState,
  OwnerUnsettled,
  cardOwnership,
} from "@app/contexts/Flashcard"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useFlashcard, useTapFlashcard, useUnfinishedTopUps } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useAppSelector } from "@app/store/redux"
import { CardInfo } from "@app/utils/cashu-card"
import {
  balanceLines,
  formatUnitAmount,
  isolatedMintName,
  unconfirmedWhat,
} from "@app/utils/cashu-card-format"
import {
  CardSetup,
  currentSetup,
  isAwaitingHolder,
  setupLimitsDiffer,
  setupUnverified,
} from "@app/utils/cashu-card-owner-store"
import {
  TopUpRecord,
  isCurrentFormat,
  isKeyChanged,
  quoteIsDead,
} from "@app/utils/cashu-card-topup"
import { isPinOnlyCard } from "@app/utils/cashu-card-pin-only"
import { mintOfCardOrUndefined } from "@app/utils/cashu-card-topup/connected"
import { soleUnit } from "@app/utils/cashu-mint"

import { FlashcardV2Tidy } from "./flashcard-v2-tidy"

import Sync from "@app/assets/icons/sync.svg"

/**
 * Flashcard v2 — the Cashu NFC card (ENG-616).
 *
 * Everything shown here came off the card in the last tap and touches nothing
 * on it: balance, slot counts, PIN state, owner, the card's public key. The
 * actions hang off it (card protocol 2.0, ENG-675): a card with no owner is
 * set up first (this phone becomes its owner); a card this phone owns is
 * topped up with the owner's grant, and its PIN and limits are this phone's
 * to set; a card another phone owns is topped up with its PIN.
 *
 * The balance is the card's own count of its unspent proofs, per unit. The
 * card stores no unit, so each figure carries the unit the mint names for its
 * keysets, or says the unit is unknown; it is never converted through the
 * price feed like the BoltCard balance is. It is also advisory: the card
 * cannot tell a proof the mint has already seen from one it hasn't.
 */
export const FlashcardV2Screen = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const isAuthed = useIsAuthed()
  const styles = useStyles()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const { width: windowWidth } = useWindowDimensions()
  const { cashuCard, cashuCardPreview, forgetCashuCard } = useFlashcard()
  // Paid top-ups not on the card yet, and ones whose payment may still land.
  // A quote with no payment out (never sent, or refused) is not shown.
  const { records: savedTopUps, dismiss: dismissTopUp } = useUnfinishedTopUps(
    cashuCard?.pubkey,
  )
  const unfinishedTopUps = savedTopUps.filter(
    (record) => record.state !== "quoted" || record.payment.dispatched,
  )
  // Why a Dismiss was refused: its payment reached the mint, or still may.
  const [topUpNotice, setTopUpNotice] = useState<string>()
  useEffect(() => {
    if (topUpNotice && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(topUpNotice)
    }
  }, [topUpNotice])
  const tapFlashcard = useTapFlashcard()
  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()
  // The wallet's record of this card's setup (ENG-826): what the card read
  // back when this phone set it up, for a read that did not bring the record.
  const setUpRecord = useAppSelector((state) =>
    cashuCard ? currentSetup(state.flashcardV2.setups?.[cashuCard.pubkey]) : undefined,
  )

  // Same courtesy the BoltCard screen extends: a card read while signed out
  // is forgotten when the screen closes, so it never greets the next user.
  useEffect(() => {
    if (!isAuthed) {
      return navigation.addListener("beforeRemove", () => {
        forgetCashuCard()
      })
    }
  }, [isAuthed, navigation, forgetCashuCard])

  // Nothing to show without a card; the caller navigates here only after a
  // read, but "Remove card" from this very screen lands us here too. Only
  // while focused: forgetting the card on the way out must not pop a second
  // screen. A tap still verifying its card (ENG-707) keeps the screen up: the
  // read navigates here at GET_BALANCE, and pops it here if AUTH then fails.
  useFocusEffect(
    useCallback(() => {
      if (!cashuCard && !cashuCardPreview && navigation.isFocused()) navigation.goBack()
    }, [cashuCard, cashuCardPreview, navigation]),
  )

  // A tap that has the card's balance but not yet its proof (AUTH): only what
  // the card said, marked as verifying, with nothing to act on. It stands in
  // for a verified card on screen too, so a re-tap never shows card A's
  // actions next to card B's figure.
  if (cashuCardPreview) {
    return <FlashcardV2Verifying preview={cashuCardPreview} hideBalance={hideBalance} />
  }

  if (!cashuCard) return null

  // A 3.1 or 3.2 eCash Card (the card layer refuses any other 3.x).
  if (cashuCard.major === 3 && (cashuCard.minor === 1 || cashuCard.minor === 2)) {
    return (
      <Holder31Card
        card={cashuCard}
        // A 3.x top-up minted and not on the card yet: finished with the PIN.
        pendingTopUps={unfinishedTopUps.filter(
          (record) =>
            record.state === "minted" && isCurrentFormat(record) && !isKeyChanged(record),
        )}
        // Kept for Flash Support: the card's key changed after it was paid.
        keyChanged={unfinishedTopUps.some(isKeyChanged)}
        openTopUp={(topUpId) =>
          topUpId
            ? navigation.navigate("FlashcardV2TopUp", { topUpId })
            : navigation.navigate("FlashcardV2TopUp")
        }
        setup={isAuthed ? setUpRecord : undefined}
        isAuthed={isAuthed}
        hideBalance={hideBalance}
        openSetup={() => navigation.navigate("FlashcardV2Setup")}
        openReset={() => navigation.navigate("FlashcardV2Reset")}
        readAgain={tapFlashcard}
        forget={forgetCashuCard}
      />
    )
  }

  const last4 = cardLast4(cashuCard.pubkey)
  // The card took this phone's key as its owner's (`ownerKeySource`); or it
  // refused it; or the read tap could not settle which (`cardOwnership`).
  const ownership = cardOwnership(cashuCard)
  const ownedHere = ownership === "mine"
  // The card's own mint (ENG-787), when its record names one this app can
  // use; the Cash wallet funds a card at any mint (ENG-831: no fund list).
  const cardMint = mintOfCardOrUndefined(cashuCard.record)
  // The caption's mint: the card's own record, else what it read back when
  // this phone set it up (ENG-826). Display only: top-up still needs the read.
  const captionMint = cashuCard.record
    ? cashuCard.record.recordSet
      ? cardMint
      : undefined
    : setUpRecord?.status === "set-up" && setUpRecord.heldByCard
    ? mintOfCardOrUndefined({ recordSet: true, mint: setUpRecord.heldByCard.mint })
    : undefined
  // A blocked PIN takes no load but the owner's: the grant needs no PIN.
  // ENG-827: this phone's own holder setup, said only for a card it owns and
  // a record that carries limits (not an ENG-826 one). Never derived from
  // the card's owner flag: only the wallet's verifying read says it.
  const holderSetup =
    ownedHere && setUpRecord?.intent.limits && setUpRecord.status === "set-up"
      ? setUpRecord.verification
        ? ("verified" as const)
        : setupUnverified(setUpRecord)
        ? ("unverified" as const)
        : setupLimitsDiffer(setUpRecord)
        ? ("limits-differ" as const)
        : undefined
      : undefined
  const canTopUp =
    cashuCard.hasOwner &&
    cardMint !== undefined &&
    (cashuCard.pinState === "unset" ||
      cashuCard.pinState === "set" ||
      (cashuCard.pinState === "blocked" && ownedHere))

  // A paid or dispatched top-up has its own recovery record. Resume that
  // record before offering a new payment. If several exist, keep their
  // individual amount-labelled actions below instead of picking one silently.
  const resumable = unfinishedTopUps.filter(
    (record) =>
      isCurrentFormat(record) &&
      (record.state !== "quoted" || !quoteIsDead(record, Date.now())),
  )
  const resume = isAuthed && resumable.length === 1 ? resumable[0] : undefined

  return (
    <Screen preset="scroll" backgroundColor={guide.color.page}>
      {/* The card as printed (the Cashu Card face), the art flash-pos
          draws. Its id is in the details below, so only a screen reader
          hears it here, masked as flash-pos masks it, one character at a
          time: read whole, "0C67" ends in "sixty-seven" and "BEEF" is a
          word. */}
      <FlashcardV2Art
        design={cashuCard.design}
        width={flashcardV2ArtWidth(windowWidth)}
        style={styles.flashcard}
        accessibilityLabel={
          last4
            ? LL.FlashcardV2.cardEnding({ last4: last4.split("").join(" ") })
            : LL.FlashcardV2.title()
        }
        testID="flashcard-v2-card-art"
      />

      {/* The card's balance, what it says of itself, and what can be done
          with it, on one surface under the card. */}
      <Surface
        look={guide.list.surface}
        style={styles.panel}
        contentStyle={styles.panelContent}
      >
        <View style={styles.balanceWrapper}>
          <HideableArea isContentVisible={hideBalance}>
            <View>
              {/* A plain testID: `testProps` would make a screen reader read
                  the id instead of the amount. */}
              {balanceLines(cashuCard, LL).map(({ testID, text }) => (
                <Text key={testID} type="h03" style={styles.amount} testID={testID}>
                  {text}
                </Text>
              ))}
            </View>
            <TouchableOpacity
              style={styles.sync}
              onPress={tapFlashcard}
              testID="flashcard-v2-refresh"
              accessibilityRole="button"
              accessibilityLabel={LL.CardScreen.readNfcCard()}
            >
              <Sync
                color={guide.headerIcon.color}
                width={guide.size.icon.header}
                height={guide.size.icon.header}
              />
            </TouchableOpacity>
          </HideableArea>
        </View>
        {/* A recorded card names its mint on the caption it already has
            (ENG-787): no new row. */}
        <Text type="caption" style={styles.balanceCaption} testID="flashcard-v2-caption">
          {captionMint
            ? LL.FlashcardV2.mintLine({ mint: isolatedMintName(captionMint) })
            : LL.FlashcardV2.onCardBalance()}
        </Text>
        {holderSetup === "verified" && (
          <Text
            type="caption"
            style={styles.balanceCaption}
            accessibilityLabel={LL.FlashcardV2.setUpVerifiedLabel()}
            testID="flashcard-v2-setup-verified"
          >
            {LL.FlashcardV2.setUpVerifiedLine()}
          </Text>
        )}
        {holderSetup === "unverified" && (
          <Text
            type="caption"
            style={styles.balanceCaption}
            testID="flashcard-v2-setup-unconfirmed"
          >
            {LL.FlashcardV2.setUpUnconfirmed({
              what: unconfirmedWhat(setUpRecord?.unconfirmed ?? [], LL),
            })}
          </Text>
        )}

        {/* Limits from elsewhere, never overwritten (ENG-827): no tap
            finishes setup, so no Finish button; the holder checks Limits. */}
        {holderSetup === "limits-differ" && (
          <Text
            type="caption"
            style={styles.balanceCaption}
            testID="flashcard-v2-setup-limits-differ"
          >
            {LL.FlashcardV2.setUpLimitsDiffer()}
          </Text>
        )}

        {isAuthed && (
          <>
            <View style={styles.primaryAction}>
              {resume ? (
                <PillButton
                  variant="primary"
                  icon="receive"
                  glint
                  label={LL.FlashcardV2.topUpResume()}
                  onPress={() =>
                    navigation.navigate("FlashcardV2TopUp", { topUpId: resume.id })
                  }
                  testID="flashcard-v2-finish-topup"
                />
              ) : !cashuCard.hasOwner || holderSetup === "unverified" ? (
                <PillButton
                  variant="primary"
                  icon="shield"
                  glint
                  label={
                    cashuCard.hasOwner
                      ? LL.FlashcardV2.setUpFinish()
                      : LL.FlashcardV2.setUp().replace(/\s+/g, " ")
                  }
                  onPress={() => navigation.navigate("FlashcardV2Setup")}
                  testID={
                    cashuCard.hasOwner
                      ? "flashcard-v2-action-finish"
                      : "flashcard-v2-action-setup"
                  }
                />
              ) : canTopUp && resumable.length === 0 ? (
                <PillButton
                  variant="primary"
                  icon="receive"
                  glint
                  label={LL.FlashcardV2.topUp().replace(/\s+/g, " ")}
                  onPress={() => navigation.navigate("FlashcardV2TopUp")}
                  testID="flashcard-v2-action-topup"
                />
              ) : null}
            </View>
            <View style={styles.btns} testID="flashcard-v2-actions">
              {resume && (!cashuCard.hasOwner || holderSetup === "unverified") && (
                <IconBtn
                  type="clear"
                  icon="lockOpen"
                  label={
                    cashuCard.hasOwner
                      ? LL.FlashcardV2.setUpFinish()
                      : LL.FlashcardV2.setUp()
                  }
                  onPress={() => navigation.navigate("FlashcardV2Setup")}
                  testID={
                    cashuCard.hasOwner
                      ? "flashcard-v2-action-finish"
                      : "flashcard-v2-action-setup"
                  }
                />
              )}
              {holderSetup === "unverified" && canTopUp && !resumable.length && (
                <IconBtn
                  type="clear"
                  icon="down"
                  label={LL.FlashcardV2.topUp().replace(/\s+/g, " ")}
                  onPress={() => navigation.navigate("FlashcardV2TopUp")}
                  testID="flashcard-v2-action-topup"
                />
              )}
              {/* The PIN is the owner's to set or change, blocked or not: no old
                PIN needed. An unknown PIN state is a card this app does not
                understand (see the notice below). */}
              {ownedHere && cashuCard.pinState !== "unknown" && (
                <IconBtn
                  type="clear"
                  icon="setting"
                  label={
                    cashuCard.pinState === "unset"
                      ? LL.FlashcardV2.setPin()
                      : LL.FlashcardV2.changePin()
                  }
                  onPress={() =>
                    navigation.navigate("FlashcardV2Pin", {
                      mode: cashuCard.pinState === "unset" ? "set" : "change",
                    })
                  }
                  testID={
                    cashuCard.pinState === "unset"
                      ? "flashcard-v2-action-set-pin"
                      : "flashcard-v2-action-change-pin"
                  }
                />
              )}
              {ownedHere && (
                <IconBtn
                  type="clear"
                  icon="upDown"
                  label={LL.FlashcardV2.limits()}
                  onPress={() => navigation.navigate("FlashcardV2Limits")}
                  testID="flashcard-v2-action-limits"
                />
              )}
              <IconBtn
                type="clear"
                icon="cardRemove"
                label={LL.CardScreen.removeCard()}
                onPress={forgetCashuCard}
              />
            </View>
          </>
        )}
      </Surface>

      <CardNotices card={cashuCard} ownership={ownership} isAuthed={isAuthed} />

      {/* The tidy (ENG-702): offered after an online read by the owner. */}
      {isAuthed && (
        <FlashcardV2Tidy
          card={cashuCard}
          formatAmount={(amount) =>
            formatUnitAmount(
              amount,
              (cashuCard.unitTotals && soleUnit(cashuCard.unitTotals)) ?? "sat",
              LL,
            )
          }
        />
      )}

      {unfinishedTopUps.map((record) => {
        // A sent payment whose invoice expired long enough ago that nothing
        // can pay it now (by the quote's age, not the phone's clock against
        // the mint's): Dismiss asks the mint once more, and drops the top-up
        // only if it still holds the invoice unpaid. Only a quote: a paid
        // top-up is never offered for dropping, even one the mint no longer
        // issues (Finish says so).
        const expired = record.state === "quoted" && quoteIsDead(record, Date.now())
        // A 0.x card's top-up: kept on this phone for a human, with nothing
        // to finish or dismiss here.
        const oldFormat = !isCurrentFormat(record)
        return (
          <Surface
            key={record.id}
            look={guide.list.surface}
            style={styles.unfinishedPanel}
          >
            <View style={styles.unfinished} testID="flashcard-v2-unfinished-topup">
              <Text type="p2" style={styles.unfinishedText}>
                {oldFormat
                  ? LL.FlashcardV2.topUpUnfinishedNeedsUpdate({
                      amount: formatUnitAmount(record.amount, record.unit, LL),
                    })
                  : unfinishedText(record, expired, LL)}
              </Text>
              {oldFormat ? null : expired ? (
                <TouchableOpacity
                  style={styles.unfinishedAction}
                  accessibilityRole="button"
                  testID="flashcard-v2-dismiss-topup"
                  onPress={() => {
                    setTopUpNotice(undefined)
                    // Refused, the list is read again (useUnfinishedTopUps).
                    dismissTopUp(record.id).catch(() =>
                      setTopUpNotice(LL.FlashcardV2.topUpDismissRefused()),
                    )
                  }}
                >
                  <Text type="p2" bold style={styles.unfinishedActionText}>
                    {LL.FlashcardV2.topUpDismiss()}
                  </Text>
                </TouchableOpacity>
              ) : resume?.id === record.id ? null : (
                <TouchableOpacity
                  style={styles.unfinishedAction}
                  accessibilityRole="button"
                  testID="flashcard-v2-finish-topup"
                  onPress={() =>
                    navigation.navigate("FlashcardV2TopUp", { topUpId: record.id })
                  }
                >
                  <Text type="p2" bold style={styles.unfinishedActionText}>
                    {LL.FlashcardV2.topUpResume()}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </Surface>
        )
      })}
      <View accessibilityLiveRegion="polite">
        {topUpNotice && (
          <Text
            type="p2"
            style={styles.unfinishedNotice}
            testID="flashcard-v2-topup-notice"
          >
            {topUpNotice}
          </Text>
        )}
      </View>

      <Surface
        look={guide.list.surface}
        style={styles.detailsPanel}
        contentStyle={styles.details}
      >
        <DetailRow label={LL.FlashcardV2.slots()} value={slotSummary(cashuCard, LL)} />
        {cashuCard.spent > 0 && (
          <Text
            type="caption"
            style={styles.detailNote}
            testID="flashcard-v2-slots-spent-note"
          >
            {LL.FlashcardV2.slotsSpentNote()}
          </Text>
        )}
        <DetailRow
          label={LL.FlashcardV2.ownerRow()}
          value={ownerText(ownership, cashuCard.ownerUnsettled, LL)}
          testID="flashcard-v2-owner"
        />
        <DetailRow
          label={LL.FlashcardV2.appletVersion()}
          value={`v${cashuCard.version}`}
        />
        <DetailRow
          label={LL.FlashcardV2.cardId()}
          value={shortPubkey(cashuCard.pubkey)}
          testID="flashcard-v2-card-id"
        />
      </Surface>

      <Surface
        look={guide.list.surface}
        style={styles.captionPanel}
        contentStyle={styles.caption}
      >
        <Text type="bl" bold style={styles.captionTitle}>
          {LL.CardScreen.keepYourCard()}
        </Text>
        <Text type="caption" style={styles.detailNote}>
          {LL.FlashcardV2.bearerWarning()}
        </Text>
      </Surface>
    </Screen>
  )
}

/**
 * A 3.1 or 3.2 eCash Card uses a different signing protocol. Offer only its
 * supported actions: setup, a top-up under the PIN, and "Finish top-up" for
 * one minted and not on the card yet.
 */
const Holder31Card = ({
  card,
  pendingTopUps,
  keyChanged,
  openTopUp,
  setup,
  isAuthed,
  hideBalance,
  openSetup,
  openReset,
  readAgain,
  forget,
}: {
  card: CashuCardState
  pendingTopUps: readonly TopUpRecord[]
  /** A top-up of this card could not be finished: its key changed after it was paid. */
  keyChanged: boolean
  openTopUp: (topUpId?: string) => void
  setup?: CardSetup
  isAuthed: boolean
  hideBalance: boolean
  openSetup: () => void
  /** A card with a PIN and no owner: reset it by its PIN. */
  openReset: () => void
  readAgain: () => void
  forget: () => void
}) => {
  const { LL } = useI18nContext()
  const guide = useStyleGuide()
  const styles = useStyles()
  const { width } = useWindowDimensions()
  const last4 = cardLast4(card.pubkey)
  const cardLabel = last4
    ? LL.FlashcardV2.cardEnding({ last4: last4.split("").join(" ") })
    : LL.FlashcardV2.title()
  const mint = mintOfCardOrUndefined(card.record)
  const ours = setup?.intent.cardPubkey === card.pubkey ? setup : undefined
  const unfinished = ours && ours.status !== "mismatched" && !ours.verification
  // A card with a PIN and no owner: set up for a holder with no phone (here,
  // on a phone with no recovery phrase, or at a till), or a setup cut short.
  const pinOnly = isPinOnlyCard(card)
  const mismatch = ours?.status === "mismatched"
  const fresh = isAwaitingHolder(card, setup)
  // Only this phone's own PIN-only setup, not finished, is finished here.
  const canSetUp =
    isAuthed &&
    !mismatch &&
    (fresh || unfinished) &&
    (!pinOnly || ours?.intent.pinOnly === true)
  // This phone was setting the card up with an owner: with none on it, the
  // set-up was cut between SET_CARD and SET_OWNER (a mint, no limits). It is
  // offered the reset only, never a top-up.
  const ownerSetupCut = pinOnly && ours !== undefined && !ours.intent.pinOnly
  // Set up all the way: its record names a mint this app can use.
  const pinOnlyReady = pinOnly && mint !== undefined && !canSetUp && !ownerSetupCut
  let hint: string | undefined
  if (pinOnly) {
    if (!pinOnlyReady && !canSetUp) hint = LL.FlashcardV2.pinOnlyHalfSetUp()
  } else if (mismatch) hint = LL.FlashcardV2.holderReadBackMismatch()
  else if (!card.hasOwner && !isAuthed) hint = LL.FlashcardV2.holderSignIn()
  else if (!card.hasOwner && !canSetUp) hint = LL.FlashcardV2.holderNotReady()
  // A 3.x top-up needs the PIN on every phone: a card with one set, at a mint
  // this app can use. One waiting to be finished is finished first.
  const canTopUp =
    isAuthed &&
    (card.hasOwner || pinOnlyReady) &&
    card.pinState === "set" &&
    mint !== undefined &&
    !canSetUp &&
    pendingTopUps.length === 0
  const actionLabel = canSetUp
    ? unfinished
      ? LL.FlashcardV2.setUpFinish()
      : LL.FlashcardV2.setUpTitle()
    : LL.CardScreen.readNfcCard()
  return (
    <Screen preset="scroll" backgroundColor={guide.color.page}>
      <FlashcardV2Art
        design={card.design}
        width={flashcardV2ArtWidth(width)}
        style={styles.flashcard}
        accessibilityLabel={
          card.design === "FL2" ? `Doctor Bird. ${cardLabel}` : cardLabel
        }
        testID="flashcard-v2-card-art"
      />
      <Surface
        look={guide.list.surface}
        style={styles.panel}
        contentStyle={styles.panelContent}
      >
        {card.design === "FL2" && <Text style={styles.balanceCaption}>Doctor Bird</Text>}
        {(card.hasOwner || pinOnly) && (
          <View style={styles.balanceWrapper}>
            <HideableArea isContentVisible={hideBalance}>
              <View>
                {balanceLines(card, LL).map(({ testID, text }) => (
                  <Text key={testID} testID={testID} type="h03" style={styles.amount}>
                    {text}
                  </Text>
                ))}
              </View>
            </HideableArea>
          </View>
        )}
        {mint && (
          <Text type="caption" style={styles.balanceCaption}>
            {LL.FlashcardV2.mintLine({ mint: isolatedMintName(mint) })}
          </Text>
        )}
        {card.ownerKeySource === "seed" && ours?.verification && (
          <Text style={styles.balanceCaption} testID="flashcard-v2-setup-verified">
            {LL.FlashcardV2.setUpVerifiedLine()}
          </Text>
        )}
        {hint && <Text style={styles.detailNote}>{hint}</Text>}
        <View style={styles.primaryAction}>
          <PillButton
            variant="primary"
            glint
            icon={canSetUp ? "shield" : "scan"}
            label={actionLabel}
            onPress={canSetUp ? openSetup : readAgain}
            testID={canSetUp ? "flashcard-v2-action-setup" : "flashcard-v2-refresh"}
          />
          {canTopUp && (
            <PillButton
              variant="secondary"
              icon="receive"
              label={LL.FlashcardV2.topUp().replace(/\s+/g, " ")}
              onPress={() => openTopUp()}
              testID="flashcard-v2-action-topup"
            />
          )}
        </View>
        {isAuthed && keyChanged && pendingTopUps.length === 0 && (
          <Text style={styles.detailNote} testID="flashcard-v2-topup-key-changed">
            {LL.FlashcardV2.holder3xKeyChangedNote()}
          </Text>
        )}
        {isAuthed &&
          pendingTopUps.map((record) => (
            <View
              key={record.id}
              style={styles.unfinished}
              testID="flashcard-v2-unfinished-topup"
            >
              <Text type="p2" style={styles.unfinishedText}>
                {LL.FlashcardV2.topUpUnfinishedPaid({
                  amount: formatUnitAmount(record.amount, record.unit, LL),
                })}
              </Text>
              <TouchableOpacity
                style={styles.unfinishedAction}
                accessibilityRole="button"
                testID="flashcard-v2-finish-topup"
                onPress={() => openTopUp(record.id)}
              >
                <Text type="p2" bold style={styles.unfinishedActionText}>
                  {LL.FlashcardV2.topUpResume()}
                </Text>
              </TouchableOpacity>
            </View>
          ))}
        {isAuthed && pinOnly && !canSetUp && (
          <View style={styles.primaryAction}>
            <PillButton
              variant="secondary"
              icon="shield"
              label={LL.FlashcardV2.pinOnlyReset()}
              onPress={openReset}
              testID="flashcard-v2-action-reset"
            />
          </View>
        )}
        {isAuthed && (card.hasOwner || pinOnly) && (
          <View style={styles.btns}>
            <IconBtn
              type="clear"
              icon="cardRemove"
              label={LL.CardScreen.removeCard()}
              onPress={forget}
            />
          </View>
        )}
      </Surface>
    </Screen>
  )
}

/**
 * The card as a read tap saw it before AUTH (ENG-707): its art, its balance
 * and its details, said to be verifying. Nothing here can be acted on: no
 * action, no refresh, no tidy, no top-up to finish. No notice and no owner
 * either: whose card it is is settled only after AUTH (`tendCard`), so until
 * then an owner's own card would read "Another phone".
 */
const FlashcardV2Verifying: React.FC<{
  preview: CashuCardPreview
  hideBalance: boolean
}> = ({ preview, hideBalance }) => {
  const styles = useStyles()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const { width: windowWidth } = useWindowDimensions()
  const last4 = cardLast4(preview.pubkey)
  return (
    <Screen preset="scroll" backgroundColor={guide.color.page}>
      <FlashcardV2Art
        design={preview.design}
        width={flashcardV2ArtWidth(windowWidth)}
        style={styles.flashcard}
        accessibilityLabel={
          last4
            ? LL.FlashcardV2.cardEnding({ last4: last4.split("").join(" ") })
            : LL.FlashcardV2.title()
        }
        testID="flashcard-v2-card-art"
      />

      <Surface
        look={guide.list.surface}
        style={styles.panel}
        contentStyle={styles.panelContent}
      >
        <View style={styles.balanceWrapper}>
          <HideableArea isContentVisible={hideBalance}>
            <View>
              {/* Ids of their own: the e2e flows wait on flashcard-v2-balance-*
                  for the verified figure, never this one. */}
              {balanceLines(preview, LL).map(({ testID, text }) => (
                <Text
                  key={testID}
                  type="h03"
                  style={styles.amount}
                  testID={testID.replace(
                    "flashcard-v2-balance",
                    "flashcard-v2-preview-balance",
                  )}
                >
                  {text}
                </Text>
              ))}
            </View>
          </HideableArea>
        </View>
        <View accessibilityLiveRegion="polite">
          <Text
            type="caption"
            style={styles.balanceCaption}
            testID="flashcard-v2-preview-verifying"
          >
            {LL.FlashcardV2.verifying()}
          </Text>
        </View>
      </Surface>

      <Surface
        look={guide.list.surface}
        style={styles.detailsPanel}
        contentStyle={styles.details}
      >
        <DetailRow label={LL.FlashcardV2.slots()} value={slotSummary(preview, LL)} />
        <DetailRow label={LL.FlashcardV2.appletVersion()} value={`v${preview.version}`} />
        <DetailRow
          label={LL.FlashcardV2.cardId()}
          value={shortPubkey(preview.pubkey)}
          testID="flashcard-v2-preview-card-id"
        />
      </Surface>
    </Screen>
  )
}

type Notice = { testID: string; title: string; body: string; severe: boolean }

/**
 * What the card's state means for whoever holds it (card protocol 2.0): a card
 * not set up yet, its PIN (none, blocked, or one this app cannot read), and a
 * clock that has run out of days to count on its own. A set PIN needs no
 * notice: on 2.0 three wrong entries block it, and only the owner unblocks it.
 */
const CardNotices: React.FC<{
  card: CashuCardState
  ownership: CardOwnership
  /** The awaiting wording points at Set up, which only a signed-in holder sees. */
  isAuthed: boolean
}> = ({ card, ownership, isAuthed }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  // The raw record (ENG-830), not `currentSetup`'s: a stale or foreign-format
  // setup for this card hides the awaiting-holder wording too.
  const rawSetup = useAppSelector((state) => state.flashcardV2.setups?.[card.pubkey])
  const notices = cardNotices(
    card,
    { ownership, awaitingHolder: isAuthed && isAwaitingHolder(card, rawSetup) },
    LL,
  )
  if (notices.length === 0) return null

  // One element per notice for a screen reader, labelled with the words on
  // screen. A plain testID, not `testProps`, which would label it with the id.
  return (
    <>
      {notices.map((notice) => (
        <View
          key={notice.testID}
          style={[
            styles.notice,
            notice.severe ? styles.noticeSevere : styles.noticeWarning,
          ]}
          testID={notice.testID}
          accessible
          accessibilityLabel={`${notice.title}. ${notice.body}`}
        >
          <Text type="bl" bold>
            {notice.title}
          </Text>
          <Text type="caption">{notice.body}</Text>
        </View>
      ))}
    </>
  )
}

/**
 * The notices for `card`, as `ownership` says whose it is. Only a card this
 * phone knows to be another's (`other`: it refused this phone's proof, or this
 * phone holds no key for it) is told to find the owner's phone. A card whose
 * owner the read could not settle (`unknown`) may well be this phone's, so it
 * gets the owner's copy for a refresh (decision 16), and a neutral one for a
 * blocked PIN, since this phone offers no new PIN until it is settled.
 */
export const cardNotices = (
  card: Pick<CashuCardState, "hasOwner" | "pinState" | "record" | "locked">,
  {
    ownership,
    awaitingHolder,
  }: {
    ownership: CardOwnership
    /** ENG-830: the card is exactly as the provisioner left it (`isAwaitingHolder`). */
    awaitingHolder?: boolean
  },
  LL: LLType,
): Notice[] => {
  const notices: Notice[] = []
  if (!card.hasOwner) {
    notices.push({
      testID: "flashcard-v2-not-set-up",
      title: LL.FlashcardV2.notSetUpTitle(),
      body: awaitingHolder
        ? LL.FlashcardV2.notSetUpAwaitingBody()
        : LL.FlashcardV2.notSetUpBody(),
      severe: false,
    })
  }
  // Mint per card (ENG-787): no Top up on a card whose mint this app cannot
  // use; it says what still works. Any mint it can use is funded (ENG-831).
  if (card.hasOwner && card.record?.recordSet) {
    const mint = mintOfCardOrUndefined(card.record)
    if (!mint) {
      notices.push({
        testID: "flashcard-v2-mint-invalid",
        title: LL.FlashcardV2.cardMintInvalidTitle(),
        body: LL.FlashcardV2.cardMintInvalidBody(),
        severe: true,
      })
    }
  }
  switch (card.pinState) {
    case "unset":
      notices.push({
        testID: "flashcard-v2-no-pin",
        title: LL.FlashcardV2.noPinTitle(),
        body: LL.FlashcardV2.noPinBody(),
        severe: false,
      })
      break
    case "blocked":
      notices.push({
        testID: "flashcard-v2-blocked",
        title: LL.FlashcardV2.blockedTitle(),
        // A locked card refuses every PIN change (cashucard/cashucard
        // spec/APDU.md, CHANGE_PIN 6986 and LOCK_CARD): no one can unblock it.
        body: card.locked
          ? LL.FlashcardV2.blockedLockedBody()
          : blockedBody(ownership, LL),
        severe: true,
      })
      break
    case "unknown":
      notices.push({
        testID: "flashcard-v2-pin-unknown",
        title: LL.FlashcardV2.pinUnknownTitle(),
        body: LL.FlashcardV2.pinUnknownBody(),
        severe: false,
      })
      break
    case "set":
      break
  }
  // The day's window has rolled as often as its owner allows between
  // refreshes: the card's limits stay where they are until its owner's phone,
  // online, refreshes it at a tap (decision 16). Only the owner's phone sends
  // REFRESH (`tendCard`), so only a phone that may be the owner's is told to
  // tap; a phone the card refused is told whose phone can (the spec is silent
  // on what other phones show).
  if (card.hasOwner && card.record && card.record.rolls >= card.record.rollBudget) {
    notices.push({
      testID: "flashcard-v2-refresh-needed",
      title: LL.FlashcardV2.refreshNeededTitle(),
      body:
        ownership === "other"
          ? LL.FlashcardV2.refreshNeededOtherBody()
          : LL.FlashcardV2.refreshNeededBody(),
      severe: false,
    })
  }
  return notices
}

const blockedBody = (ownership: CardOwnership, LL: LLType): string => {
  switch (ownership) {
    case "other":
      return LL.FlashcardV2.blockedOtherBody()
    case "unknown":
      return LL.FlashcardV2.blockedUnconfirmedBody()
    default:
      return LL.FlashcardV2.blockedOwnerBody()
  }
}

/**
 * Who owns the card, as the details say it. "Another phone" only once the
 * card refused this phone's proof (`6A91`, `6A90`) or this phone holds no key
 * for it: a tap that could not settle it says so instead, and asks for another
 * tap only when one can settle it (`failed`), not on a locked card that was
 * not asked (`locked`).
 */
export const ownerText = (
  ownership: CardOwnership,
  unsettled: OwnerUnsettled | undefined,
  LL: LLType,
): string => {
  switch (ownership) {
    case "none":
      return LL.FlashcardV2.ownerNone()
    case "mine":
      return LL.FlashcardV2.ownerThisPhone()
    case "other":
      return LL.FlashcardV2.ownerOther()
    case "unknown":
      return unsettled === "locked"
        ? LL.FlashcardV2.ownerUnconfirmedLocked()
        : LL.FlashcardV2.ownerUnconfirmed()
  }
}

const DetailRow: React.FC<{ label: string; value: string; testID?: string }> = ({
  label,
  value,
  testID,
}) => {
  const styles = useStyles()
  return (
    <View style={styles.row}>
      <Text type="p2" style={styles.rowLabel}>
        {label}
      </Text>
      <Text type="p2" bold style={styles.rowValue} testID={testID}>
        {value}
      </Text>
    </View>
  )
}

type LLType = ReturnType<typeof useI18nContext>["LL"]

const unfinishedText = (record: TopUpRecord, expired: boolean, LL: LLType): string => {
  const amount = formatUnitAmount(record.amount, record.unit, LL)
  if (record.state !== "quoted") return LL.FlashcardV2.topUpUnfinishedPaid({ amount })
  if (expired) return LL.FlashcardV2.topUpUnfinishedExpired({ amount })
  return LL.FlashcardV2.topUpUnfinishedUnpaid({ amount })
}

const slotSummary = (
  card: Pick<CardInfo, "unspent" | "spent" | "empty" | "maxSlots">,
  LL: LLType,
) =>
  LL.FlashcardV2.slotSummary({
    unspent: card.unspent,
    spent: card.spent,
    free: card.empty,
    max: card.maxSlots,
  })

/** First eight and last six hex chars of the 33-byte pubkey: enough to tell cards apart. */
export const shortPubkey = (pubkey: string) =>
  pubkey.length > 16 ? `${pubkey.slice(0, 8)}…${pubkey.slice(-6)}` : pubkey

/**
 * The last four hex digits of the card's pubkey, upper case: the card as
 * flash-pos masks it ("•••• 0C67", last4FromPubkey). Undefined for a key too
 * short to have them.
 */
export const cardLast4 = (pubkey: string): string | undefined => {
  const hex = pubkey.replace(/[^0-9a-f]/gi, "")
  return hex.length >= 4 ? hex.slice(-4).toUpperCase() : undefined
}

/** Equal-width digits, so a figure does not jump as it changes (style guide rule 8). */
const TABULAR_NUMS: TextStyle["fontVariant"] = ["tabular-nums"]

const useStyles = makeStyles(({ colors, mode }) => {
  const guide = styleGuideFor(mode)
  return {
    // In flow, 10 dp down, with the balance 16 dp under it: this margin is the
    // only room kept between the two.
    flashcard: {
      alignSelf: "center",
      marginTop: guide.space.md,
      marginBottom: guide.space.xl,
    },
    // The balance surface sits straight under the card: no top margin of its
    // own, so the card's margin stays the only room between the two.
    panel: {
      marginHorizontal: guide.space.page,
    },
    panelContent: {
      paddingHorizontal: guide.space.xl,
      paddingVertical: guide.space.lg,
    },
    detailsPanel: {
      marginHorizontal: guide.space.page,
      marginTop: guide.space.page,
    },
    balanceWrapper: {
      minHeight: guide.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: guide.space.xs,
    },
    amount: {
      color: guide.color.balance,
      fontFamily: guide.font.semibold,
      fontVariant: TABULAR_NUMS,
    },
    balanceCaption: {
      textAlign: "center",
      color: guide.color.textMuted,
      fontFamily: guide.font.regular,
      fontSize: guide.type.caption.size,
      lineHeight: guide.type.caption.lineHeight,
    },
    sync: {
      minWidth: guide.size.headerButton,
      minHeight: guide.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    notice: {
      borderRadius: 20,
      borderWidth: 1,
      padding: 16,
      marginHorizontal: 20,
      marginTop: 20,
    },
    noticeWarning: {
      borderColor: colors.warning,
      backgroundColor: colors.layer,
    },
    noticeSevere: {
      borderColor: colors.error,
      backgroundColor: colors.layer,
    },
    details: {
      paddingHorizontal: guide.space.xl,
      paddingVertical: guide.space.xs,
    },
    detailNote: {
      color: guide.color.textMuted,
      fontFamily: guide.font.regular,
      fontSize: guide.type.caption.size,
      lineHeight: guide.type.caption.lineHeight,
    },
    row: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: guide.space.lg,
      minHeight: guide.size.listHeaderHeight,
      paddingVertical: guide.space.sm,
    },
    rowLabel: {
      color: guide.color.textMuted,
      fontFamily: guide.font.medium,
      fontSize: guide.type.rowTitle.size,
      lineHeight: guide.type.rowTitle.lineHeight,
    },
    rowValue: {
      flexShrink: 1,
      textAlign: "right",
      color: guide.color.text,
      fontFamily: guide.font.semibold,
      fontSize: guide.type.rowTitle.size,
      lineHeight: guide.type.rowTitle.lineHeight,
      fontVariant: TABULAR_NUMS,
    },
    unfinishedPanel: {
      marginHorizontal: guide.space.page,
      marginTop: guide.space.lg,
    },
    unfinished: {
      paddingVertical: guide.space.sm,
      paddingLeft: guide.space.xl,
      paddingRight: guide.space.sm,
      flexDirection: "row",
      alignItems: "center",
      gap: guide.space.lg,
    },
    unfinishedText: {
      flex: 1,
      color: guide.color.text,
      fontVariant: TABULAR_NUMS,
    },
    unfinishedAction: {
      minHeight: guide.size.headerButton,
      paddingHorizontal: guide.space.sm,
      justifyContent: "center",
    },
    unfinishedActionText: {
      color: guide.color.text,
      fontFamily: guide.font.semibold,
    },
    unfinishedNotice: {
      marginHorizontal: guide.space.page,
      marginTop: guide.space.sm,
      textAlign: "center",
      color: guide.color.textMuted,
    },
    primaryAction: { flexDirection: "row", marginTop: guide.space.md },
    btns: {
      flexDirection: "row",
      // Four actions (Top up, Change PIN, Limits, Remove card) are 384pt
      // at IconBtn's 96pt each: wider than a 360dp phone, so a fourth wraps.
      flexWrap: "wrap",
      rowGap: guide.space.sm,
      alignItems: "center",
      justifyContent: "center",
      paddingTop: guide.space.lg,
      marginTop: guide.space.lg,
      borderTopWidth: 1,
      borderTopColor: guide.color.divider,
    },
    captionPanel: {
      marginHorizontal: guide.space.page,
      marginVertical: guide.space.xl,
    },
    caption: {
      padding: guide.space.xl,
      gap: guide.space.xs,
    },
    captionTitle: {
      color: guide.color.text,
      fontFamily: guide.font.semibold,
    },
  }
})
