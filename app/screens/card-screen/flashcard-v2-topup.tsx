import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useEffect, useRef, useState } from "react"
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  TouchableOpacity,
  View,
} from "react-native"
import { NfcError } from "react-native-nfc-manager"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { AmountInput } from "@app/components/amount-input"
import { PrimaryBtn } from "@app/components/buttons"
import { PinPad } from "@app/components/card/PinPad"
import { Screen } from "@app/components/screen"
import { CASHU_MINT_URL } from "@app/config/appinfo"
import { useFeatureFlags } from "@app/config/feature-flags-context"
import { CashuCardState, cardOwnership } from "@app/contexts/Flashcard"
import { WalletCurrency, useHomeAuthedQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { nudgeTopUpMinter, useCardTopUp } from "@app/hooks/use-card-top-up"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { usePriceConversion } from "@app/hooks/use-price-conversion"
import { useFlashcard } from "@app/hooks/useFlashcard"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useAppSelector } from "@app/store/redux"
import { TranslationFunctions } from "@app/i18n/i18n-types"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { MoneyAmount, WalletOrDisplayCurrency, toWalletAmount } from "@app/types/amounts"
import {
  CardError,
  CardNeedsUpdateError,
  PIN_MAX_LENGTH,
  WrongCardError,
  isValidCardPin,
  SW_PIN_BLOCKED,
  triesLeft,
} from "@app/utils/cashu-card"
import { cardMintUrl, stubbedPayOutcome } from "@app/utils/cashu-card-bridge"
import { formatUnitAmount, isolatedMintName } from "@app/utils/cashu-card-format"
import { currentSetup } from "@app/utils/cashu-card-owner-store"
import {
  pinOnlySetUpLoadKey,
  pinOnlySetUpOfAnother,
} from "@app/utils/cashu-card-pin-only"
import { RelayUnsettledError } from "@app/utils/cashu-card-relay"
import {
  CardUnit,
  HOLDER3X_CHANGE_ROOM,
  Holder3xCheck,
  MAX_TOPUP_AMOUNT,
  ReclaimPlan,
  ReclaimResult,
  TopUpAmountProblem,
  TidyRecord,
  TopUpError,
  TopUpRecord,
  cancelTopUp,
  cardCommitments,
  mintTopUp,
  payTopUp,
  prepareTopUp,
  sameMint,
  slotsNeeded,
  tidyOwed,
  topUpAmountProblem,
} from "@app/utils/cashu-card-topup"
import { isForgeMint, mintOfCardOrUndefined } from "@app/utils/cashu-card-topup/connected"

import { shortPubkey } from "./flashcard-v2"

type LLType = TranslationFunctions

/** What the amount step says for a `topUpAmountProblem` reason. */
const amountProblemText = (
  LL: LLType,
  kind: TopUpAmountProblem,
  { unit, needed, free }: { unit: CardUnit; needed: number; free: number },
): string => {
  switch (kind) {
    case "too-much":
      return LL.FlashcardV2.topUpTooMuch({
        max: formatUnitAmount(MAX_TOPUP_AMOUNT, unit, LL),
      })
    case "no-room":
      return LL.FlashcardV2.topUpNoRoom({ needed, free })
    case "over-balance":
      return LL.FlashcardV2.topUpMoreThanBalance()
  }
}

/**
 * How long this screen waits for the mint to see a payment before offering to
 * leave. The app keeps asking after that (`useTopUpMinter`) until the quote
 * expires, and mints without the card: a sat top-up is a Lightning payment
 * out of IBEX to the mint's phoenixd, not an intraledger one, so PENDING and
 * a slow settle are normal.
 */
const MINT_POLL_MS = 1500
const MINT_POLL_ATTEMPTS = 10

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

/**
 * Whether this card can take a top-up, and in which unit (ENG-616 D1: a card
 * holds one unit, sats by default). A card holding value takes top-ups only
 * in that value's unit, so a card is never mixed; an empty card can take
 * either. A top-up paid for and not on the card yet commits the card to its
 * unit just the same (`unfinishedUnits`), or it would land beside another.
 * A card with no owner takes no load at all (6A90), so it is set up first
 * (`not-set-up`). A blocked PIN is refused unless this phone is the card's
 * owner, as the card said at the read (`cardOwnership` is `mine`: the card
 * took this phone's key): the owner's grant loads without the PIN, and anyone
 * else's load would need it, so a blocked card owned by another phone, or one
 * whose owner the read could not settle, is refused before any quote. A PIN state or a unit this app cannot
 * read is refused too.
 * While `usdEnabled` (the cashuCardUsdEnabled flag) is off, a card whose
 * unit is USD takes no new top-up: flash-pos charges every card proof as
 * sats until ENG-619. An unfinished USD top-up is still finished: a resume
 * never asks this.
 *
 * Mint per card (ENG-787): a card is topped up at its own mint
 * (`mintOfCard`), whichever mint that is (ENG-831: no fund list). A record
 * mint this app cannot use is refused (`mint-refused`); and an unfinished
 * top-up or tidy of this card at another mint (`otherMint`) holds a new one
 * back until it is finished, as an unfinished one in another unit does.
 */
export type TopUpEligibility =
  /** `committed`: the unit is fixed by an unfinished top-up, not by the card's value. */
  | { ok: true; unit: CardUnit | "choose"; committed?: boolean }
  | {
      ok: false
      reason:
        | "not-set-up"
        | "blocked"
        | "pin-unknown"
        | "mixed"
        | "unit-unknown"
        | "unfinished-unit"
        | "usd-off"
        | "usd-off-unfinished"
        | "mint-refused"
        | "other-mint"
        /** A 3.x eCash Card with no PIN: its top-up needs one. */
        | "no-pin"
    }

/**
 * Whether the top-up asks for the card's PIN before paying. This phone is the
 * card's owner (the card took its key at the read): its load tap needs no PIN.
 * A phone the card refused (`6A91`) is asked before paying. One whose
 * ownership the read could not settle is not: its load tap offers the owner's
 * grant first and asks for the PIN only if the card refuses it (`not-owner`),
 * so an owner is never asked for a PIN it may not have.
 */
export const asksForPinBeforePaying = (
  card: Pick<
    CashuCardState,
    "pinState" | "hasOwner" | "ownerKeySource" | "ownerUnsettled"
  >,
): boolean => card.pinState === "set" && cardOwnership(card) === "other"

export const topUpEligibility = (
  card: CashuCardState,
  {
    unfinishedUnits = [],
    usdEnabled,
    otherMint,
    pinOnly = false,
  }: {
    unfinishedUnits?: readonly CardUnit[]
    usdEnabled: boolean
    /** A mint other than the card's that holds an unfinished top-up or tidy of it. */
    otherMint?: string
    /**
     * A 3.x card with a PIN and no owner (`holder3xEligibility`): set up for
     * a holder with no phone, it loads under its PIN like an owned one.
     */
    pinOnly?: boolean
  },
): TopUpEligibility => {
  if (!card.hasOwner && !pinOnly) return { ok: false, reason: "not-set-up" }
  const mint = mintOfCardOrUndefined(card.record)
  if (!mint) return { ok: false, reason: "mint-refused" }
  if (otherMint !== undefined && !sameMint(otherMint, mint)) {
    return { ok: false, reason: "other-mint" }
  }
  const ownedHere = cardOwnership(card) === "mine"
  if (card.pinState === "blocked" && !ownedHere) return { ok: false, reason: "blocked" }
  if (card.pinState === "unknown") return { ok: false, reason: "pin-unknown" }
  let cardUnit: CardUnit | undefined
  if (card.balance > 0) {
    const totals = card.unitTotals
    if (!totals) return { ok: false, reason: "unit-unknown" }
    if (totals.unknown > 0 || totals.byUnit.length !== 1)
      return { ok: false, reason: "mixed" }
    const [{ unit }] = totals.byUnit
    if (unit !== "sat" && unit !== "usd") return { ok: false, reason: "mixed" }
    cardUnit = unit
  }
  const units = new Set<CardUnit>(unfinishedUnits)
  if (cardUnit) units.add(cardUnit)
  if (units.size > 1) return { ok: false, reason: "unfinished-unit" }
  const [only] = [...units]
  if (!only) return { ok: true, unit: "choose" }
  if (only === "usd" && !usdEnabled) {
    return { ok: false, reason: cardUnit ? "usd-off" : "usd-off-unfinished" }
  }
  return cardUnit ? { ok: true, unit: only } : { ok: true, unit: only, committed: true }
}

