/**
 * The two taps of a top-up to a 3.1 or 3.2 eCash Card (spec/APDU.md at 3.2),
 * each inside one card session the caller opened with `runCardOperation`'s
 * `holder3x` option (SELECT, the expected card key, AUTH). The hook
 * (`useCardTopUp`) runs them; everything the mint is asked is asked before.
 *
 * The check tap, before anything is quoted or paid: the sealed PIN, the load
 * key every piece will lock to, and what the card takes today.
 *
 * The load tap, in this order, nothing written before step 2 has passed:
 *   1. sealed VERIFY_PIN (never ALLOW_LOAD: on 3.x the grant opens no load);
 *   2. GROUP_KEYS for the date 0 must answer the record's `loadKey`, or stop;
 *   3. KEYSET_KEYS for the record's keyset, if the card has not been taught it;
 *   4. the reclaim of settled spent places (`reclaimSpentSlots`);
 *   5. the load (`loadTopUp`, LOAD_PROOF P2 = 03);
 *   6. the card read back, its balance up by what this tap stored, before
 *      the record is saved `loaded`.
 */
import {
  CardInfo,
  INS,
  LoadRoom,
  Transceiver,
  WrongCardError,
  getCardRecord,
  getKeysetTable,
  getLoadKey,
  getLoadRoom,
  isCurvePoint,
  keysetEntryFor,
  readAuthenticatedHolder31,
  statusWordOf,
  teachKeyset,
  verifyCardPin,
} from "../cashu-card"
import {
  ReclaimResult,
  ReclaimVerdicts,
  TopUpDeps,
  TopUpError,
  Holder3xRoom,
  loadTopUp,
  pieceKey,
  reclaimSpentSlots,
} from "./engine"
import { refreshByPin } from "../cashu-card-pin-only"
import type { ProofState } from "./mint"
import type { TopUpRecord } from "./types"

/** VERIFY_PIN's "keep holding" on a card with no owner (D195, D258): never a refusal. */
export const SW_KEEP_HOLDING = 0x6a98

/** How long a tap keeps resending a waiting VERIFY_PIN, as Flash POS does. */
export const PIN_WAIT_MS = 45_000

export type Holder3xPinArgs = {
  cardPubkey: string
  /** A card with an owner never answers 6A98 to VERIFY_PIN: there it is an error. */
  hasOwner: boolean
  now?: () => number
  waitMs?: number
  /** Told each time the card says keep holding (for the screen's "keep holding"). */
  onWait?: () => void
}

/**
 * VERIFY_PIN, sealed, on a 3.x card. On a card with no owner a wrong PIN
 * makes the next try wait: each asking owed is answered 6A98, and the reader
 * sends the SAME VERIFY_PIN again (the same envelope, whose nonce stays live)
 * with nothing in between, since any other command begins the stretch again
 * (spec/APDU.md, VERIFY_PIN). After `waitMs` the 6A98 is handed back as the
 * card's refusal: the PIN was not verified, and nothing may follow.
 */
export async function verifyHolder3xPin(
  transceive: Transceiver,
  pin: string,
  { cardPubkey, hasOwner, now = Date.now, waitMs = PIN_WAIT_MS, onWait }: Holder3xPinArgs,
): Promise<void> {
  const until = now() + waitMs
  const waiting: Transceiver = async (apdu) => {
    let response = await transceive(apdu)
    if (apdu[1] !== INS.VERIFY_PIN || hasOwner) return response
    while (statusWordOf(response) === SW_KEEP_HOLDING && now() < until) {
      onWait?.()
      response = await transceive(apdu)
    }
    return response
  }
  await verifyCardPin(waiting, pin, { sealed: true, cardPubkey })
}

/** What a 3.x card takes, read under the PIN given in this tap. */
export type Holder3xLoadRoom = LoadRoom & {
  /** The mint keyset is in the card's table with its keys taught. */
  keysKnown: boolean
}

/**
 * GET_INFO P1=4, GET_CARD and (with a keyset table) GET_CARD P1=2, under the
 * PIN given in this tap: refused, with nothing written, where the card would
 * refuse the load anyway or where the unit is not sat.
 */
export async function holder3xLoadRoom(
  transceive: Transceiver,
  keysetId: string,
): Promise<Holder3xLoadRoom> {
  const room = await getLoadRoom(transceive)
  if (room.locked) throw new TopUpError("state", "the eCash Card is locked")
  if (!room.paidList) {
    throw new TopUpError("slots", "the card has no paid list: it takes no load (6A84)")
  }
  if (!room.keysPerLoad) {
    throw new TopUpError("state", "the card does not say it locks pieces per load")
  }
  const record = await getCardRecord(transceive)
  if (!record.recordSet) throw new TopUpError("state", "the card has no holder's record")
  // GET_CARD byte 2: 0 sat. LOAD_PROOF's unit byte 00 is read as sat by the
  // same labels; a card of any other unit is never topped up here.
  if (record.unit !== 0) {
    throw new TopUpError("unit", "the eCash Card is not a sat card")
  }
  let keysKnown = false
  if (room.keysetTable) {
    const table = await getKeysetTable(transceive)
    const entry = keysetEntryFor(table, keysetId)
    if (entry && entry.unit !== "sat") {
      throw new TopUpError("keyset-room", "the card holds the mint's keyset as usd")
    }
    // A new keyset needs a free entry, and would be a third without the mark.
    if (!entry && (table.length >= 6 || room.unmarkedEntries >= 2)) {
      throw new TopUpError("keyset-room", "the card has no room for the mint's keyset")
    }
    keysKnown = entry?.keysKnown ?? false
  }
  return { ...room, keysKnown }
}

