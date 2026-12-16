import React, { useEffect, useRef, useState } from "react"
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from "react-native"
import { NfcError } from "react-native-nfc-manager"
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { Key } from "@app/components/amount-input-screen/number-pad-reducer"
import { CardHoldAction } from "@app/components/card"
import { Screen } from "@app/components/screen"
import {
  BitcoinCoin,
  CashCoin,
  PillButton,
  TwoWaySwitch,
} from "@app/components/style-guide"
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
import { useStyleGuide } from "@app/rne-theme/style-guide"
import {
  DisplayCurrency,
  MoneyAmount,
  WalletOrDisplayCurrency,
  toWalletAmount,
} from "@app/types/amounts"
import { appendAmountKey, digitKey } from "@app/utils/amount-keys"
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

import {
  EntryFocus,
  TopUpConfirmPanel,
  TopUpEntry,
  TopUpProgress,
} from "./flashcard-v2-topup-panels"
import { useTopUpHolds } from "./use-top-up-holds"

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

/** How long the done step stays before it returns to the card screen by itself. */
const DONE_RETURN_MS = 2500
/** The amount chips, in US dollars: each shows about as much in the display currency. */
const AMOUNT_CHIPS_USD = [5, 10, 20] as const
/**
 * Whole digits the amount keys take: room for any amount in any display
 * currency, so the top-up's own limits are what refuse a large one.
 */
const TYPED_WHOLE_DIGITS = 9

/** A chip's amount made round: to half its leading power of ten, in whole units. */
const roundChip = (value: number): number => {
  const step = Math.max(1, 10 ** Math.floor(Math.log10(value)) / 2)
  return Math.round(value / step) * step
}

type Step =
  | { name: "loading" }
  | { name: "refused"; message: string }
  /**
   * The amount and the PIN on one screen. With `record`: a minted top-up
   * whose PIN this screen does not hold (a resume, or a PIN the card refused
   * at the load): the PIN row only, and its "Top up" starts the load hold.
   */
  | { name: "entry"; record?: TopUpRecord }
  /** The check hold: the PIN proved (a 3.x card's load key and room read) before any quote. */
  | { name: "check" }
  | { name: "confirm"; record: TopUpRecord; fee?: number }
  | { name: "working"; record: TopUpRecord; message: string; canLeave?: boolean }
  /** The load hold: `auto` starts by itself, `press` was pressed for, `none` waits for "Try again". */
  | { name: "load"; record: TopUpRecord; start: "auto" | "press" | "none" }
  /** `reclaim`: what the load tap's reclaim of spent slots found; none on a resume of a loaded top-up. */
  | { name: "done"; record: TopUpRecord; reclaim?: ReclaimResult }

/** What the entry step says when the mint could not prepare the top-up: nothing was saved or paid. */
const prepareFailure = (
  err: unknown,
  LL: LLType,
  { holder3x, needed, free }: { holder3x: boolean; needed: number; free: number },
): string => {
  const reason = err instanceof TopUpError ? err.reason : undefined
  if (holder3x && reason === "slots") return LL.FlashcardV2.holder3xCardFull()
  if (holder3x && reason === "limit") return LL.FlashcardV2.holder3xDayLimit()
  if (reason === "slots") return LL.FlashcardV2.topUpNoRoom({ needed, free })
  if (reason === "unit") return LL.FlashcardV2.topUpCantUnfinishedUnit()
  if (reason === "owner-unset") return LL.FlashcardV2.topUpCantNotSetUp()
  return LL.FlashcardV2.topUpPrepareFailed()
}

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
 * One flow for both card lines: the amount and, where the card asks one, the
 * PIN on one screen; "Top up" runs the check hold (a card that asks a PIN
 * before paying, and every 3.1 or 3.2 eCash Card) and then the quote by
 * itself; one confirm with the fee; "Pay"; then the load hold starts by
 * itself once the money is minted. The PIN lives in this screen's state only,
 * so it is asked again once the screen is left.
 */