const refusal = (
  reason: Exclude<TopUpEligibility, { ok: true }>["reason"],
  LL: LLType,
  { otherMint }: { otherMint?: string } = {},
) =>
  ({
    "not-set-up": LL.FlashcardV2.topUpCantNotSetUp(),
    "blocked": LL.FlashcardV2.topUpCantBlocked(),
    "pin-unknown": LL.FlashcardV2.topUpCantPinUnknown(),
    "mixed": LL.FlashcardV2.topUpCantMixed(),
    "unit-unknown": LL.FlashcardV2.topUpCantUnknownUnit(),
    "unfinished-unit": LL.FlashcardV2.topUpCantUnfinishedUnit(),
    "usd-off": LL.FlashcardV2.topUpCantUsd(),
    "usd-off-unfinished": LL.FlashcardV2.topUpCantUsdUnfinished(),
    "mint-refused": LL.FlashcardV2.topUpCardMintInvalid(),
    "other-mint": LL.FlashcardV2.topUpOtherMint({
      mint: isolatedMintName(otherMint ?? ""),
    }),
    "no-pin": LL.FlashcardV2.holder3xNoPin(),
  }[reason])

/**
 * The first mint other than `mint` that holds an unfinished top-up (not yet
 * loaded) or a tidy still owed of the card `pubkey`, if any (ENG-787).
 */
export const otherMintOf = ({
  topUps,
  tidies,
  pubkey,
  mint,
}: {
  topUps: readonly TopUpRecord[]
  tidies: readonly TidyRecord[]
  pubkey: string
  mint: string
}): string | undefined => {
  const key = pubkey.toLowerCase()
  const unfinished = [
    ...topUps.filter((r) => r.cardPubkey === key && r.state !== "loaded"),
    ...tidies.filter((r) => r.cardPubkey === key && tidyOwed(r)),
  ]
  return unfinished.find((r) => !sameMint(r.mintUrl, mint))?.mintUrl
}

const mintFailure = (err: unknown, LL: LLType): string => {
  if (!(err instanceof TopUpError)) return LL.FlashcardV2.topUpFailed()
  if (err.reason === "expired") return LL.FlashcardV2.topUpMintExpired()
  if (err.reason === "dleq" || err.reason === "mint-mismatch" || err.reason === "restore")
    return LL.FlashcardV2.topUpMintRefused()
  // Not "your top-up is saved": it is not.
  if (err.reason === "not-found") return LL.FlashcardV2.topUpGone()
  // Minted to this phone (`held`): the card's key changed first.
  if (err.reason === "load-key-changed") return LL.FlashcardV2.holder3xKeyChanged()
  return LL.FlashcardV2.topUpFailed()
}

/**
 * A load the engine or the mint stopped before the card was written to:
 * never "no card found", which would send the user tapping a card the phone
 * never reached. A card without the room says how many spent slots are still
 * owed at the mint (the reclaim that ran in the same tap, `err.reclaim`):
 * they are the room the next load tap may free.
 */
const loadFailure = (err: TopUpError, LL: LLType): string => {
  switch (err.reason) {
    case "slots": {
      const settling = err.reclaim?.settling ?? 0
      const noRoom = LL.FlashcardV2.topUpNoRoomOnCard()
      return settling > 0
        ? `${noRoom} ${LL.FlashcardV2.topUpSlotsSettling({ count: settling })}`
        : noRoom
    }
    case "mint-unreachable":
      return LL.FlashcardV2.topUpMintUnreachable()
    case "not-found":
      return LL.FlashcardV2.topUpGone()
    case "not-owner":
      return LL.FlashcardV2.topUpNotOwner()
    case "needs-update":
      return LL.FlashcardV2.needsUpdateBody()
    default:
      return LL.FlashcardV2.topUpFailed()
  }
}

/**
 * What a PIN tap that failed means (a check before paying, or a load): a
 * different card, a card that needs an update, a wrong PIN with the tries
 * left, a PIN now blocked (2.0: the owner's phone unblocks it), or no card.
 */
const pinFailure = (err: unknown, LL: LLType): { message: string; final: boolean } => {
  // The card's last payment could not be settled first (ENG-820): nothing was written.
  if (err instanceof RelayUnsettledError) {
    return { message: LL.FlashcardV2.relayPending(), final: false }
  }
  if (err instanceof WrongCardError) {
    return { message: LL.FlashcardV2.wrongCard(), final: false }
  }
  if (err instanceof CardNeedsUpdateError) {
    return { message: LL.FlashcardV2.needsUpdateBody(), final: true }
  }
  if (err instanceof CardError) {
    const tries = triesLeft(err.sw)
    if (tries === 0 || err.sw === SW_PIN_BLOCKED) {
      return { message: LL.FlashcardV2.cardNowBlocked(), final: true }
    }
    if (tries !== undefined) {
      return { message: LL.FlashcardV2.wrongPin({ tries }), final: false }
    }
  }
  return { message: LL.FlashcardV2.cardNotFound(), final: false }
}

/**
 * A 3.x eCash Card's PIN refusal: a wrong PIN with the tries left, or a PIN
 * now blocked. A 3.x top-up always needs the PIN, also on the owner's phone,
 * so a blocked PIN ends it (`final`). Undefined for anything else.
 */
const holder3xPinFailure = (
  err: unknown,
  LL: LLType,
  pinOnly = false,
): { message: string; final: boolean } | undefined => {
  if (!(err instanceof CardError)) return undefined
  const tries = triesLeft(err.sw)
  // A card with no owner never blocks: 63CX counts the wrong tries in a row
  // and makes the next one wait (spec/APDU.md VERIFY_PIN, D195).
  if (pinOnly && tries !== undefined) {
    return { message: LL.FlashcardV2.pinOnlyWrongPin(), final: false }
  }
  if (tries === 0 || err.sw === SW_PIN_BLOCKED) {
    return { message: LL.FlashcardV2.holder3xPinBlocked(), final: true }
  }
  if (tries !== undefined) {
    return { message: LL.FlashcardV2.holder3xWrongPin({ tries }), final: false }
  }
  return undefined
}

/**
 * What a 3.x check tap (PIN, load key, room; before anything is quoted or
 * paid) that failed means. No money exists yet, so a different card gets the
 * plain "different card" line, not the load tap's.
 */
export const holder3xCheckFailure = (
  err: unknown,
  LL: LLType,
  pinOnly = false,
): { message: string; final: boolean } => {
  if (err instanceof RelayUnsettledError) {
    return { message: LL.FlashcardV2.relayPending(), final: false }
  }
  if (err instanceof WrongCardError) {
    return { message: LL.FlashcardV2.wrongCard(), final: false }
  }
  const pinRefused = holder3xPinFailure(err, LL, pinOnly)
  if (pinRefused) return pinRefused
  if (err instanceof TopUpError) {
    switch (err.reason) {
      case "mint-unreachable":
        return { message: LL.FlashcardV2.holder3xMintUnreachable(), final: false }
      case "slots":
        return { message: LL.FlashcardV2.holder3xCardFull(), final: true }
      case "limit":
        return { message: LL.FlashcardV2.holder3xDayLimit(), final: true }
      case "set-up-elsewhere":
        return { message: LL.FlashcardV2.pinOnlySetUpElsewhere(), final: true }
      default:
        return { message: LL.FlashcardV2.holder3xCantTake(), final: true }
    }
  }
  return { message: LL.FlashcardV2.cardNotFound(), final: false }
}