/** The check tap's answer: what `prepareTopUp`'s `holder3x` and `card` take. */
export type Holder3xCheck = Holder3xRoom &
  Pick<CardInfo, "empty"> & { keysKnown: boolean }

/** The check tap: sealed PIN, load key, room. Nothing is written. */
/**
 * A card this phone set up with its PIN alone that now has an owner or other
 * load key was reset and set up again since (spec/APDU.md RESET_CARD, "The
 * risk accepted"; "A holder with no phone" item 8): its next top-up would be
 * under someone else's numbers, so none is quoted.
 */
const setUpElsewhere = (why: string) =>
  new TopUpError(
    "set-up-elsewhere",
    `this phone set the eCash Card up with its PIN alone, and ${why}: it was reset since`,
  )

export async function checkHolder3xTap(
  transceive: Transceiver,
  {
    pin,
    pubkey,
    hasOwner,
    keysetId,
    setUpLoadKey,
    onWait,
    onLoadKey,
  }: {
    pin: string
    pubkey: string
    hasOwner: boolean
    keysetId: string
    /**
     * The load key this phone read back when it set the card up with its PIN
     * alone (`CardSetup.loadKey`); undefined for any other card.
     */
    setUpLoadKey?: string
    onWait?: () => void
    /** Told the load key as soon as it is read, before any refusal below. */
    onLoadKey?: (loadKey: string) => void
  },
): Promise<Holder3xCheck> {
  if (setUpLoadKey && hasOwner) throw setUpElsewhere("the card has an owner now")
  await verifyHolder3xPin(transceive, pin, { cardPubkey: pubkey, hasOwner, onWait })
  const loadKey = await getLoadKey(transceive, pubkey)
  onLoadKey?.(loadKey)
  if (setUpLoadKey && loadKey !== setUpLoadKey.toLowerCase()) {
    throw setUpElsewhere("the card answers another load key")
  }
  // Loads left read as zeros unless the PIN was given in this tap: after it.
  const room = await holder3xLoadRoom(transceive, keysetId)
  return {
    loadKey,
    dailyLimit: room.dailyLimit,
    loadsLeft: room.loadsLeft,
    empty: room.empty,
    keysKnown: room.keysKnown,
  }
}

/** The mint's keyset as the mint lists it (`TopUpMint.keyset`). */
export type Holder3xKeys = {
  id: string
  unit: string
  keys: Record<string | number, string>
  input_fee_ppk?: number
  final_expiry?: number
}

export type Holder3xLoadArgs = {
  record: TopUpRecord
  /** The tap as `runCardOperation` opened it: the card's key and SELECT's version. */
  tap: { pubkey: string; version: readonly number[] }
  pin: string
  hasOwner: boolean
  maxSlots: number
  /** The record's keyset with its keys, asked of the mint before the tap. */
  keys: Holder3xKeys
  /** A resumed load's word on each proof (`proofStatesForLoad`), asked before the tap. */
  mintStates?: ReadonlyMap<string, ProofState>
  /** The spent places' verdicts (`reclaimVerdicts` with the record's lock). */
  verdicts?: ReclaimVerdicts
  /**
   * The newest block header the phone holds (80 bytes): on a card with no
   * owner it is sent with REFRESH P1 01 after the load, in a held tap.
   */
  header?: readonly number[]
  onWait?: () => void
}

/**
 * What became of a no-owner card's REFRESH after its load: `refreshed`;
 * `failed` (the load stands; the next top-up tries again); `no-header` (the
 * phone holds none yet); `owned` (an owner's card is refreshed by its owner's
 * phone, never here).
 */
export type Holder3xRefresh = "refreshed" | "failed" | "no-header" | "owned"

/**
 * After a load on a card with no owner: the held tap and REFRESH P1 01 under
 * the PIN given in this tap (spec/APDU.md REFRESH, "What bounds a walked
 * clock"), which gives the card its rolls back. The rollover budget is spent
 * by payments that begin a new day; past it no new day opens until this is
 * sent, and nothing else sends it for a holder with no phone. Never throws:
 * the load is done and stays done whatever the card answers.
 */