const CardTopUp = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { params } = useRoute<RouteProp<RootStackParamList, "FlashcardV2TopUp">>()
  const sg = useStyleGuide()
  const styles = useTopUpStyles()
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
  // Whether that read has settled, whatever it found: "Top up" waits for it.
  const [commitmentsRead, setCommitmentsRead] = useState(false)
  // The spent slots the load tap will free (ENG-631): room for a new top-up,
  // once the mint has said every one of them is settled. "Top up" waits for
  // the mint's answer the same way: on a card with no empty slot the room is
  // 0 until then.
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
    return { name: "entry" }
  })
  const [unit, setUnit] = useState<CardUnit>(
    eligibility?.ok && eligibility.unit !== "choose"
      ? eligibility.unit
      : params?.suggestedAmount?.currency === WalletCurrency.Usd
      ? "usd"
      : "sat",
  )
  const { amount, typeAmount, keysFor, chips, displayAmountOf, money } = useEntryAmount(
    resumeId ? undefined : params?.suggestedAmount,
  )
  // Where the keys type: the amount, or the PIN.
  const [focus, setFocus] = useState<EntryFocus>("amount")
  // An empty card with USD on offers a choice of unit above the chips.
  const offersUnitChoice = Boolean(
    eligibility?.ok && eligibility.unit === "choose" && cashuCardUsdEnabled,
  )
  const [pinEntry, setPinEntry] = useState("")
  // A PIN this session proved on the card; never stored.
  const [pin, setPin] = useState<string>()
  const pinRef = useRef(pin)
  pinRef.current = pin
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const stepRef = useRef(step)
  stepRef.current = step
  // Set once the screen is on its way out: a quote that arrives after that
  // is dropped, and no card hold starts.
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
  useUnfinishedRead(resumeId ? undefined : cashuCard, deps, {
    onHeld: (card, committed, elsewhere) => {
      setCommitments(committed)
      if (elsewhere) setOtherMint(elsewhere)
      const after = (holder3x ? holder3xEligibility : topUpEligibility)(card, {
        unfinishedUnits: committed.units,
        usdEnabled: cashuCardUsdEnabled,
        ownerSetupHere,
        otherMint: elsewhere,
      })
      if (!after.ok) {
        setStep((current) =>
          current.name === "entry" && !current.record
            ? { name: "refused", message: refusalOf(after.reason, elsewhere) }
            : current,
        )
      } else if (after.unit !== "choose") {
        setUnit(after.unit)
      }
    },
    onSettled: () => setCommitmentsRead(true),
  })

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

  // Done returns to the card screen by itself; "Done" goes at once.
  const finish = useDoneReturn(step.name === "done", () => navigation.goBack())

  const walletCurrency = unit === "sat" ? WalletCurrency.Btc : WalletCurrency.Usd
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
  // A 3.x card's room is read by its check hold, after the amount: until then the quote judges it.
  const needed =
    cardAmount > 0 && (!holder3x || holderCheck) ? slotsNeeded(cardAmount) : 0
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

  /** A minted top-up whose PIN this screen does not hold: the PIN row, then the load hold. */
  const askPinForLoad = (record: TopUpRecord) => {
    setPin(undefined)
    setPinEntry("")
    setFocus("pin")
    setStep({ name: "entry", record })
  }

  const readyToLoad = (record: TopUpRecord) => {
    setError(undefined)
    if (asksForPin && !pinRef.current) {
      askPinForLoad(record)
    } else {
      setStep({ name: "load", record, start: "auto" })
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

  /** `checked`: what the check hold just read, before its state has landed. */
  const prepare = async (checked = holderCheck) => {
    if (!cashuCard || !cashWallet) return
    // A 3.x card's top-up is quoted only with what its check tap read in this
    // visit: without it the pieces would lock to P, and be lost.
    if (
      holder3x &&
      (!checked || checked.cardPubkey.toLowerCase() !== cashuCard.pubkey.toLowerCase())
    ) {
      // None, or read from another card: the PIN and the check are asked again.
      setHolderCheck(undefined)
      setPin(undefined)
      setPinEntry("")
      setFocus("pin")
      setStep({ name: "entry" })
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
        ...(holder3x && checked
          ? {
              holder3x: {
                loadKey: checked.loadKey,
                dailyLimit: checked.dailyLimit,
                loadsLeft: checked.loadsLeft,
              },
            }
          : {}),
        card: {
          hasOwner: cashuCard.hasOwner,
          major: cashuCard.major,
          empty: holder3x && checked ? checked.empty : cashuCard.empty,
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
      // Nothing saved or paid: the PIN and check stay; the keys go back to the amount.
      setError(prepareFailure(err, LL, { holder3x, needed, free: freeSlots }))
      setFocus("amount")
      setStep({ name: "entry" })
    } finally {
      setBusy(false)
    }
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
    // From here a failure waits for "Try again": no hold starts by itself again.
    setStep({ name: "load", record, start: "none" })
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
      const next = loadRefusal(err, LL, {
        generation: record.generation,
        hasOwner: cashuCard.hasOwner,
        pinState: cashuCard.pinState,
        pinToUse,
      })
      if ("refused" in next) {
        setStep({ name: "refused", message: next.refused })
        return
      }
      if (next.askPin) askPinForLoad(record)
      setError(next.message)
    } finally {
      setBusy(false)
    }
  }

  const holds = useTopUpHolds({
    autoKey: step.name === "load" && step.start === "auto" ? step.record.id : undefined,
    onAuto: () => {
      const current = stepRef.current
      if (current.name === "load") loadCard(current.record, pinRef.current)
    },
    leftRef,
  })

  /** A check hold that failed: back to the entry, or the end of the top-up. */
  const checkRefused = (failure: { message: string; final: boolean }, err: unknown) => {
    if (failure.final) {
      setStep({ name: "refused", message: failure.message })
      return
    }
    // A wrong PIN is typed again; anything else keeps it for the next hold.
    if (err instanceof CardError) setPinEntry("")
    setFocus("pin")
    setStep({ name: "entry" })
    setError(failure.message)
  }

  // The check hold, exactly as the PIN step ran it: `checkCard3` on a 3.x
  // card, `checkPin` on a 2.x one; then the quote by itself.
  const runCheck = async (entered: string) => {
    if (!cashuCard) return
    setBusy(true)
    setError(undefined)
    setKeepHolding(false)
    if (holder3x) {
      let checked: Holder3xCheck & { cardPubkey: string }
      try {
        const read = await checkCard3(
          cashuCard,
          entered,
          pinOnlySetUpLoadKey(setup, cashuCard.pubkey),
        )
        checked = { ...read, cardPubkey: cashuCard.pubkey }
      } catch (err) {
        setBusy(false)
        setKeepHolding(false)
        if (err instanceof NfcError.UserCancel) setStep({ name: "entry" })
        else checkRefused(holder3xCheckFailure(err, LL, !cashuCard.hasOwner), err)
        return
      }
      setHolderCheck(checked)
      setPin(entered)
      setBusy(false)
      setKeepHolding(false)
      setStep({ name: "entry" })
      await prepare(checked)
      return
    }
    try {
      await checkPin(cashuCard, entered)
      setPin(entered)
    } catch (err) {
      setBusy(false)
      if (err instanceof NfcError.UserCancel) setStep({ name: "entry" })
      else checkRefused(pinFailure(err, LL), err)
      return
    }
    setBusy(false)
    setStep({ name: "entry" })
    await prepare()
  }

  // "Top up": the check hold where the card asks a PIN before paying (none
  // again once this visit's check of this card stands), else the quote; on a
  // minted top-up's PIN row, the load hold.
  const go = () => {
    if (step.name !== "entry" || !cashuCard) return
    setError(undefined)
    if (step.record) {
      if (!isValidCardPin(pinEntry)) return
      const record = step.record
      const entered = pinEntry
      setPinEntry("")
      setPin(entered)
      setStep({ name: "load", record, start: "press" })
      holds.press(() => loadCard(record, entered))
      return
    }
    // Not before the card's unfinished top-ups and spent slots are read, as the button shows.
    if (cardAmount <= 0 || amountProblem || !commitmentsRead || !reclaimRead) return
    if (asksForPin && !(holder3x && pin && holderCheck)) {
      if (!isValidCardPin(pinEntry)) return
      const entered = pinEntry
      setStep({ name: "check" })
      holds.press(() => runCheck(entered))
      return
    }
    prepare()
  }

  // The keys type into the PIN once a chip or the PIN row moved them there.
  const typesPin = step.name === "entry" && (Boolean(step.record) || focus === "pin")
  // A PIN typed again is checked again.
  const editPin = (next: (entry: string) => string) => {
    setError(undefined)
    if (!(step.name === "entry" && step.record)) {
      setPin(undefined)
      setHolderCheck(undefined)
    }
    setPinEntry(next)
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

  const recordAmount = (record: TopUpRecord) =>
    formatUnitAmount(record.amount, record.unit, LL)

  // In a hold the card's own line says to keep holding (`CardHold`).
  const statusLine = (inHold: boolean) => (
    <StatusLine keepHolding={!inHold && keepHolding && busy} error={error} />
  )
  const nfcAction = holds.nfcOff
    ? { kind: "nfc-off" as const, onPress: holds.openNfcSettings }
    : undefined
  const walletLine = walletLineOf(cashWallet, LL, money)

  const body = (() => {
    switch (step.name) {
      case "loading":
      case "refused":
      case "check":
      case "working":
      case "load":
      case "done":
        return (
          <ProgressStep
            step={step}
            design={cashuCard.design}
            amountText={
              "record" in step
                ? recordAmount(step.record)
                : money(amount ?? displayAmountOf(0))
            }
            busy={busy}
            holding={busy && keepHolding}
            nfcAction={nfcAction}
            status={statusLine(true)}
            onRetryMint={() => step.name === "working" && mintUntilReady(step.record)}
            onRetryLoad={() => {
              if (step.name !== "load") return
              const { record } = step
              setStep({ name: "load", record, start: "press" })
              holds.press(() => loadCard(record, pinRef.current))
            }}
            onLeave={() => navigation.goBack()}
            onDone={finish}
          />
        )
      case "entry": {
        const { record } = step
        return (
          <TopUpEntry
            design={cashuCard.design}
            amountText={
              record ? recordAmount(record) : money(amount ?? displayAmountOf(0))
            }
            focus={typesPin ? "pin" : "amount"}
            onFocus={record ? () => undefined : setFocus}
            chips={record ? [] : chips(() => asksForPin && setFocus("pin"))}
            unitSwitch={
              !record && offersUnitChoice ? (
                <UnitSwitch
                  unit={unit}
                  onChange={(next) => {
                    setUnit(next)
                    typeAmount("")
                  }}
                />
              ) : undefined
            }
            pinCount={record || asksForPin ? pinEntry.length : undefined}
            {...keysFor(typesPin, editPin)}
            walletLine={walletLine}
            message={
              record ? (
                <>
                  <Text style={styles.caption} testID="topup-tap">
                    {LL.FlashcardV2.topUpTapToLoad({ amount: recordAmount(record) })}
                  </Text>
                  {statusLine(false)}
                </>
              ) : (
                <EntryNotes
                  {...{ eligibility, offersUnitChoice, needed, reclaim, freeSlots }}
                  {...{ reservedSlots, amountProblem, amountProblemKind }}
                  notice={
                    otherCardNotice ? LL.FlashcardV2.topUpOtherCardNotice() : undefined
                  }
                  unitName={
                    unit === "sat"
                      ? LL.FlashcardV2.topUpUnitSat()
                      : LL.FlashcardV2.topUpUnitUsd()
                  }
                  reading={!(commitmentsRead && reclaimRead)}
                  noPin={cashuCard.pinState === "unset"}
                  status={statusLine(false)}
                />
              )
            }
            canGo={
              record
                ? isValidCardPin(pinEntry)
                : commitmentsRead &&
                  reclaimRead &&
                  cardAmount > 0 &&
                  !amountProblem &&
                  Boolean(cashWallet) &&
                  (!asksForPin ||
                    Boolean(holder3x && pin && holderCheck) ||
                    isValidCardPin(pinEntry))
            }
            busy={busy}
            onGo={go}
            onClose={() => navigation.goBack()}
          />
        )
      }
      case "confirm": {
        const { record, fee } = step
        return (
          <TopUpConfirmPanel
            design={cashuCard.design}
            amountText={recordAmount(record)}
            feeText={feeTextOf(fee, { currency: cashWallet?.walletCurrency, LL, money })}
            fromText={walletLine}
            notes={<MintNotes mintUrl={record.mintUrl} />}
            message={statusLine(false)}
            // A payment that may already be out is retried, never paid as new.
            payLabel={record.payment.dispatched ? LL.FlashcardV2.topUpRetry() : undefined}
            busy={busy}
            onPay={() => pay(record, fee)}
            onClose={() => navigation.goBack()}
          />
        )
      }
    }
  })()

  return (
    <Screen preset="scroll" backgroundColor={sg.color.page}>
      <View style={styles.content}>{body}</View>
    </Screen>
  )
}

/**
 * What the entry step says under the card: the unit, a wait for the mint, the
 * room the amount takes, a refused amount, and the status line.
 */
const EntryNotes: React.FC<{
  notice?: string
  eligibility?: TopUpEligibility
  offersUnitChoice: boolean
  unitName: string
  reading: boolean
  needed: number
  reclaim: ReclaimPlan
  freeSlots: number
  reservedSlots: number
  amountProblem?: string | false
  amountProblemKind?: TopUpAmountProblem
  noPin: boolean
  status: React.ReactNode
}> = ({
  notice,
  eligibility,
  offersUnitChoice,
  unitName,
  reading,
  needed,
  reclaim,
  freeSlots,
  reservedSlots,
  amountProblem,
  amountProblemKind,
  noPin,
  status,
}) => {
  const sg = useStyleGuide()
  const styles = useTopUpStyles()
  const { LL } = useI18nContext()
  return (
    <View style={styles.notes}>
      {notice !== undefined && (
        <Text style={styles.caption} testID="topup-other-card-notice">
          {notice}
        </Text>
      )}
      {!offersUnitChoice && eligibility?.ok && eligibility.unit !== "choose" && (
        <Text style={styles.caption} testID="topup-unit-fixed">
          {eligibility.committed
            ? LL.FlashcardV2.topUpUnitCommitted({ unit: unitName })
            : LL.FlashcardV2.topUpUnitFixed({ unit: unitName })}
        </Text>
      )}
      {/* The room an amount is judged against is known once the mint has
          answered: the wait is shown, and "Top up" waits with it. */}
      {reading && (
        <ActivityIndicator color={sg.color.accent} testID="topup-amount-loading" />
      )}
      {needed > 0 && !amountProblem && (
        <Text style={styles.caption} testID="topup-slots">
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
        <Text style={styles.caption} testID="topup-slots-reserved">
          {LL.FlashcardV2.topUpSlotsReserved({ reserved: reservedSlots })}
        </Text>
      )}
      {amountProblem && (
        // One testID per reason: the e2e flows tell no room from no balance.
        <Text style={styles.error} testID={`topup-amount-problem-${amountProblemKind}`}>
          {amountProblem}
        </Text>
      )}
      {noPin && (
        <Text style={styles.caption} testID="topup-no-pin">
          {LL.FlashcardV2.topUpNoPinWarning()}
        </Text>
      )}
      {status}
    </View>
  )
}

/**
 * Where it matters (ENG-787), that a mint Flash doesn't run backs what the
 * top-up buys, and (ENG-831) that Flash tills don't take a card at that mint yet.
 */
const MintNotes = ({ mintUrl }: { mintUrl: string }) => {
  const styles = useTopUpStyles()
  const { LL } = useI18nContext()
  return (
    <>
      {!sameMint(mintUrl, CASHU_MINT_URL) && (
        <Text style={styles.caption} testID="topup-mint-notice">
          {LL.FlashcardV2.mintNotice({ mint: isolatedMintName(mintUrl) })}
        </Text>
      )}
      {/* Remove when ENG-788 ships: Flash tills take forge cards only today. */}
      {!isForgeMint(mintUrl) && (
        <Text style={styles.caption} testID="topup-till-note">
          {LL.FlashcardV2.topUpTillNote({ mint: isolatedMintName(mintUrl) })}
        </Text>
      )}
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
  const styles = useTopUpStyles()
  const { LL } = useI18nContext()
  return (
    <>
      {reclaim.cleared > 0 && (
        <Text style={styles.caption} testID="topup-reclaimed">
          {LL.FlashcardV2.topUpReclaimed({ count: reclaim.cleared })}
        </Text>
      )}
      {reclaim.settling > 0 && (
        <Text style={styles.caption} testID="topup-settling">
          {LL.FlashcardV2.topUpSettlingNote({ count: reclaim.settling })}
        </Text>
      )}
    </>
  )
}

const useTopUpStyles = () => {
  const sg = useStyleGuide()
  const caption: TextStyle = {
    fontFamily: sg.font.medium,
    fontSize: sg.type.caption.size,
    lineHeight: sg.type.caption.lineHeight,
    textAlign: "center",
  }
  const content: ViewStyle = { flex: 1, paddingVertical: sg.space.xl, gap: sg.space.xl }
  const refused: ViewStyle = { paddingHorizontal: sg.space.page, gap: sg.space.xl }
  const actions: ViewStyle = { paddingHorizontal: sg.space.page, gap: sg.space.lg }
  const notes: ViewStyle = { gap: sg.space.xs }
  const status: ViewStyle = { alignItems: "center", gap: sg.space.sm }
  const line: TextStyle = {
    color: sg.color.text,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    textAlign: "center",
  }
  return {
    content,
    refused,
    actions,
    notes,
    status,
    line,
    caption: { ...caption, color: sg.color.textMuted },
    error: { ...caption, color: sg.nameCard.danger },
  }
}

/**
 * What the screen does after a load hold that failed: end the top-up, or say
 * why and either ask for the PIN again or keep it for the next hold. The
 * record stays saved whatever this says: "Finish top-up" on the card's screen
 * brings it back.
 */
const loadRefusal = (
  err: unknown,
  LL: LLType,
  {
    generation,
    hasOwner,
    pinState,
    pinToUse,
  }: {
    generation?: number
    hasOwner: boolean
    pinState: CashuCardState["pinState"]
    pinToUse?: string
  },
): { refused: string } | { message: string; askPin: boolean } => {
  if (generation === 3) {
    const failure = holder3xLoadFailure(err, LL, !hasOwner)
    if (failure.final) return { refused: failure.message }
    // Otherwise the PIN stands: the next hold needs only the card.
    return { message: failure.message, askPin: Boolean(failure.askPin) || !pinToUse }
  }
  if (err instanceof TopUpError) {
    // `not-owner` on a card with a PIN: the card took no grant from this
    // phone and wants its PIN, sent in the next hold. Nothing was written.
    return {
      message: loadFailure(err, LL),
      askPin: err.reason === "not-owner" && pinState === "set",
    }
  }
  const failure = pinFailure(err, LL)
  if (failure.final) return { refused: failure.message }
  // A wrong PIN (it changed since it was checked) is asked again.
  return {
    message: failure.message,
    askPin: err instanceof CardError && triesLeft(err.sw) !== undefined,
  }
}

/**
 * A new top-up: what the card's unfinished top-ups and tidies already hold of
 * it (slots, unit, another mint), read once as the screen opens, with what
 * the screen held then. `onHeld` hears only of something held; `onSettled`
 * fires once the read settles, whatever it found. No card: nothing is read.
 */
const useUnfinishedRead = (
  card: CashuCardState | undefined,
  deps: ReturnType<typeof useCardTopUp>["deps"],
  handlers: {
    onHeld: (
      card: CashuCardState,
      committed: { slots: number; units: CardUnit[] },
      elsewhere?: string,
    ) => void
    onSettled: () => void
  },
) => {
  // Read once, for the card the screen opened on.
  const opened = useRef({ card, deps, handlers })
  useEffect(() => {
    const { card: read, deps: at, handlers: on } = opened.current
    if (!read) return undefined
    let live = true
    // A store without tidies to read (or one that cannot read them) holds
    // none back here; prepareTopUp reads the store again.
    const tidies = Promise.resolve()
      .then(() => at.store.tidies.list())
      .catch((): TidyRecord[] => [])
    const settled = Promise.all([at.store.list(), tidies]).then(
      ([records, tidyRecords]) => {
        const committed = cardCommitments(records, read.pubkey)
        const elsewhere = otherMintOf({
          topUps: records,
          tidies: tidyRecords ?? [],
          pubkey: read.pubkey,
          mint: at.mint.url,
        })
        // Nothing held: nothing to change.
        if (
          !live ||
          (committed.slots === 0 && committed.units.length === 0 && !elsewhere)
        ) {
          return
        }
        on.onHeld(read, committed, elsewhere)
      },
      // Unreadable: prepareTopUp reads the store too, and refuses.
      () => undefined,
    )
    // Every arm settles it: something held, nothing held, or unreadable.
    settled.finally(() => {
      if (live) on.onSettled()
    })
    return () => {
      live = false
    }
  }, [])
}

/** The done step returns by itself after `DONE_RETURN_MS`; the returned `finish` goes at once. */
const useDoneReturn = (done: boolean, goBack: () => void) => {
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const goBackRef = useRef(goBack)
  goBackRef.current = goBack
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => {
    if (!done) return undefined
    timer.current = setTimeout(() => {
      timer.current = undefined
      goBackRef.current()
    }, DONE_RETURN_MS)
    return stop
  }, [done])
  return () => {
    stop()
    goBackRef.current()
  }
}

/** A 2.x card that may choose its unit: sats or dollars. */
const UnitSwitch = ({
  unit,
  onChange,
}: {
  unit: CardUnit
  onChange: (unit: CardUnit) => void
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  return (
    <TwoWaySwitch
      accessibilityLabel={LL.FlashcardV2.topUpTitle()}
      value={unit}
      onChange={onChange}
      options={[
        {
          key: "sat",
          label: LL.FlashcardV2.topUpUnitSat(),
          testID: "topup-unit-sat",
          renderIcon: () => <BitcoinCoin size={sg.size.icon.action} />,
        },
        {
          key: "usd",
          label: LL.FlashcardV2.topUpUnitUsd(),
          testID: "topup-unit-usd",
          renderIcon: () => <CashCoin size={sg.size.icon.action} />,
        },
      ]}
    />
  )
}

/**
 * Every step but the entry and the confirm: the wait, a refusal, the check
 * and load holds (`CardHold`'s "Try again" or "Turn on NFC" where the screen
 * gives one), the payment and the mint, and done.
 */
const ProgressStep: React.FC<{
  step: Exclude<Step, { name: "entry" } | { name: "confirm" }>
  design?: string | null
  amountText: string
  busy: boolean
  /** The card said to keep holding it, in the hold now running. */
  holding: boolean
  nfcAction?: CardHoldAction
  status: React.ReactNode
  onRetryMint: () => void
  onRetryLoad: () => void
  onLeave: () => void
  onDone: () => void
}> = ({
  step,
  design,
  amountText,
  busy,
  holding,
  nfcAction,
  status,
  onRetryMint,
  onRetryLoad,
  onLeave,
  onDone,
}) => {
  const sg = useStyleGuide()
  const styles = useTopUpStyles()
  const { LL } = useI18nContext()
  const progress = { design, amountText, onDone }
  switch (step.name) {
    case "loading":
      return <ActivityIndicator color={sg.color.accent} />
    case "refused":
      return (
        <View style={styles.refused}>
          <Text style={styles.line} testID="topup-refused">
            {step.message}
          </Text>
          <PillButton
            variant="primary"
            icon="check"
            label={LL.FlashcardV2.topUpDone()}
            onPress={onLeave}
            testID="topup-close"
          />
        </View>
      )
    case "check":
    case "load":
      return (
        <>
          <TopUpProgress
            {...progress}
            stage="hold"
            line={
              step.name === "check"
                ? LL.FlashcardV2.topUpHoldToCheck()
                : LL.FlashcardV2.topUpHoldToLoad({ amount: amountText })
            }
            busy={holding}
            action={
              nfcAction ??
              (step.name === "load" && step.start === "none" && !busy
                ? { kind: "retry", onPress: onRetryLoad }
                : undefined)
            }
          />
          {status}
        </>
      )
    case "working":
      return (
        <>
          <TopUpProgress
            {...progress}
            stage="working"
            line={step.message}
            busy={!step.canLeave}
          />
          {step.canLeave && (
            <View style={styles.actions}>
              <PillButton
                variant="primary"
                icon="clock"
                label={LL.FlashcardV2.topUpRetry()}
                onPress={onRetryMint}
                testID="topup-mint-retry"
              />
              <PillButton
                variant="secondary"
                icon="close"
                label={LL.FlashcardV2.topUpDone()}
                onPress={onLeave}
                testID="topup-leave"
              />
            </View>
          )}
        </>
      )
    case "done":
      return (
        <>
          <TopUpProgress
            {...progress}
            stage="done"
            line={LL.FlashcardV2.topUpLoaded({ amount: amountText })}
            busy={false}
          />
          {step.reclaim && <ReclaimNotes reclaim={step.reclaim} />}
        </>
      )
  }
}

/**
 * The amount in the display currency: whole units typed on the keys
 * (`appendAmountKey`, the Visa card's rule), or a chip; and the keys, which
 * type into the PIN instead once the screen says so.
 */
const useEntryAmount = (initial?: MoneyAmount<WalletOrDisplayCurrency>) => {
  const { formatMoneyAmount, fractionDigits, displayCurrency } = useDisplayCurrency()
  const { convertMoneyAmount } = usePriceConversion()
  const [amount, setAmount] = useState(initial)
  // The digits typed, in whole units of the display currency.
  const [typed, setTyped] = useState("")
  const displayAmountOf = (major: number): MoneyAmount<WalletOrDisplayCurrency> => ({
    amount: Math.round(major * 10 ** fractionDigits),
    currency: DisplayCurrency,
    currencyCode: displayCurrency,
  })
  const typeAmount = (next: string) => {
    setTyped(next)
    setAmount(next === "" ? undefined : displayAmountOf(Number(next)))
  }
  const money = (moneyAmount: MoneyAmount<WalletOrDisplayCurrency>) =>
    formatMoneyAmount({ moneyAmount })
  const keysFor = (
    typesPin: boolean,
    editPin: (next: (entry: string) => string) => void,
  ) => ({
    onDigit: (digit: string) => {
      if (typesPin) {
        editPin((e) => (e.length < PIN_MAX_LENGTH ? e + digit : e))
        return
      }
      const key = digitKey(digit)
      if (key) typeAmount(appendAmountKey(typed, key, TYPED_WHOLE_DIGITS))
    },
    onBackspace: () =>
      typesPin
        ? editPin((e) => e.slice(0, -1))
        : typeAmount(appendAmountKey(typed, Key.Backspace)),
    onClear: () => (typesPin ? editPin(() => "") : typeAmount("")),
  })
  // A chip's amount in the display currency: none without a price for it.
  const chipAmount = (usd: number): number | undefined => {
    if (displayCurrency === WalletCurrency.Usd) return usd
    if (!convertMoneyAmount) return undefined
    const display = convertMoneyAmount(
      toWalletAmount({ amount: usd * 100, currency: WalletCurrency.Usd }),
      DisplayCurrency,
    )
    const major = roundChip(display.amount / 10 ** fractionDigits)
    return Number.isFinite(major) && major > 0 ? major : undefined
  }
  // A chip sets the amount; `then` moves the keys on (to the PIN, where there is one).
  const chips = (then: () => void) =>
    AMOUNT_CHIPS_USD.flatMap((usd) => {
      const major = chipAmount(usd)
      if (major === undefined) return []
      return [
        {
          label: money(displayAmountOf(major)),
          testID: `topup-chip-${usd}`,
          onPress: () => {
            typeAmount(String(major))
            then()
          },
        },
      ]
    })
  return { amount, typeAmount, keysFor, chips, displayAmountOf, money }
}

/** The status line: the card's "keep holding" outside a hold, and the error. */
const StatusLine = ({ keepHolding, error }: { keepHolding: boolean; error?: string }) => {
  const styles = useTopUpStyles()
  const { LL } = useI18nContext()
  return (
    <View style={styles.status} testID="topup-status" accessibilityLiveRegion="polite">
      {keepHolding && (
        <Text style={styles.caption} testID="topup-keep-holding">
          {LL.FlashcardV2.holder3xKeepHolding()}
        </Text>
      )}
      {error && (
        <Text style={styles.error} testID="topup-error">
          {error}
        </Text>
      )}
    </View>
  )
}

const walletLineOf = (
  cashWallet: ReturnType<typeof getCashWallet>,
  LL: LLType,
  money: (amount: MoneyAmount<WalletOrDisplayCurrency>) => string,
): string =>
  cashWallet
    ? LL.FlashcardV2.topUpCashBalance({
        balance: money(
          toWalletAmount({
            amount: cashWallet.balance ?? undefined,
            currency: cashWallet.walletCurrency,
          }),
        ),
      })
    : LL.FlashcardV2.topUpPaidFrom()

/** The confirm's fee, in the wallet that pays it; a dash while `feeFor` has no answer. */
const feeTextOf = (
  fee: number | undefined,
  {
    currency,
    LL,
    money,
  }: {
    currency?: WalletCurrency
    LL: LLType
    money: (amount: MoneyAmount<WalletOrDisplayCurrency>) => string
  },
): string | undefined => {
  if (fee === undefined) return "—"
  if (fee === 0) return LL.FlashcardV2.topUpConfirmNoFee()
  return money(toWalletAmount({ amount: fee, currency: currency ?? WalletCurrency.Usd }))
}