/**
 * What a 3.x load tap that failed means: the top-up is paid and minted, and
 * its record stays on this phone whatever happens here. `final` ends the
 * screen; `askPin` asks for the PIN again before the next tap.
 */
export const holder3xLoadFailure = (
  err: unknown,
  LL: LLType,
  pinOnly = false,
): { message: string; final?: boolean; askPin?: boolean } => {
  if (err instanceof RelayUnsettledError)
    return { message: LL.FlashcardV2.relayPending() }
  if (err instanceof WrongCardError)
    return { message: LL.FlashcardV2.holder3xWrongCard() }
  const pinRefused = holder3xPinFailure(err, LL, pinOnly)
  if (pinRefused) {
    return pinRefused.final ? pinRefused : { message: pinRefused.message, askPin: true }
  }
  if (err instanceof TopUpError) {
    switch (err.reason) {
      case "load-key-changed":
        return { message: LL.FlashcardV2.holder3xKeyChanged(), final: true }
      case "mint-unreachable":
        return { message: LL.FlashcardV2.holder3xMintUnreachable() }
      case "curve":
      case "dleq":
        return { message: LL.FlashcardV2.holder3xMintProof() }
      case "limit":
        return { message: LL.FlashcardV2.holder3xDayLimit() }
      case "slots":
        return { message: LL.FlashcardV2.topUpNoRoomOnCard() }
      case "readback":
        return { message: LL.FlashcardV2.holder3xNotFinished() }
      case "not-owner":
        return { message: LL.FlashcardV2.holder3xPinBody(), askPin: true }
      case "keyset-room":
        return { message: LL.FlashcardV2.holder3xCantTake() }
      default:
        return { message: loadFailure(err, LL) }
    }
  }
  // The tap was cut off mid-way: a lost tag, a timed-out session.
  return { message: LL.FlashcardV2.holder3xTapLost() }
}

/**
 * Whether a 3.x eCash Card can take a top-up. Its load always needs the PIN
 * (the owner's grant opens none on 3.x), so a blocked PIN refuses it on every
 * phone, and a card without a PIN takes none. A 3.x top-up is sat only.
 */
export const holder3xEligibility = (
  card: CashuCardState,
  {
    ownerSetupHere = false,
    ...opts
  }: Parameters<typeof topUpEligibility>[1] & {
    /**
     * This phone's setup record says the card was being set up with an
     * owner. With no owner on it, that set-up was cut between SET_CARD and
     * SET_OWNER: a mint and no limits. It is reset, never topped up.
     */
    ownerSetupHere?: boolean
  },
): TopUpEligibility => {
  if (!card.hasOwner && ownerSetupHere) return { ok: false, reason: "not-set-up" }
  if (card.hasOwner && card.pinState === "blocked")
    return { ok: false, reason: "blocked" }
  if (card.hasOwner && card.pinState === "unset") return { ok: false, reason: "no-pin" }
  // No owner: a PIN-only card (spec/APDU.md "A holder with no phone").
  if (!card.hasOwner && card.pinState !== "set")
    return { ok: false, reason: "not-set-up" }
  const legacy = topUpEligibility(card, { ...opts, pinOnly: !card.hasOwner })
  if (!legacy.ok) return legacy
  if (legacy.unit === "usd") return { ok: false, reason: "mixed" }
  return { ...legacy, unit: "sat" }
}

const NO_COMMITMENTS: { slots: number; units: CardUnit[] } = { slots: 0, units: [] }
const NO_RECLAIM: ReclaimPlan = { reclaimable: 0, settling: 0 }

type Step =
  | { name: "loading" }
  | { name: "refused"; message: string }
  | { name: "amount" }
  /** "check": prove the PIN before paying; "load": a resumed load, PIN then tap. */
  | { name: "pin"; purpose: "check" | "load"; record?: TopUpRecord }
  | { name: "confirm"; record: TopUpRecord; fee?: number }
  | { name: "working"; record: TopUpRecord; message: string; canLeave?: boolean }
  | { name: "load"; record: TopUpRecord }
  /** `reclaim`: what the load tap's reclaim of spent slots found; none on a resume of a loaded top-up. */
  | { name: "done"; record: TopUpRecord; reclaim?: ReclaimResult }

/**
 * Top up a Cashu card from the Cash wallet (ENG-616 PR 2).
 *
 * The app quotes at the card's own mint (ENG-787), the Cash wallet pays the
 * mint's invoice, the app mints outputs locked to this card, and one tap
 * writes them on. Every step is saved before it runs (`cashu-card-topup`), so
 * leaving at any point loses nothing: the card's screen offers to finish.
 *
 * On a card this phone owns, the load tap opens with the owner's grant
 * (ALLOW_LOAD) and asks for no PIN (card protocol 2.0). On a card with a PIN
 * that another phone owns, the PIN is checked with a tap BEFORE anything is
 * paid: a wrong PIN found at the load tap instead would cost tries on value
 * already paid for. The PIN lives in this screen's state only.
 */
export const FlashcardV2TopUpScreen = () => <CardTopUp />

/**
 * One flow for both card lines. A 2.x card is as before. A 3.1 or 3.2 eCash
 * Card (`holder3x`, generation 3) asks for its PIN first, on every phone: the
 * check tap proves it and reads the card's load key and room, then the
 * amount, the payment, and the load tap under the same PIN. The PIN lives in
 * this screen's state only, so it is asked again once the screen is left.
 */
