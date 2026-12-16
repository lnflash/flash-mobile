import { createSlice, PayloadAction } from "@reduxjs/toolkit"

import type { CardPinState } from "@app/utils/cashu-card"
import type { CardSetup } from "@app/utils/cashu-card-owner-store"
import { mintKey } from "@app/utils/cashu-card-topup/mint-url"

/**
 * Flashcard v2 (Cashu card) — the cards this phone has read (ENG-616).
 *
 * The card itself keeps no history: no log, no counter, no clock. What a user
 * would call a card's history exists only where the app that did something to
 * it wrote it down, so this device-local record is the only one until a
 * backend registry exists (ENG-618). Today it holds what each read said about
 * a card; the flows that move value (top-up, sweep) bring their own records
 * when they ship, designed together with their recovery story.
 *
 * Nothing secret lives here: pubkeys, versions, PIN *states*, amounts, units
 * and timestamps. Only a signed-in read writes to it, and logout resets it, so
 * one account's cards never greet the next account on the phone.
 */

/**
 * A card's limits as this phone last saw them (ENG-675): what GET_INFO and
 * GET_CARD say to anyone, and the one-payment limit, which a card says only
 * under the owner's grant, as this phone last set it. All 0 (off) until the
 * owner sets them; the rollover budget is 7 until the owner sets another.
 */
export type KnownCardLimits = {
  /** The daily limit, sats; 0 is none. */
  day: number
  /** The no-PIN allowance, sats a day; 0 is none. */
  allowance: number
  /**
   * The limit on one payment, as the card last said it to this phone under
   * the owner's grant, or as this phone last set it; absent when neither.
   */
  payment?: number
  /** How often the day's window may roll between the owner's refreshes. */
  rollBudget?: number
  /** How often it has rolled since the last refresh, at the last read. */
  rolls?: number
}

/** A card this phone has read, keyed by its P2PK pubkey (33 bytes, hex). */
export type KnownCard = {
  pubkey: string
  /** Applet version from the last read, e.g. "2.0". */
  version: string
  /** Display design from the last authenticated read; absent on older app records. */
  design?: string | null
  pinState: CardPinState
  /** The card had an owner (GET_INFO byte 16) at the last read. */
  owned: boolean
  /**
   * The card speaks an older protocol than this app (0.x): it needs an
   * update, and nothing is written to it. Set for a card recorded before
   * protocol 2.0 (migration 3); a 2.0 read clears it.
   */
  needsUpdate: boolean
  limits: KnownCardLimits
  /** GET_BALANCE at the last read: every unspent proof, whatever its keyset. */
  lastBalance: number
  /** ms since epoch */
  lastSeenAt: number
  /**
   * The mint's unit (NUT-02 keyset `unit`, e.g. `sat`, `usd`) when every
   * unspent proof on the card is in that one unit, as the mint named it: for
   * the last read it answered, or at once, from `keysetUnitsByMint`, for a later
   * read or card operation whose keysets it had all named before. A read or
   * operation that finds the balance moved clears it until one of those
   * names it again. Absent for an empty card, a card holding more than one
   * unit, or proofs in a keyset the mint does not list. A read alone cannot
   * learn it: the card stores keyset ids, not units.
   */
  unit?: string
  /**
   * The mint the card's record named at the last read (GET_CARD), as
   * `checkCardMint` normalizes it; absent for a card whose record is not set
   * or names a mint this app cannot use. The relay knows it (ENG-831), so a
   * card at any mint has its last payment carried to that mint.
   */
  recordMint?: string
}

export interface FlashcardV2Slice {
  cards: Record<string, KnownCard>
  /**
   * The card attached to the app: the one this phone read last, until Remove
   * card detaches it. The home screen shows this card only; any other card
   * the phone has read stays on record without showing. Absent until a read.
   */
  attachedPubkey?: string
  /**
   * The unit the mint named for each keyset it has named, keyset id
   * (lowercase hex) to unit. Public mint data: a keyset's unit never changes,
   * so a read whose keysets are all here is named before the mint answers
   * again. Absent until the mint first answers.
   */
  keysetUnits?: Record<string, string>
  /**
   * The same, per mint (ENG-787): `mintKey` of the mint that named them, to
   * keyset id (lowercase hex) to unit. Two mints can list the same id, so a
   * card's split is named only from its own mint's list. The flat
   * `keysetUnits` above, from builds before this, is left in storage unread
   * (no persist migration, so a downgrade still finds its own): the first
   * offline read after the upgrade says "unit unknown" until the mint
   * answers. Absent until a mint first answers.
   */
  keysetUnitsByMint?: Record<string, Record<string, string>>
  /**
   * "Not now" on a card's tidy offer (ENG-702): the fingerprint of the
   * pieces it was said to (`piecesFingerprint`), by card pubkey. The offer
   * stays hidden until the card's pieces change. Absent until said.
   */
  tidyDismissed?: Record<string, string>
  /**
   * The wallet's record of each card setup (ENG-826), by card pubkey: what
   * the setup set out to write and what it has sent, written before each
   * setup write, so a restart resumes it. Nonsecret (`CardSetup`). Remove card
   * keeps it (a card with this wallet's PIN can still be finished); logout
   * drops it with every card. Absent until a setup first writes one: an
   * optional field that starts absent needs no persist migration.
   */
  setups?: Record<string, CardSetup>
}