export async function refreshAfterLoad(
  transceive: Transceiver,
  {
    hasOwner,
    header,
    onWait,
  }: { hasOwner: boolean; header?: readonly number[]; onWait?: () => void },
): Promise<Holder3xRefresh> {
  if (hasOwner) return "owned"
  if (!header) {
    // Said, never silent: a top-up with no header leaves the card's rolls as
    // they were, and past its roll budget the card's day stays open.
    console.warn(
      "eCash Card: no block header held, so REFRESH was skipped after the load; the next top-up tries again",
    )
    return "no-header"
  }
  try {
    await refreshByPin(transceive, header, onWait)
    return "refreshed"
  } catch (err) {
    console.warn(
      `eCash Card: REFRESH after the load was refused (${
        err instanceof Error ? err.message : typeof err
      }); the next top-up tries again`,
    )
    return "failed"
  }
}

/**
 * The load tap (see the file's head). A different card is refused before
 * any PIN, a changed load key before anything is written, and the record is
 * kept through every refusal: it is saved `loaded` only once every piece is
 * on the card and the balance read back holds.
 */
export async function loadHolder3xTap(
  deps: Pick<TopUpDeps, "store">,
  transceive: Transceiver,
  args: Holder3xLoadArgs,
): Promise<{ record: TopUpRecord; reclaim: ReclaimResult; refresh: Holder3xRefresh }> {
  const { record, tap } = args
  // `runCardOperation` refused another card at GET_PUBKEY already; this
  // keeps a PIN from ever going to one, whatever the caller passed.
  if (tap.pubkey.toLowerCase() !== record.cardPubkey) throw new WrongCardError(tap.pubkey)
  if (record.generation !== 3) {
    throw new TopUpError("state", "not a 3.x card's top-up")
  }
  const lock = pieceKey(record)
  // Every C held to the curve before anything is sent: the teaching and the
  // reclaim below write to the card before `loadPieces` (which checks again).
  if ((record.proofs ?? []).some((proof) => !isCurvePoint(proof.C))) {
    throw new TopUpError("curve", "a minted C is not a point of secp256k1")
  }
  const keysetUnit = args.keys.unit
  if (args.keys.id !== record.keysetId || keysetUnit !== "sat") {
    throw new TopUpError("state", "the keys given are not the top-up's sat keyset")
  }

  // 1. The PIN.
  await verifyHolder3xPin(transceive, args.pin, {
    cardPubkey: record.cardPubkey,
    hasOwner: args.hasOwner,
    onWait: args.onWait,
  })
  // 2. The key the pieces were locked to, or stop with nothing written.
  const loadKey = await getLoadKey(transceive, record.cardPubkey)
  if (loadKey !== lock) {
    throw new TopUpError(
      "load-key-changed",
      "this eCash Card's load key is not the one the top-up was made for: it was reset since",
    )
  }
  const room = await holder3xLoadRoom(transceive, record.keysetId)
  const proofs = record.proofs ?? []
  if (
    (room.dailyLimit > 0 && proofs.some((proof) => proof.amount > room.dailyLimit)) ||
    (!record.loadStarted && proofs.length > room.loadsLeft)
  ) {
    throw new TopUpError("limit", "the card takes fewer or smaller pieces today")
  }
  const before = await readAuthenticatedHolder31(
    transceive,
    record.cardPubkey,
    tap.version,
  )

  // 3. The keyset's keys, so change can be written under it later (6A9F).
  if (room.keysetTable && !room.keysKnown) {
    await teachKeyset(transceive, {
      id: args.keys.id,
      unit: "sat",
      keys: Object.fromEntries(
        Object.entries(args.keys.keys).map(([amount, key]) => [String(amount), key]),
      ),
      inputFeePpk: args.keys.input_fee_ppk,
      finalExpiry: args.keys.final_expiry,
    })
  }

  // 4. Settled spent places, freed only on the mint's word on every one.
  const reclaim = await reclaimSpentSlots(transceive, {
    maxSlots: args.maxSlots,
    cardPubkey: record.cardPubkey,
    mintUrl: record.mintUrl,
    verdicts: args.verdicts,
  })

  // 5 and 6. The load, then the read-back before the record is `loaded`.
  let loaded: TopUpRecord
  try {
    loaded = await loadTopUp(deps, {
      id: record.id,
      transceive,
      card: { maxSlots: args.maxSlots },
      mintStates: args.mintStates,
      inventory: reclaim.inventory,
      confirm: async (wrote) => {
        const after = await readAuthenticatedHolder31(
          transceive,
          record.cardPubkey,
          tap.version,
        )
        if (after.balance !== before.balance + wrote) {
          throw new TopUpError(
            "readback",
            `the card reads ${after.balance} where ${before.balance + wrote} was loaded`,
          )
        }
      },
    })
  } catch (err) {
    if (err instanceof TopUpError) err.reclaim = reclaim
    throw err
  }

  // 7. On a card with no owner, its rolls back: after the load, never before
  // it, so a refusal here leaves a load that is done.
  const refresh = await refreshAfterLoad(transceive, {
    hasOwner: args.hasOwner,
    header: args.header,
    onWait: args.onWait,
  })
  return { record: loaded, reclaim, refresh }
}