// eslint-disable-next-line max-lines-per-function
const CardTopUp = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { params } = useRoute<RouteProp<RootStackParamList, "FlashcardV2TopUp">>()
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { cashuCardUsdEnabled } = useFeatureFlags()
  const { cashuCard } = useFlashcard()
  // The card's own mint (ENG-787), fixed for the screen's life: every quote,
  // payment and mint call goes there. None when the record's mint cannot be
  // used: the screen then refuses (`mint-refused`) before asking anything.
  const [cardMint] = useState(() =>
    cashuCard ? mintOfCardOrUndefined(cashuCard.record) : undefined,
  )
  // The mint the screen's deps quote, pay, mint and load at: the card's own
  // for a new top-up, and a resumed record's own mint once it is read, so a
  // top-up paid at another mint (before ENG-787, say) is finished where it
  // was paid.
  const [screenMint, setScreenMint] = useState(() => cardMint ?? cardMintUrl())
  // The card said to keep holding it, during the tap now running.
  const [keepHolding, setKeepHolding] = useState(false)
  const { deps, feeFor, checkPin, checkCard3, load, reclaimPlanFor } = useCardTopUp(
    screenMint,
    { onWait: () => setKeepHolding(true) },
  )
  const holder3x = cashuCard?.major === 3
  // This phone's own setup record for the card: a card it set up with its PIN
  // alone is checked against the load key it read back then.
  const setup = useAppSelector((state) =>
    cashuCard ? currentSetup(state.flashcardV2.setups?.[cashuCard.pubkey]) : undefined,
  )
  const ownerSetupHere =
    setup !== undefined &&
    setup.intent.cardPubkey === cashuCard?.pubkey &&
    !setup.intent.pinOnly
  // A card with a PIN and no owner this phone has no record of, while this
  // phone set up another card with its PIN alone: that card, reset and set up
  // again by someone else, reads just like this one.
  const otherCardNotice = useAppSelector(
    (state) =>
      cashuCard !== undefined &&
      cashuCard.major === 3 &&
      !cashuCard.hasOwner &&
      cashuCard.pinState === "set" &&
      !state.flashcardV2.setups?.[cashuCard.pubkey] &&
      pinOnlySetUpOfAnother(state.flashcardV2.setups, cashuCard.pubkey),
  )
  // What the 3.x check tap read under the PIN: the load key and the room.
  // Bound to the card it was read from (`cardPubkey`).
  const [holderCheck, setHolderCheck] = useState<Holder3xCheck & { cardPubkey: string }>()
  // The record a resume read, once the screen's deps are at its mint.
  const [resumed, setResumed] = useState<TopUpRecord>()
  const resumeRan = useRef(false)
  const { convertMoneyAmount } = usePriceConversion()
  const isAuthed = useIsAuthed()
  const { data } = useHomeAuthedQuery({ skip: !isAuthed, fetchPolicy: "cache-first" })
  const cashWallet = getCashWallet(data?.me?.defaultAccount?.wallets)

  // What the card's unfinished top-ups already hold of it: slots and unit.
  // Read once for a new top-up; prepareTopUp checks them again, from the
  // store, before anything is quoted.
  const [commitments, setCommitments] = useState(NO_COMMITMENTS)
  // Whether that read has settled, whatever it found: the amount field waits
  // for it.
  const [commitmentsRead, setCommitmentsRead] = useState(false)
  // The spent slots the load tap will free (ENG-631): room for a new top-up,
  // once the mint has said every one of them is settled. The amount field
  // waits for the mint's answer the same way: on a card with no empty slot
  // the room is 0 until then, and a field shown before it would refuse every
  // amount, then change its mind a round-trip later.
  const [reclaim, setReclaim] = useState<ReclaimPlan>(NO_RECLAIM)
  // Whether that plan has settled: answered, refused, or never asked for.
  const [reclaimRead, setReclaimRead] = useState(false)
  // A mint other than the card's holding an unfinished top-up or tidy of it.
  const [otherMint, setOtherMint] = useState<string>()
  const eligibility = cashuCard
    ? (holder3x ? holder3xEligibility : topUpEligibility)(cashuCard, {
        unfinishedUnits: commitments.units,
        usdEnabled: cashuCardUsdEnabled,
        ownerSetupHere,
        otherMint,
      })
    : undefined
  const refusalOf = (
    reason: Exclude<TopUpEligibility, { ok: true }>["reason"],
    elsewhere = otherMint,
  ) =>
    // A 3.x top-up always needs the PIN: a blocked one ends it on every phone.
    holder3x && reason === "blocked"
      ? LL.FlashcardV2.holder3xPinBlocked()
      : refusal(reason, LL, { otherMint: elsewhere })
  const resumeId = params?.topUpId
  const [step, setStep] = useState<Step>(() => {
    if (resumeId) return { name: "loading" }
    if (eligibility && !eligibility.ok) {
      return { name: "refused", message: refusalOf(eligibility.reason) }
    }
    // A 3.x top-up proves the PIN first, before any amount.
    if (holder3x) return { name: "pin", purpose: "check" }
    return { name: "amount" }
  })
  const [unit, setUnit] = useState<CardUnit>(
    eligibility?.ok && eligibility.unit !== "choose"
      ? eligibility.unit
      : params?.suggestedAmount?.currency === WalletCurrency.Usd
      ? "usd"
      : "sat",
  )
  const [amount, setAmount] = useState<MoneyAmount<WalletOrDisplayCurrency> | undefined>(
    () => (resumeId ? undefined : params?.suggestedAmount),
  )
  // An empty card with USD on offers a choice of unit above the amount.
  const offersUnitChoice = Boolean(
    eligibility?.ok && eligibility.unit === "choose" && cashuCardUsdEnabled,
  )
  const [pinEntry, setPinEntry] = useState("")
  // A PIN this session proved on the card; never stored.
  const [pin, setPin] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const stepRef = useRef(step)
  stepRef.current = step
  // Set once the screen is on its way out: a quote that arrives after that
  // is dropped, not left behind.
  const leftRef = useRef(false)
  useEffect(() => {
    leftRef.current = false
    return () => {
      leftRef.current = true
    }
  }, [])

  // iOS has no live regions: an error is read out as it appears.
  useEffect(() => {
    if (error && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(error)
  }, [error])

  useEffect(() => {
    if (!cashuCard) navigation.goBack()
  }, [cashuCard, navigation])

  // A new top-up: what the card's unfinished ones hold of it. One whose unit
  // differs refuses this one; their slots are not free.
  useEffect(() => {
    if (resumeId || !cashuCard) return undefined
    let live = true
    // A store without tidies to read (or one that cannot read them) holds
    // none back here; prepareTopUp reads the store again.
    const tidies = Promise.resolve()
      .then(() => deps.store.tidies.list())
      .catch((): TidyRecord[] => [])
    const read = Promise.all([deps.store.list(), tidies]).then(
      ([records, tidyRecords]) => {
        const committed = cardCommitments(records, cashuCard.pubkey)
        const elsewhere = otherMintOf({
          topUps: records,
          tidies: tidyRecords ?? [],
          pubkey: cashuCard.pubkey,
          mint: deps.mint.url,
        })
        // Nothing held: nothing to change.
        if (
          !live ||
          (committed.slots === 0 && committed.units.length === 0 && !elsewhere)
        ) {
          return
        }
        setCommitments(committed)
        if (elsewhere) setOtherMint(elsewhere)
        const after = (holder3x ? holder3xEligibility : topUpEligibility)(cashuCard, {
          unfinishedUnits: committed.units,
          usdEnabled: cashuCardUsdEnabled,
          ownerSetupHere,
          otherMint: elsewhere,
        })
        if (!after.ok) {
          setStep((current) =>
            current.name === "amount" ||
            (holder3x && current.name === "pin" && current.purpose === "check")
              ? { name: "refused", message: refusalOf(after.reason, elsewhere) }
              : current,
          )
        } else if (after.unit !== "choose") {
          setUnit(after.unit)
        }
      },
      // Unreadable: prepareTopUp reads the store too, and refuses.
      () => undefined,
    )
    // Every arm settles it: something held, nothing held, or unreadable.
    read.finally(() => {
      if (live) setCommitmentsRead(true)
    })
    return () => {
      live = false
    }
    // Read once, for the card the screen opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Asked only at a mint the card can use: none to ask for a refused one.
  // A 3.x card's spent pieces lock to its load key, which the plan does not
  // know before the check tap: no spent place counts as room there.
  useReclaimPlan(
    resumeId || !cardMint || holder3x ? undefined : cashuCard,
    reclaimPlanFor,
    {
      onPlan: setReclaim,
      onSettled: () => setReclaimRead(true),
    },
  )

  // Leaving before any payment was sent drops the quote: nothing can land,
  // and the card's screen should not offer to finish it. A quote that was
  // ever sent for payment stays, even after a refusal: only the mint can say
  // it was not paid, once it has expired (`cancelTopUp`, `advanceTopUps`).
  useEffect(
    () =>
      navigation.addListener("beforeRemove", () => {
        leftRef.current = true
        const current = stepRef.current
        if (
          current.name === "confirm" &&
          current.record.state === "quoted" &&
          !current.record.payment.dispatched &&
          !current.record.payment.everDispatched
        ) {
          cancelTopUp(deps, current.record.id).catch(() => undefined)
        }
      }),
    [navigation, deps],
  )

  const walletCurrency = unit === "sat" ? WalletCurrency.Btc : WalletCurrency.Usd
  const unitName =
    unit === "sat" ? LL.FlashcardV2.topUpUnitSat() : LL.FlashcardV2.topUpUnitUsd()
  const cardAmount =
    amount && convertMoneyAmount ? convertMoneyAmount(amount, walletCurrency).amount : 0
  // Empty slots, plus the spent ones the load tap will free: a spent slot is
  // owed until it settles at the mint, and counts only once the mint has said
  // every spent slot on the card is settled (`reclaimPlan`). Those an
  // unfinished top-up will take are not free either.
  const reservedSlots = commitments.slots
  // A 3.x card: the empty places its check tap read, less the change room.
  const freeSlots = cashuCard
    ? holder3x
      ? Math.max(0, (holderCheck?.empty ?? 0) - HOLDER3X_CHANGE_ROOM - reservedSlots)
      : Math.max(0, cashuCard.empty + reclaim.reclaimable - reservedSlots)
    : 0
  const needed = cardAmount > 0 ? slotsNeeded(cardAmount) : 0
  const cost =
    cashWallet && convertMoneyAmount && cardAmount > 0
      ? convertMoneyAmount(
          { amount: cardAmount, currency: walletCurrency, currencyCode: walletCurrency },
          cashWallet.walletCurrency,
        ).amount
      : undefined
  // The development pay stub (ENG-634) skips the payment, so the Cash balance
  // does not limit it; a release build has no stub and always checks. Judged
  // against the mint this screen quotes at (`deps.mint`), as `pay` judges it.
  const amountProblemKind = topUpAmountProblem({
    amount: cardAmount,
    needed,
    freeSlots,
    cost,
    balance: cashWallet?.balance,
    payStubbed: stubbedPayOutcome(deps.mint.url) !== undefined,
  })
  const amountProblem =
    amountProblemKind &&
    amountProblemText(LL, amountProblemKind, { unit, needed, free: freeSlots })

  const asksForPin =
    cashuCard !== undefined && (holder3x || asksForPinBeforePaying(cashuCard))

  const readyToLoad = (record: TopUpRecord) => {
    setError(undefined)
    if (asksForPin && !pin) {
      setStep({ name: "pin", purpose: "load", record })
    } else {
      setStep({ name: "load", record })
    }
  }

  const mintUntilReady = async (record: TopUpRecord) => {
    setStep({ name: "working", record, message: LL.FlashcardV2.topUpMinting() })
    try {
      for (let attempt = 0; attempt < MINT_POLL_ATTEMPTS; attempt += 1) {
        const { record: after, status } = await mintTopUp(deps, record.id)
        if (status === "minted") {
          readyToLoad(after)
          return
        }
        await sleep(MINT_POLL_MS)
      }
      // The app keeps asking, and mints without the card, once this screen
      // is gone.
      nudgeTopUpMinter()
      setStep({
        name: "working",
        record,
        message: LL.FlashcardV2.topUpWaiting(),
        canLeave: true,
      })
    } catch (err) {
      const message =
        record.generation === 3 &&
        err instanceof TopUpError &&
        (err.reason === "dleq" || err.reason === "curve")
          ? LL.FlashcardV2.holder3xMintProof()
          : mintFailure(err, LL)
      setStep({ name: "working", record, message, canLeave: true })
    }
  }

  const prepare = async () => {
    if (!cashuCard || !cashWallet) return
    // A 3.x card's top-up is quoted only with what its check tap read in this
    // visit (`holderCheck`): without it the pieces would lock to P, and be lost.
    if (
      holder3x &&
      (!holderCheck ||
        holderCheck.cardPubkey.toLowerCase() !== cashuCard.pubkey.toLowerCase())
    ) {
      // None, or read from another card: the PIN and the check are asked again.
      setHolderCheck(undefined)
      setPin(undefined)
      setStep({ name: "pin", purpose: "check" })
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const record = await prepareTopUp(deps, {
        cardPubkey: cashuCard.pubkey,
        unit,
        amount: cardAmount,
        walletId: cashWallet.id,
        // A 2.x card never passes `holder3x`.
        ...(holder3x && holderCheck
          ? {
              holder3x: {
                loadKey: holderCheck.loadKey,
                dailyLimit: holderCheck.dailyLimit,
                loadsLeft: holderCheck.loadsLeft,
              },
            }
          : {}),
        card: {
          hasOwner: cashuCard.hasOwner,
          major: cashuCard.major,
          empty: holderCheck ? holderCheck.empty : cashuCard.empty,
          reclaimable: reclaim.reclaimable,
          // The pieces it holds as last read: the top-up fills their gaps.
          pieces: cashuCard.pieces,
          // The unit of the card's own value; an empty card has none.
          unit:
            eligibility?.ok && eligibility.unit !== "choose" && !eligibility.committed
              ? eligibility.unit
              : undefined,
        },
      })
      if (leftRef.current) {
        // The screen was left while the mint answered: nothing was sent.
        cancelTopUp(deps, record.id).catch(() => undefined)
        return
      }
      const fee = await feeFor(record)
      setStep({ name: "confirm", record, fee })
    } catch (err) {
      // No record exists yet, so nothing was saved or paid.
      if (holder3x && err instanceof TopUpError && err.reason === "slots") {
        setError(LL.FlashcardV2.holder3xCardFull())
      } else if (holder3x && err instanceof TopUpError && err.reason === "limit") {
        setError(LL.FlashcardV2.holder3xDayLimit())
      } else if (err instanceof TopUpError && err.reason === "slots") {
        setError(LL.FlashcardV2.topUpNoRoom({ needed, free: freeSlots }))
      } else if (err instanceof TopUpError && err.reason === "unit") {
        setError(LL.FlashcardV2.topUpCantUnfinishedUnit())
      } else if (err instanceof TopUpError && err.reason === "owner-unset") {
        setError(LL.FlashcardV2.topUpCantNotSetUp())
      } else {
        setError(LL.FlashcardV2.topUpPrepareFailed())
      }
      setStep({ name: "amount" })
    } finally {
      setBusy(false)
    }
  }

  const continueFromAmount = () => {
    if (!cashuCard || cardAmount <= 0 || amountProblem) return
    // A 3.x card's PIN was proved before the amount.
    if (asksForPin && !(holder3x && pin && holderCheck)) {
      setError(undefined)
      setStep({ name: "pin", purpose: "check" })
      return
    }
    prepare()
  }

  const pay = async (record: TopUpRecord, fee?: number) => {
    setError(undefined)
    setStep({ name: "working", record, message: LL.FlashcardV2.topUpPaying() })
    let paid
    try {
      paid = await payTopUp(deps, record.id)
    } catch {
      // Thrown before the payment went out, or after: the saved record says
      // which (an unreadable one says nothing, so the answer is unknown). One
      // gone from the store was dropped as expired.
      const saved = await deps.store.get(record.id).then(
        (found) => found ?? null,
        () => undefined,
      )
      if (saved === null) {
        setStep({ name: "refused", message: LL.FlashcardV2.topUpInvoiceExpired() })
        return
      }
      setStep({ name: "confirm", record: saved ?? record, fee })
      const neverSent =
        saved && !saved.payment.everDispatched && !saved.payment.dispatched
      setError(
        neverSent
          ? LL.FlashcardV2.topUpPrepareFailed()
          : LL.FlashcardV2.topUpPaymentUnknown(),
      )
      return
    }
    const { record: after, result } = paid
    switch (result.status) {
      case "paid":
      case "pending":
        nudgeTopUpMinter()
        await mintUntilReady(after)
        return
      case "expired":
        // Not sent. The record stays until the mint says whether an earlier
        // dispatch landed; the card's screen shows it meanwhile.
        setStep({ name: "refused", message: LL.FlashcardV2.topUpInvoiceExpired() })
        return
      case "failed":
        // Refused before it ran: nothing left the wallet.
        setStep({ name: "confirm", record: after, fee })
        setError(LL.FlashcardV2.topUpPaymentFailed())
        return
      case "unknown":
        // May still land: the app watches the mint for it from here.
        nudgeTopUpMinter()
        setStep({ name: "confirm", record: after, fee })
        setError(LL.FlashcardV2.topUpPaymentUnknown())
    }
  }

  const loadCard = async (record: TopUpRecord, pinToUse?: string) => {
    if (!cashuCard) return
    setBusy(true)
    setError(undefined)
    setKeepHolding(false)
    try {
      const { record: done, reclaim: freed } = await load(record, cashuCard, pinToUse)
      if (done.state !== "loaded") {
        // Part of it is being spent at the mint right now: a later load
        // asks the mint again.
        setStep({ name: "refused", message: LL.FlashcardV2.topUpHeld() })
        return
      }
      const message = LL.FlashcardV2.topUpLoaded({
        amount: formatUnitAmount(done.amount, done.unit, LL),
      })
      AccessibilityInfo.announceForAccessibility(message)
      setStep({ name: "done", record: done, reclaim: freed })
    } catch (err) {
      if (err instanceof NfcError.UserCancel) return
      if (record.generation === 3) {
        // The record stays saved whatever this says: "Finish top-up" on the
        // card's screen brings it back.
        const failure = holder3xLoadFailure(err, LL, !cashuCard?.hasOwner)
        if (failure.final) {
          setStep({ name: "refused", message: failure.message })
          return
        }
        if (failure.askPin || !pinToUse) {
          setPin(undefined)
          setPinEntry("")
          setStep({ name: "pin", purpose: "load", record })
        } else {
          // The PIN stands: the next tap needs only the card.
          setStep({ name: "load", record })
        }
        setError(failure.message)
        return
      }
      if (
        err instanceof TopUpError &&
        err.reason === "not-owner" &&
        cashuCard.pinState === "set"
      ) {
        // The card took no grant from this phone: it wants its PIN, asked for
        // here and sent in the next tap. Nothing was written.
        setPin(undefined)
        setPinEntry("")
        setStep({ name: "pin", purpose: "load", record })
        setError(loadFailure(err, LL))
        return
      }
      if (err instanceof TopUpError) {
        setError(loadFailure(err, LL))
        return
      }
      const failure = pinFailure(err, LL)
      if (failure.final) {
        setStep({ name: "refused", message: failure.message })
        return
      }
      if (err instanceof CardError && triesLeft(err.sw) !== undefined) {
        // The PIN is wrong (it changed since it was checked): ask again.
        setPin(undefined)
        setPinEntry("")
        setStep({ name: "pin", purpose: "load", record })
      }
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  const submitPin = async () => {
    if (!cashuCard || !isValidCardPin(pinEntry) || step.name !== "pin") return
    const entered = pinEntry
    setPinEntry("")
    if (step.purpose === "load" && step.record) {
      setPin(entered)
      await loadCard(step.record, entered)
      return
    }
    setBusy(true)
    setError(undefined)
    setKeepHolding(false)
    if (holder3x) {
      try {
        const check = await checkCard3(
          cashuCard,
          entered,
          pinOnlySetUpLoadKey(setup, cashuCard.pubkey),
        )
        setHolderCheck({ ...check, cardPubkey: cashuCard.pubkey })
        setPin(entered)
        setStep({ name: "amount" })
      } catch (err) {
        if (err instanceof NfcError.UserCancel) return
        const failure = holder3xCheckFailure(err, LL, !cashuCard?.hasOwner)
        if (failure.final) setStep({ name: "refused", message: failure.message })
        else setError(failure.message)
      } finally {
        setBusy(false)
        setKeepHolding(false)
      }
      return
    }
    try {
      await checkPin(cashuCard, entered)
      setPin(entered)
    } catch (err) {
      setBusy(false)
      if (err instanceof NfcError.UserCancel) return
      const failure = pinFailure(err, LL)
      if (failure.final) setStep({ name: "refused", message: failure.message })
      else setError(failure.message)
      return
    }
    setBusy(false)
    await prepare()
  }

  // Resume a saved top-up where it stopped, at the mint it was quoted at
  // (`screenMint`), whatever the card's record names now (ENG-787).
  useEffect(() => {
    if (!resumeId) return
    ;(async () => {
      const record = await deps.store.get(resumeId)
      if (!record) {
        navigation.goBack()
        return
      }
      setScreenMint(record.mintUrl)
      setResumed(record)
    })().catch(() => setStep({ name: "refused", message: LL.FlashcardV2.topUpFailed() }))
    // A resume runs once, for the record it was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeId])

  // Once the deps are at the resumed record's mint: on from where it stopped.
  useEffect(() => {
    if (!resumed || resumeRan.current || !sameMint(resumed.mintUrl, deps.mint.url)) return
    resumeRan.current = true
    const record = resumed
    ;(async () => {
      setUnit(record.unit)
      switch (record.state) {
        case "quoted": {
          const fee = await feeFor(record)
          setStep({ name: "confirm", record, fee })
          if (record.payment.dispatched) setError(LL.FlashcardV2.topUpPaymentUnknown())
          break
        }
        case "paid":
          await mintUntilReady(record)
          break
        case "minted":
          readyToLoad(record)
          break
        case "loaded":
          setStep({ name: "done", record })
          break
        case "held":
          // Minted to this phone: the card's key changed before the mint.
          setStep({ name: "refused", message: LL.FlashcardV2.holder3xKeyChanged() })
          break
      }
    })().catch(() => setStep({ name: "refused", message: LL.FlashcardV2.topUpFailed() }))
    // Runs once, when the deps first reach the record's mint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumed, deps])

  if (!cashuCard) return null

  const amountText = (record: TopUpRecord) =>
    formatUnitAmount(record.amount, record.unit, LL)

  const errorLine = (
    <View style={styles.status} testID="topup-status" accessibilityLiveRegion="polite">
      {keepHolding && busy && (
        <Text type="p2" style={styles.center} testID="topup-keep-holding">
          {LL.FlashcardV2.holder3xKeepHolding()}
        </Text>
      )}
      {error && (
        <Text type="p2" style={styles.error} testID="topup-error">
          {error}
        </Text>
      )}
    </View>
  )

  const body = (() => {
    switch (step.name) {
      case "loading":
        return <ActivityIndicator color={colors.primary} />
      case "refused":
        return (
          <>
            <Text type="p1" style={styles.center} testID="topup-refused">
              {step.message}
            </Text>
            <PrimaryBtn
              label={LL.FlashcardV2.topUpDone()}
              onPress={() => navigation.goBack()}
              testID="topup-close"
            />
          </>
        )
      case "amount":
        return (
          <TopUpAmount
            {...{ offersUnitChoice, unit, setUnit, setAmount, eligibility, unitName }}
            {...{ commitmentsRead, reclaimRead, convertMoneyAmount, amount }}
            {...{ walletCurrency, cashWallet, needed, amountProblem, amountProblemKind }}
            {...{ reclaim, freeSlots, reservedSlots, errorLine, cardAmount, busy }}
            pinState={cashuCard.pinState}
            onNext={continueFromAmount}
          />
        )
      case "pin":
        return (
          <TopUpPin
            body={holder3x ? LL.FlashcardV2.holder3xPinBody() : undefined}
            notice={
              otherCardNotice && step.purpose === "check"
                ? LL.FlashcardV2.topUpOtherCardNotice()
                : undefined
            }
            loadsAmount={
              step.purpose === "check" || !step.record
                ? undefined
                : amountText(step.record)
            }
            pinEntry={pinEntry}
            setPinEntry={setPinEntry}
            clearError={() => setError(undefined)}
            errorLine={errorLine}
            busy={busy}
            onSubmit={submitPin}
          />
        )
      case "confirm":
        return (
          <TopUpConfirm
            record={step.record}
            fee={step.fee}
            feeCurrency={cashWallet?.walletCurrency ?? WalletCurrency.Usd}
            errorLine={errorLine}
            onPay={() => pay(step.record, step.fee)}
            onCancel={() => navigation.goBack()}
          />
        )
      case "working":
        return (
          <>
            {!step.canLeave && <ActivityIndicator color={colors.primary} />}
            <Text type="p1" style={styles.center} testID="topup-working">
              {step.message}
            </Text>
            {step.canLeave && (
              <>
                <PrimaryBtn
                  label={LL.FlashcardV2.topUpRetry()}
                  onPress={() => mintUntilReady(step.record)}
                />
                <PrimaryBtn
                  type="outline"
                  label={LL.FlashcardV2.topUpDone()}
                  onPress={() => navigation.goBack()}
                />
              </>
            )}
          </>
        )
      case "load":
        return (
          <>
            <Text type="p1" style={styles.center} testID="topup-tap">
              {LL.FlashcardV2.topUpTapToLoad({ amount: amountText(step.record) })}
            </Text>
            {errorLine}
            <PrimaryBtn
              label={LL.FlashcardV2.topUpLoad()}
              loading={busy}
              disabled={busy}
              onPress={() => loadCard(step.record, pin)}
              testID="topup-load"
            />
          </>
        )
      case "done":
        return (
          <>
            <Text type="p1" style={styles.center} testID="topup-done">
              {LL.FlashcardV2.topUpLoaded({ amount: amountText(step.record) })}
            </Text>
            {step.reclaim && <ReclaimNotes reclaim={step.reclaim} />}
            <PrimaryBtn
              label={LL.FlashcardV2.topUpDone()}
              onPress={() => navigation.goBack()}
              testID="topup-close"
            />
          </>
        )
    }
  })()

  return (
    <Screen preset="scroll" backgroundColor={colors.background}>
      <View style={styles.content}>{body}</View>
    </Screen>
  )
}

/** The amount step: the unit, the amount, the room it takes, and the wallet it is paid from. */
const TopUpAmount: React.FC<{
  offersUnitChoice: boolean
  unit: CardUnit
  setUnit: (unit: CardUnit) => void
  setAmount: (amount: MoneyAmount<WalletOrDisplayCurrency> | undefined) => void
  eligibility?: TopUpEligibility
  unitName: string
  commitmentsRead: boolean
  reclaimRead: boolean
  convertMoneyAmount: ReturnType<typeof usePriceConversion>["convertMoneyAmount"]
  amount?: MoneyAmount<WalletOrDisplayCurrency>
  walletCurrency: WalletCurrency
  cashWallet: ReturnType<typeof getCashWallet>
  needed: number
  amountProblem?: string | false
  amountProblemKind?: TopUpAmountProblem
  reclaim: ReclaimPlan
  freeSlots: number
  reservedSlots: number
  pinState: CashuCardState["pinState"]
  errorLine: React.ReactNode
  cardAmount: number
  busy: boolean
  onNext: () => void
}> = ({
  offersUnitChoice,
  unit,
  setUnit,
  setAmount,
  eligibility,
  unitName,
  commitmentsRead,
  reclaimRead,
  convertMoneyAmount,
  amount,
  walletCurrency,
  cashWallet,
  needed,
  amountProblem,
  amountProblemKind,
  reclaim,
  freeSlots,
  reservedSlots,
  pinState,
  errorLine,
  cardAmount,
  busy,
  onNext,
}) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { formatMoneyAmount } = useDisplayCurrency()
  return (
    <>
      {offersUnitChoice ? (
        <View style={styles.units} accessibilityRole="radiogroup">
          {(["sat", "usd"] as const).map((option) => (
            <TouchableOpacity
              key={option}
              testID={`topup-unit-${option}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: unit === option }}
              style={[styles.unit, unit === option && styles.unitSelected]}
              onPress={() => {
                setUnit(option)
                setAmount(undefined)
              }}
            >
              <Text type="p2">
                {option === "sat"
                  ? LL.FlashcardV2.topUpUnitSat()
                  : LL.FlashcardV2.topUpUnitUsd()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        eligibility?.ok &&
        eligibility.unit !== "choose" && (
          <Text type="caption" style={styles.center} testID="topup-unit-fixed">
            {eligibility.committed
              ? LL.FlashcardV2.topUpUnitCommitted({ unit: unitName })
              : LL.FlashcardV2.topUpUnitFixed({ unit: unitName })}
          </Text>
        )
      )}
      {/* The field waits for the unfinished top-ups to be read: one can
                refuse this top-up or fix its unit, and initiallyOpen is read
                only as the field mounts. It mounts once, so a keypad opened
                from it is never taken down by the read. It waits for the
                reclaim plan too: the room it checks amounts against is not
                known until the mint has answered. That answer comes over the
                network, so the wait is shown, not left as a gap. */}
      {!(commitmentsRead && reclaimRead) && (
        <ActivityIndicator color={colors.primary} testID="topup-amount-loading" />
      )}
      {convertMoneyAmount && commitmentsRead && reclaimRead && (
        <AmountInput
          unitOfAccountAmount={amount}
          walletCurrency={walletCurrency}
          // Paid from the Cash wallet whatever the card's unit, so the
          // keypad shows that wallet's balance.
          balanceWalletCurrency={cashWallet?.walletCurrency ?? WalletCurrency.Usd}
          setAmount={setAmount}
          convertMoneyAmount={convertMoneyAmount}
          // A top-up's first job is its amount: the keypad opens by
          // itself, unless the card offers a choice of unit first.
          initiallyOpen={!amount && !offersUnitChoice}
        />
      )}
      {needed > 0 && !amountProblem && (
        <Text type="caption" style={styles.center} testID="topup-slots">
          {reclaim.reclaimable > 0
            ? LL.FlashcardV2.topUpSlotsReclaim({
                needed,
                free: freeSlots,
                reclaim: reclaim.reclaimable,
              })
            : LL.FlashcardV2.topUpSlots({ needed, free: freeSlots })}
        </Text>
      )}
      {reservedSlots > 0 && (
        <Text type="caption" style={styles.center} testID="topup-slots-reserved">
          {LL.FlashcardV2.topUpSlotsReserved({ reserved: reservedSlots })}
        </Text>
      )}
      {amountProblem && (
        // One testID per reason: the e2e flows tell no room from no balance.
        <Text
          type="p2"
          style={styles.error}
          testID={`topup-amount-problem-${amountProblemKind}`}
        >
          {amountProblem}
        </Text>
      )}
      <View style={styles.wallet}>
        <Text type="p2">{LL.FlashcardV2.topUpPaidFrom()}</Text>
        {cashWallet && (
          <Text type="caption" testID="topup-balance">
            {LL.FlashcardV2.topUpCashBalance({
              balance: formatMoneyAmount({
                moneyAmount: toWalletAmount({
                  amount: cashWallet.balance ?? undefined,
                  currency: cashWallet.walletCurrency,
                }),
              }),
            })}
          </Text>
        )}
      </View>
      {pinState === "unset" && (
        <Text type="caption" style={styles.warning} testID="topup-no-pin">
          {LL.FlashcardV2.topUpNoPinWarning()}
        </Text>
      )}
      {errorLine}
      <PrimaryBtn
        label={LL.FlashcardV2.next()}
        disabled={cardAmount <= 0 || Boolean(amountProblem) || !cashWallet || busy}
        loading={busy}
        onPress={onNext}
        testID="topup-next"
      />
    </>
  )
}

/**
 * A new top-up: which of the card's spent slots the load tap will free, asked
 * of the mint once, off the card, for the card the screen opened on (none on
 * a resume: its amount is set). The tap asks again before it runs. An
 * unanswered mint counts no spent slot as room.
 *
 * `onSettled` fires once the plan is known, whichever way: at once when
 * there is nothing to ask about, or when the mint has answered or refused.
 */
const useReclaimPlan = (
  card: Pick<CashuCardState, "pubkey" | "spentSlots"> | undefined,
  planFor: (card: Pick<CashuCardState, "pubkey" | "spentSlots">) => Promise<ReclaimPlan>,
  { onPlan, onSettled }: { onPlan: (plan: ReclaimPlan) => void; onSettled: () => void },
) => {
  useEffect(() => {
    if (!card?.spentSlots?.length) {
      onSettled()
      return undefined
    }
    let live = true
    planFor(card)
      .then(
        (plan) => live && onPlan(plan),
        () => undefined,
      )
      .finally(() => {
        if (live) onSettled()
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}

/**
 * What the load tap's reclaim did: the spent slots it freed, and those still
 * owed at the mint. The load went through, so the settling note is a note
 * (`topUpSettlingNote`), not the "try again later" the `slots` refusal ends
 * with (`topUpSlotsSettling`): there is nothing here to try again.
 */
const ReclaimNotes = ({ reclaim }: { reclaim: ReclaimResult }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  return (
    <>
      {reclaim.cleared > 0 && (
        <Text type="caption" style={styles.center} testID="topup-reclaimed">
          {LL.FlashcardV2.topUpReclaimed({ count: reclaim.cleared })}
        </Text>
      )}
      {reclaim.settling > 0 && (
        <Text type="caption" style={styles.center} testID="topup-settling">
          {LL.FlashcardV2.topUpSettlingNote({ count: reclaim.settling })}
        </Text>
      )}
    </>
  )
}

/**
 * The PIN step: checked before anything is paid (`loadsAmount` undefined), or
 * asked for the load tap that writes `loadsAmount` on the card.
 */
const TopUpPin: React.FC<{
  /** The check step's line in place of `topUpPinBody` (a 3.x card's). */
  body?: string
  /** A plain line above the title, on the check step only. */
  notice?: string
  loadsAmount?: string
  pinEntry: string
  setPinEntry: React.Dispatch<React.SetStateAction<string>>
  clearError: () => void
  errorLine: React.ReactNode
  busy: boolean
  onSubmit: () => void
}> = ({
  body,
  notice,
  loadsAmount,
  pinEntry,
  setPinEntry,
  clearError,
  errorLine,
  busy,
  onSubmit,
}) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  return (
    <>
      {notice !== undefined && (
        <Text type="caption" style={styles.center} testID="topup-other-card-notice">
          {notice}
        </Text>
      )}
      <Text type="h02" accessibilityRole="header" style={styles.center}>
        {LL.FlashcardV2.topUpPinTitle()}
      </Text>
      <Text type="caption" style={styles.center}>
        {loadsAmount === undefined
          ? body ?? LL.FlashcardV2.topUpPinBody()
          : LL.FlashcardV2.topUpTapToLoad({ amount: loadsAmount })}
      </Text>
      <Text
        type="h01"
        style={styles.dots}
        testID="topup-pin-entry"
        accessibilityLabel={LL.FlashcardV2.pinEntered({ count: pinEntry.length })}
      >
        {"●".repeat(pinEntry.length)}
        <Text type="h01" style={styles.empty}>
          {"○".repeat(Math.max(0, 4 - pinEntry.length))}
        </Text>
      </Text>
      {errorLine}
      <PinPad
        onDigit={(digit) => {
          clearError()
          setPinEntry((e) => (e.length < PIN_MAX_LENGTH ? e + digit : e))
        }}
        onBackspace={() => setPinEntry((e) => e.slice(0, -1))}
        onClear={() => setPinEntry("")}
      />
      <PrimaryBtn
        label={
          loadsAmount === undefined
            ? LL.FlashcardV2.topUpCheckPin()
            : LL.FlashcardV2.topUpLoad()
        }
        disabled={!isValidCardPin(pinEntry) || busy}
        loading={busy}
        onPress={onSubmit}
        testID="topup-pin-submit"
      />
    </>
  )
}

/**
 * The confirm step: what the payment loads, onto which card, at what fee,
 * from the Cash wallet; and, once, where it matters (ENG-787), that a mint
 * Flash doesn't run backs what it buys, and (ENG-831) that Flash tills don't
 * take a card at that mint yet.
 */
const TopUpConfirm: React.FC<{
  record: TopUpRecord
  fee?: number
  feeCurrency: WalletCurrency
  errorLine: React.ReactNode
  onPay: () => void
  onCancel: () => void
}> = ({ record, fee, feeCurrency, errorLine, onPay, onCancel }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  const { formatMoneyAmount } = useDisplayCurrency()
  const feeText =
    fee === undefined
      ? "—"
      : fee === 0
      ? LL.FlashcardV2.topUpConfirmNoFee()
      : formatMoneyAmount({
          moneyAmount: toWalletAmount({ amount: fee, currency: feeCurrency }),
        })
  return (
    <>
      <Text type="h02" accessibilityRole="header" style={styles.center}>
        {LL.FlashcardV2.topUpConfirmTitle()}
      </Text>
      <WalletSection style={styles.rows}>
        <Row
          label={LL.FlashcardV2.topUpConfirmLoad()}
          value={formatUnitAmount(record.amount, record.unit, LL)}
          testID="topup-confirm-amount"
        />
        <Row
          label={LL.FlashcardV2.topUpConfirmCard()}
          value={shortPubkey(record.cardPubkey)}
        />
        <Row
          label={LL.FlashcardV2.topUpConfirmFee()}
          testID="topup-confirm-fee"
          value={feeText}
        />
      </WalletSection>
      <Text type="caption" style={styles.center}>
        {LL.FlashcardV2.topUpPaidFrom()}
      </Text>
      {!sameMint(record.mintUrl, CASHU_MINT_URL) && (
        <Text type="caption" style={styles.center} testID="topup-mint-notice">
          {LL.FlashcardV2.mintNotice({ mint: isolatedMintName(record.mintUrl) })}
        </Text>
      )}
      {/* Remove when ENG-788 ships: Flash tills take forge cards only today. */}
      {!isForgeMint(record.mintUrl) && (
        <Text type="caption" style={styles.center} testID="topup-till-note">
          {LL.FlashcardV2.topUpTillNote({ mint: isolatedMintName(record.mintUrl) })}
        </Text>
      )}
      {errorLine}
      <PrimaryBtn
        label={
          record.payment.dispatched
            ? LL.FlashcardV2.topUpRetry()
            : LL.FlashcardV2.topUpPay()
        }
        onPress={onPay}
        testID="topup-pay"
      />
      {!record.payment.dispatched && (
        <PrimaryBtn
          type="outline"
          label={LL.FlashcardV2.topUpCancel()}
          onPress={onCancel}
        />
      )}
    </>
  )
}

const Row = ({
  label,
  value,
  testID,
}: {
  label: string
  value: string
  testID?: string
}) => {
  const styles = useStyles()
  return (
    <View style={styles.row}>
      <Text type="p2">{label}</Text>
      <Text type="p2" bold testID={testID}>
        {value}
      </Text>
    </View>
  )
}

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    content: {
      padding: 20,
      gap: 16,
    },
    center: {
      textAlign: "center",
    },
    units: {
      flexDirection: "row",
      justifyContent: "center",
      gap: 12,
    },
    unit: {
      minHeight: g.size.headerButton,
      paddingVertical: 8,
      paddingHorizontal: 20,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.grey4,
    },
    unitSelected: {
      borderColor: g.color.accent,
      backgroundColor: g.nameCard.pill.normal.fill,
    },
    wallet: {
      minHeight: g.size.rowHeight,
      backgroundColor: g.list.surface.fill,
      borderColor: g.list.surface.borderColor,
      borderRadius: g.list.surface.radius,
      paddingHorizontal: g.space.xl,
      paddingVertical: g.space.lg,
      alignItems: "center",
      gap: 4,
    },
    rows: {
      gap: 10,
    },
    row: {
      gap: g.space.sm,
      flexDirection: "row",
      justifyContent: "space-between",
    },
    dots: {
      letterSpacing: 6,
      marginVertical: 12,
      textAlign: "center",
    },
    empty: {
      color: colors.grey3,
    },
    status: {
      alignItems: "center",
      gap: 8,
    },
    error: {
      color: colors.error,
      textAlign: "center",
    },
    warning: {
      color: colors.grey2,
      textAlign: "center",
    },
  }
})