export const initialFlashcardV2State: FlashcardV2Slice = {
  cards: {},
}

export const flashcardV2Slice = createSlice({
  name: "flashcardV2",
  initialState: initialFlashcardV2State,
  reducers: {
    /** A read finished: remember the card and what it said about itself. */
    cardSeen: (
      state,
      action: PayloadAction<Omit<KnownCard, "lastSeenAt" | "unit"> & { at: number }>,
    ) => {
      const { at, ...card } = action.payload
      const previous = state.cards[card.pubkey]
      state.cards[card.pubkey] = {
        ...card,
        limits: {
          ...card.limits,
          // The one-payment limit is said only under the owner's grant. A read
          // that had it brings the card's own; one that did not keeps the last
          // this phone knew, until the card changes hands (no owner at this read).
          ...(card.limits.payment === undefined &&
          card.owned &&
          previous?.limits?.payment !== undefined
            ? { payment: previous.limits.payment }
            : {}),
        },
        // A read never learns the unit. Keep the last one the mint confirmed
        // only while the balance it was named for still stands: a moved
        // balance can be a reload in the other unit on another phone. The
        // unit returns when `cardUnitResolved` names it again.
        unit:
          previous && previous.lastBalance === card.lastBalance
            ? previous.unit
            : undefined,
        lastSeenAt: at,
      }
      state.attachedPubkey = card.pubkey
    },
    /**
     * The mint named the units of what the last read found, on that read or
     * an earlier one (`keysetUnitsByMint`). Sets the card's unit, or clears it
     * (`unit` undefined) when there is no single one. Only a card already on
     * record is touched: resolving a unit never invents one.
     */
    cardUnitResolved: (
      state,
      action: PayloadAction<{ pubkey: string; unit?: string }>,
    ) => {
      const card = state.cards[action.payload.pubkey]
      if (card) card.unit = action.payload.unit
    },
    /** `mint` named these keysets' units: kept, under that mint, for the next read. */
    keysetUnitsLearned: (
      state,
      action: PayloadAction<{ mint: string; units: Record<string, string> }>,
    ) => {
      const key = mintKey(action.payload.mint)
      state.keysetUnitsByMint = {
        ...state.keysetUnitsByMint,
        [key]: { ...state.keysetUnitsByMint?.[key], ...action.payload.units },
      }
    },
    /**
     * The owner's SET_LIMIT went through: what this phone set, the payment
     * limit included. A setup record that found limits from elsewhere is
     * marked `limitsSavedSince`: the holder has dealt with them.
     */
    cardLimitsSet: (
      state,
      action: PayloadAction<{
        pubkey: string
        limits: Required<
          Pick<KnownCardLimits, "day" | "allowance" | "payment" | "rollBudget">
        >
      }>,
    ) => {
      const card = state.cards[action.payload.pubkey]
      if (card) card.limits = { ...card.limits, ...action.payload.limits }
      // ENG-827: a setup that found limits from elsewhere pointed the holder
      // here; with theirs saved, it stops (`setupLimitsDiffer`).
      const setup = state.setups?.[action.payload.pubkey]
      if (
        setup?.v === 1 &&
        setup.status === "set-up" &&
        setup.limitsChangedElsewhere === true &&
        setup.verification === undefined
      ) {
        setup.limitsSavedSince = true
      }
    },
    /** "Not now" on a tidy offer, for the pieces it was made for. */
    tidyOfferDismissed: (
      state,
      action: PayloadAction<{ pubkey: string; fingerprint: string }>,
    ) => {
      state.tidyDismissed = {
        ...state.tidyDismissed,
        [action.payload.pubkey]: action.payload.fingerprint,
      }
    },
    /** A setup's record, before or after one of its writes: replaces the card's last. */
    cardSetupSaved: (state, action: PayloadAction<CardSetup>) => {
      state.setups = {
        ...state.setups,
        [action.payload.intent.cardPubkey]: action.payload,
      }
    },
    /**
     * The card was reset by its PIN: nothing of its last setup is on it, so
     * its setup record goes, and it reads as a new card again.
     */
    cardSetupCleared: (state, action: PayloadAction<{ pubkey: string }>) => {
      if (state.setups) delete state.setups[action.payload.pubkey]
    },
    /**
     * "Remove card": this phone forgets the card. Its setup record stays: a
     * setup cut short with this wallet's PIN on the card can still be finished.
     */
    cardForgotten: (state, action: PayloadAction<{ pubkey: string }>) => {
      delete state.cards[action.payload.pubkey]
      if (state.tidyDismissed) delete state.tidyDismissed[action.payload.pubkey]
      if (state.attachedPubkey === action.payload.pubkey) delete state.attachedPubkey
    },
    /** Logout: forget every card. */
    resetFlashcardV2: () => initialFlashcardV2State,
  },
})

export const {
  cardLimitsSet,
  cardSeen,
  cardSetupCleared,
  cardSetupSaved,
  cardUnitResolved,
  cardForgotten,
  keysetUnitsLearned,
  resetFlashcardV2,
  tidyOfferDismissed,
} = flashcardV2Slice.actions

export default flashcardV2Slice.reducer
