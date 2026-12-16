import {
  Amount,
  MintOperationError,
  OutputData,
  Proof,
  SerializedBlindedMessage,
  SerializedBlindedSignature,
  getPubKeyFromPrivKey,
  hasValidDleq,
  hashToCurve,
  isMintOperationError,
} from "@cashu/cashu-ts"
import { Network as NetworkLibGaloy, decodeInvoiceString } from "@galoymoney/client"

import { networkForPaymentRequest } from "../../screens/send-bitcoin-screen/invoice-expiry"
import {
  CardInfo,
  CardProofSlot,
  SlotStatus,
  Transceiver,
  clearSpent,
  getProof,
  getPubkey,
  getCardRecord,
  getSlotStatuses,
  isCurvePoint,
  isProofShaped,
  loadProof,
  toHex,
} from "../cashu-card"
import {
  CardSlotProof,
  buildCardP2PKSecret,
  cardSlotFromProof,
  makeCanonicalCardOutput,
  randomBytes,
  splitPow2,
} from "../cashu-card-outputs"
import { topUpPieces } from "../cashu-card-shape"
import { cardPrefix } from "./keyset-id"
import { sameMint } from "./mint-url"
import { signMintQuote } from "./nut20"
import type { ProofState, TopUpMint } from "./mint"
import type { TopUpStore } from "./store"
import type {
  CardUnit,
  HeldProof,
  TidyRecord,
  TopUpFailure,
  TopUpOutput,
  TopUpRecord,
} from "./types"

/**
 * A card top-up, minted by the app at the mint it is connected to (ENG-616
 * D2): quote → pay the invoice from the user's wallet → mint outputs locked to
 * the card → LOAD_PROOF. No Flash backend call mints anything.
 *
 * Every step saves the record before its outside effect, so an interruption
 * anywhere resumes instead of repeating:
 * - the quote and the blinding data are saved before the invoice is paid;
 * - the mint's own quote state, not the wallet's answer, decides whether the
 *   invoice was paid, and a record that was ever sent for payment is dropped
 *   only once the mint still holds it unpaid well after it expired;
 * - how old a quote is comes from the phone's clock read against itself (the
 *   time since the quote arrived), never from the phone's clock read against
 *   the mint's (`quoteAge`), so a phone running fast or slow neither drops a
 *   payment in flight nor pays late;
 * - a paid quote is minted as soon as the mint says so, card or no card
 *   (`advanceTopUps`): the mint issues a paid quote only until its expiry;
 * - a mint call whose answer was lost is recovered with NUT-09, never by
 *   minting again;
 * - the proofs are saved, DLEQ-checked, before anything is written to the
 *   card, and a resumed load reads the card's inventory and asks the mint
 *   (NUT-07) before it writes, because the card itself accepts the same
 *   proof twice and cannot tell a proof the mint has already paid out;
 * - a spent slot is owed until it settles: CLEAR_SPENT is sent only by
 *   `reclaimSpentSlots`, on the load tap, and only once the mint has settled
 *   every reconstructable spent proof in the same card/mint snapshot (NUT-07 SPENT).
 *
 * Card protocol 2.0 (ENG-675): every output is a format-4 SIG_ALL piece, and
 * each goes on the card with the mint's DLEQ proof beside it (LOAD_PROOF
 * P1 = 1). A card with no owner takes no top-up (`owner-unset`, refused before
 * anything is quoted). A record saved before 2.0 (`cardFormat` 0) holds a 0.x
 * card's pieces: it is kept untouched, and never paid, minted, loaded or
 * dropped here (`needs-update`).
 */

/** forge's NUT-04 limit per quote, for both units. The mint enforces it too. */
export const MAX_TOPUP_AMOUNT = 1_000_000

/**
 * A payment is sent only while enough of its quote's life is left for it to
 * be paid and minted (`payWindowMs`). The mint issues a paid quote only until
 * the quote's `expiry` (Nutshell mint(): "quote expired"), and with
 * MINT_QUOTE_TTL unset that is the invoice's own expiry: phoenixd's for a sat
 * quote, and 60 s for a usd one. Forge's usd invoice is a Flash invoice, and
 * IBEX caps every non-sat receive invoice at 60 s (flash
 * src/domain/bitcoin/lightning/invoice-expiration.ts and
 * src/services/ibex/client.ts; the ENG-555 invoice in the send flow's
 * invoice-expiry.ts is one). A sat payment crosses Lightning to phoenixd. A
 * usd one has no Lightning hop, but it is still two IBEX calls before the
 * quote can be minted, and flash's IBEX client sets no timeout on either: the
 * payment itself (lnInvoicePaymentSend pays through IBEX), then the mint's
 * check of the invoice (Flash's lnInvoicePaymentStatus asks IBEX). So the
 * window is a quarter of the quote's life, at most this and at least
 * MIN_PAY_WINDOW_MS: two minutes for a sat quote, and 40 s for a usd one,
 * which is paid only in its first 20 s. A payment sent later could land with
 * no time left to mint it. A quote never sent for payment is quoted again
 * instead. Counted from before the quote was asked for (`pastPayWindow`).
 */
export const PAY_WINDOW_MS = 2 * 60_000

/** The least time a quote must have left to be paid: see PAY_WINDOW_MS. */
export const MIN_PAY_WINDOW_MS = 40_000

/** How much of a quote's life must be left to pay it, for a quote living `lifeMs`. */
export const payWindowMs = (lifeMs: number): number =>
  Math.max(MIN_PAY_WINDOW_MS, Math.min(PAY_WINDOW_MS, lifeMs / 4))

/**
 * How long past the end of its life a quote the mint still holds unpaid is
 * kept before it is dropped: a payment sent just before the invoice expired
 * can reach the mint after it. Both of `quoteIsDead`'s readings must be this
 * far past the quote's life.
 */
export const EXPIRY_GRACE_MS = 10 * 60_000

export class TopUpError extends Error {
  constructor(
    readonly reason: TopUpFailure,
    message: string,
    /**
     * What the reclaim that ran in the same tap found, when a load was
     * refused after it (`useCardTopUp.load`): a `slots` refusal can then say
     * how many spent slots are still settling at the mint. Set on the
     * engine's own error after the fact, so the stack still names the check
     * that refused.
     */
    public reclaim?: ReclaimResult,
  ) {
    super(message)
    this.name = "TopUpError"
  }
}

/**
 * Failures that asking again will not change: a bad or missing signature, a
 * paid quote the mint no longer issues, a record in the wrong state. The
 * card-free pass stops asking about them; the screen still offers a retry.
 */
const FINAL_FAILURES: readonly TopUpFailure[] = [
  // Minted to this phone (`held`): nothing more for a pass to ask.
  "load-key-changed",
  "needs-update",
  "state",
  "not-found",
  "restore",
  "dleq",
  "mint-mismatch",
  "expired",
]
const isFinal = (err: unknown): err is TopUpError =>
  err instanceof TopUpError && FINAL_FAILURES.includes(err.reason)

/** What the wallet said about the payment. */
export type PayOutcome =
  /** SUCCESS or ALREADY_PAID. */
  | { kind: "paid" }
  /** PENDING: the mint's quote turns PAID when it settles. */
  | { kind: "pending" }
  /**
   * The wallet refused the payment before it executed, or IBEX reported it
   * failed: nothing left the wallet. Only an answer that proves it may read
   * as this (see the wallet's `pay`); anything else is `unknown`.
   *
   * `definitive`: IBEX's own verdict that the payment under this key ran and
   * failed. The server caches it under the key and replays it to every retry
   * (flash src/app/payments/idempotency.ts), so the key can never pay, and a
   * retry answered this way retires it too. A refusal made before anything
   * ran is not cached, and on a retry says nothing about the dispatch before.
   */
  | { kind: "failed"; message?: string; definitive?: boolean }
  /** The dispatch may or may not have executed (a lost answer, a busy key). */
  | { kind: "unknown"; message?: string }

export type PayArgs = {
  walletId: string
  paymentRequest: string
  /** Always sent: a top-up is never paid without its key. */
  idempotencyKey: string
  /** An earlier dispatch under this same key went out; its outcome is unknown. */
  isRetry: boolean
}

export type TopUpDeps = {
  mint: TopUpMint
  store: TopUpStore
  pay: (args: PayArgs) => Promise<PayOutcome>
  now: () => number
  newId: () => string
}

/** What the steps that need neither the wallet nor the card use. */
export type CardFreeDeps = Pick<TopUpDeps, "mint" | "store" | "now">

const toSaved = (output: OutputData): TopUpOutput => ({
  amount: Amount.from(output.blindedMessage.amount).toNumber(),
  secret: new TextDecoder().decode(output.secret),
  r: output.blindingFactor.toString(16).padStart(64, "0"),
  B_: output.blindedMessage.B_,
})

const fromSaved = (saved: TopUpOutput, keysetId: string): OutputData =>
  new OutputData(
    { id: keysetId, amount: Amount.from(saved.amount), B_: saved.B_ },
    BigInt(`0x${saved.r}`),
    new TextEncoder().encode(saved.secret),
  )

const load = async (deps: Pick<TopUpDeps, "store">, id: string): Promise<TopUpRecord> => {
  const record = await deps.store.get(id)
  if (!record) throw new TopUpError("not-found", `top-up ${id} is not saved`)
  return record
}

/** The format of the pieces this app's top-ups make: the 2.0 card's. */
export const CARD_FORMAT = 4

const COMPRESSED_KEY = /^0[23][0-9a-f]{64}$/

/**
 * The key every secret of this record's pieces is built with: the outputs,
 * the mint's proof check, the card-slot rebuild, the proof's Y (NUT-07) and
 * the reclaim's checks. A 2.x card's pieces lock to its key P (`cardPubkey`);
 * a 3.x card's (generation 3) lock to its load key, P + t·G for the date 0
 * (spec/APDU.md at 3.2, Keys per load and LOAD_PROOF P2 bit 1), and a piece
 * locked to P on such a card can never be spent. The ONE place that choice is
 * made: no secret in this engine is built from `cardPubkey` directly.
 */
export const pieceKey = (
  record: Pick<TopUpRecord, "cardPubkey" | "generation" | "loadKey">,
): string => {
  if (record.generation !== 3) {
    if (record.loadKey !== undefined) {
      throw new TopUpError("state", "a load key on a record that is not generation 3")
    }
    return record.cardPubkey
  }
  const key = record.loadKey?.toLowerCase()
  if (!key || !COMPRESSED_KEY.test(key) || key === record.cardPubkey.toLowerCase()) {
    throw new TopUpError("state", "a generation-3 top-up without its card's load key")
  }
  return key
}

/**
 * How many empty places a 3.x top-up leaves for the change of the payments to
 * come (spec/APDU.md at 3.2, Keys per load, "Swap no more than the card will
 * take": "less up to 8 left free for the change").
 */
export const HOLDER3X_CHANGE_ROOM = 8

/**
 * Pieces of `amount`, powers of two, none above `limit`: as many of the
 * largest power of two under the limit as fit, then the rest by its bits.
 * The fewest such pieces (a piece already locked to the card cannot be split
 * by anyone but the mint, so the wallet splits before it mints: LOAD_PROOF).
 */
export const capPieces = (amount: number, limit: number): number[] => {
  let top = 1
  while (top * 2 <= limit) top *= 2
  const whole = Math.floor(amount / top)
  return [...Array(whole).fill(top), ...splitPow2(amount - whole * top)].sort(
    (a, b) => b - a,
  )
}

/** What a 3.x card's check tap read under the PIN, for `prepareTopUp`. */
export type Holder3xRoom = {
  /** GROUP_KEYS for the date 0 (`getLoadKey`): the key every piece locks to. */
  loadKey: string
  /** GET_INFO byte 12: no piece may be above it; 0 is none. */
  dailyLimit: number
  /** GET_INFO P1=4 bytes 57-58, read with the PIN given in the same tap. */
  loadsLeft: number
}

/** A record of this protocol's pieces (`cardFormat` 4), not a 0.x card's. */
export const isCurrentFormat = (record: Pick<TopUpRecord, "cardFormat">): boolean =>
  record.cardFormat === CARD_FORMAT

/**
 * A record saved before card protocol 2.0 is refused by every step that
 * would pay, mint, load or drop it: its pieces are a 0.x card's, and an
 * operator sweeps them (architect's decision 8).
 */
const refuseOldFormat = (record: TopUpRecord): TopUpRecord => {
  if (!isCurrentFormat(record)) {
    throw new TopUpError(
      "needs-update",
      "this top-up was made for a card that needs an update: it is kept for a human",
    )
  }
  return record
}

/**
 * Whether a saved top-up is the mint's in hand. A quote, its payment and its
 * proofs exist only at the mint that issued them (`mintUrl`), and each card
 * is topped up at its own mint (`mintOfCard`, ENG-787), so a store can hold
 * top-ups of several mints at once.
 * Compared as mints, not strings (`sameMint`): a production record must
 * never be orphaned by a cosmetic edit to `CASHU_MINT_URL`.
 */
const ofThisMint = (record: TopUpRecord, mint: Pick<TopUpMint, "url">): boolean =>
  sameMint(record.mintUrl, mint.url)

/**
 * `load`, refused for a top-up another mint issued: never asked about, paid,
 * minted or dropped through the wrong mint, where its quote is unknown. The
 * record is left as it is, for when its own mint is back in hand.
 */
const loadForMint = async (
  deps: Pick<TopUpDeps, "store" | "mint">,
  id: string,
): Promise<TopUpRecord> => {
  const record = await load(deps, id)
  if (!ofThisMint(record, deps.mint)) {
    throw new TopUpError("state", "the top-up belongs to another mint")
  }
  return refuseOldFormat(record)
}

/*
 * How old a quote is. The quote's `expiry` is on the mint's clock, and a
 * phone's clock can be minutes or hours from it, either way. Read against
 * the phone's clock, a fresh quote on a phone two hours fast looks long dead,
 * and on a phone half an hour slow a quote about to expire looks half an hour
 * younger. So the engine judges a quote by its age on the phone's own clock:
 * the time since the quote arrived (`quoteAge`), against the quote's life as
 * the mint states it (`lifeMs`). The mint issued the invoice before the quote
 * arrived, so the age never overstates, whatever the offset, as long as the
 * clock does not move between the two readings (the send flow's
 * `isInvoiceExpired` reasons the same way). The mint's `expiry` read on the
 * phone's clock (`pastMintExpiry`) decides nothing alone; it only holds back
 * a verdict the age alone must not give, as `isInvoiceExpired` does. The pay
 * window, whose harmful verdict is "there is time", counts from just before
 * the quote was asked for instead (`requestedAt`): the invoice is never older
 * than that, so the time the quote took to arrive counts against paying it.
 */

/** The time since the record's quote arrived, in ms, on the phone's clock alone. */
const quoteAge = (record: TopUpRecord, now: number): number => now - record.quote.quotedAt

/**
 * The phone's clock past the mint's `expiry` and `marginMs`. Right only while
 * the phone's clock agrees with the mint's. It holds back a verdict the age
 * alone would give after a clock correction: a phone slow when the quote
 * arrived and set right since reads the quote as older than it is.
 */
const pastMintExpiry = (record: TopUpRecord, now: number, marginMs: number): boolean =>
  record.quote.expiry !== null && now > record.quote.expiry * 1000 + marginMs

/**
 * Too little of the quote's life is left to send a payment for it: judged by
 * the time since the quote was asked for alone, which the invoice's age never
 * exceeds. Here the harmful verdict is "there is time", so the mint's
 * `expiry` read on the phone's clock may neither hold this back (a phone
 * running slow would pay late) nor fire it alone (a phone running fast could
 * never pay). A clock that went back since the quote was asked for hides how
 * old the quote is, so such a quote is not paid either.
 */
const pastPayWindow = (record: TopUpRecord, now: number): boolean => {
  const { lifeMs, requestedAt } = record.quote
  if (lifeMs === null) return false
  const age = now - requestedAt
  return !(age >= 0 && age <= lifeMs - payWindowMs(lifeMs))
}

/**
 * The quote's expiry has passed, so the mint refuses to issue it now, paid or
 * not: read from the clocks, for a mint call that got no answer. A refusal
 * the mint gave decides alone (`refusedAsExpired`). The harmful verdict is
 * yes (the top-up stops being minted), so both readings must agree, as in
 * `quoteIsDead`.
 */
const quoteExpired = (record: TopUpRecord, now: number): boolean =>
  record.quote.lifeMs !== null &&
  quoteAge(record, now) > record.quote.lifeMs &&
  pastMintExpiry(record, now, 0)

/** NUT error code 20007: "Quote is expired". */
const QUOTE_EXPIRED_CODE = 20007

/**
 * The mint's own refusal to issue a paid quote past its expiry, which it will
 * repeat, whatever either clock reads. Nutshell main raises it as
 * QuoteExpiredError, code 20007; 0.20.3 raised a TransactionError with the
 * same "quote expired" detail and code 11000 (cashu/mint/ledger.py mint() at
 * either). Both are read as this, whichever one forge's private 0.20.3.1
 * build carries.
 */
const refusedAsExpired = (err: MintOperationError): boolean =>
  err.code === QUOTE_EXPIRED_CODE || /quote (is )?expired/i.test(err.message)

/**
 * Nothing can pay the quote's invoice any more, not even a payment sent just
 * before it expired. A record is dropped on this, so both readings must
 * agree: the quote's age past its life and the grace, and the phone's clock
 * past the mint's `expiry` and the grace. A phone running fast or slow is
 * judged by the age; a slow one drops the quote only once its own clock
 * passes the expiry too. A quote with no expiry never dies.
 */
export const quoteIsDead = (record: TopUpRecord, now: number): boolean =>
  record.quote.lifeMs !== null &&
  quoteAge(record, now) > record.quote.lifeMs + EXPIRY_GRACE_MS &&
  pastMintExpiry(record, now, EXPIRY_GRACE_MS)

/**
 * A payment of this record went out at some point (`everDispatched`; a
 * record whose retry flag is up was sent too, whatever else it says).
 */
const everSent = (record: TopUpRecord): boolean =>
  record.payment.everDispatched || record.payment.dispatched

/**
 * The fewest slots a top-up of `amount` takes: one per power of two in it. A
 * top-up takes more, up to the slots empty now, to shape the card
 * (`topUpPieces`); the slots a saved one holds are counted from its real
 * outputs.
 */
export const slotsNeeded = (amount: number): number => splitPow2(amount).length

/**
 * Whether a saved top-up holds a claim on its card: anything paid, or whose
 * payment may be out right now. A quote whose last dispatch was provably
 * refused, or that was never sent, holds none: no payment of it is out.
 */
const holdsCard = (record: TopUpRecord): boolean =>
  record.state !== "loaded" && (record.state !== "quoted" || record.payment.dispatched)

/** A card's unfinished top-ups: those that hold a claim on it (`holdsCard`). */
const holdingCard = (records: TopUpRecord[], cardPubkey: string): TopUpRecord[] => {
  const pubkey = cardPubkey.toLowerCase()
  return records.filter((r) => r.cardPubkey === pubkey && holdsCard(r))
}

/**
 * The pieces a card's unfinished top-ups will put on it: their outputs'
 * amounts. A new top-up shapes the card as it will be once they are loaded.
 */
const committedPieces = (records: TopUpRecord[], cardPubkey: string): number[] =>
  holdingCard(records, cardPubkey).flatMap((r) => r.outputs.map((o) => o.amount))

/**
 * What a card's unfinished top-ups already hold of it: the empty slots their
 * proofs will take (all of them, even for a load cut part way), and their
 * units. A new top-up is sized against what is left, and may only be in the
 * unit they are in (ENG-616 D1: a card never holds two units).
 *
 * A card's unfinished tidies (ENG-702) hold its slots too: their change goes
 * into empty slots, and their burned inputs free none until the mint has
 * settled them. Every tidy still owed counts, whatever its state.
 */
export const cardCommitments = (
  records: TopUpRecord[],
  cardPubkey: string,
  tidies: readonly TidyRecord[] = [],
): { slots: number; units: CardUnit[] } => {
  const holding = holdingCard(records, cardPubkey)
  const pubkey = cardPubkey.toLowerCase()
  const tidySlots = tidies
    .filter((t) => t.cardPubkey === pubkey && tidyOwed(t))
    .reduce((sum, t) => sum + t.outputs.length, 0)
  return {
    slots: holding.reduce((sum, r) => sum + r.outputs.length, 0) + tidySlots,
    units: [...new Set(holding.map((r) => r.unit))],
  }
}

/**
 * A tidy whose change may still go onto the card: anything not finished.
 * One `needs-card` is kept for a human, and its change will never come.
 */
export const tidyOwed = (record: TidyRecord): boolean =>
  record.state === "planned" || record.state === "signed" || record.state === "swapped"

export type PrepareArgs = {
  cardPubkey: string
  unit: CardUnit
  amount: number
  walletId: string
  /**
   * The card as last read: whether it has an owner, its empty slots, the
   * unit of the value it holds (none when it is empty), and `reclaimable`,
   * the spent slots the load tap will free first (`reclaimPlan`: every one of
   * them, or none). Spent slots are never room by themselves: a spent slot is
   * owed until it settles at the mint (cashucard/cashucard spec/CARD-FILE.md, "Why
   * `spent` is required"), and only the mint's word (NUT-07 SPENT) on all of
   * them makes them room. A card with no owner takes no load (LOAD_PROOF
   * answers 6A90), so it takes no top-up either.
   *
   * Reclaimable slots count toward whether the top-up fits at its fewest
   * pieces, never toward its shape: the shape's extra pieces go only into
   * slots empty now, so a reclaim the load tap cannot make (a burn at an
   * offline till leaves a spent slot unsettled) costs no more than it did
   * before the card was shaped.
   */
  card: Pick<CardInfo, "empty" | "hasOwner"> & {
    /**
     * The protocol major the card answered (`CardInfo.major`): 2 or 3. Required,
     * so no caller can leave out what decides the pieces' lock: a 3.x card
     * without `holder3x` is refused, and so is a 2.x card with it.
     */
    major: number
    unit?: CardUnit
    reclaimable?: number
    /**
     * The card's unspent pieces' amounts as last read (`CashuCardInfo.pieces`),
     * or undefined when the slot read was lost. The top-up's denominations
     * fill the gaps of these and of the card's unfinished top-ups
     * (`topUpPieces`); without them the amount is shaped on its own.
     */
    pieces?: readonly number[]
  }
  /**
   * A 3.x card (generation 3): what its check tap read under the PIN. The
   * pieces lock to `loadKey`, are sat only, none above the day's limit, no
   * more than the card loads today, and leave `HOLDER3X_CHANGE_ROOM` places
   * free. Such a card takes a load under its PIN with or without an owner
   * (LOAD_PROOF: "a PIN set and given in this tap, on a card with an owner
   * or none"), so `hasOwner` is not asked.
   */
  holder3x?: Holder3xRoom
}

/**
 * How long a quote lives, in ms: from its invoice's bolt11 timestamp to the
 * quote's `expiry`, both from the mint's side. Undefined when the invoice
 * cannot be read, or states no issue time before the expiry.
 */
const quoteLifeMs = (request: string, expiry: number): number | undefined => {
  const network = networkForPaymentRequest(request)
  if (!network) return undefined
  try {
    const { timestamp } = decodeInvoiceString(request, network as NetworkLibGaloy)
    if (typeof timestamp !== "number" || !(timestamp < expiry)) return undefined
    return (expiry - timestamp) * 1000
  } catch {
    return undefined
  }
}

/**
 * A NUT-04 quote locked (NUT-20) to a fresh key only this app holds, checked
 * to be the quote that was asked for, with the phone's clock just before it
 * was asked for and at its arrival, and its life, so its age can be told
 * later (`pastPayWindow`, `quoteAge`).
 */
const lockedQuote = async (
  deps: Pick<TopUpDeps, "mint" | "now">,
  unit: CardUnit,
  amount: number,
): Promise<Pick<TopUpRecord, "quote" | "lockKey">> => {
  const lockKey = randomBytes(32)
  const lockPubkey = toHex(getPubKeyFromPrivKey(lockKey))
  const requestedAt = deps.now()
  const quote = await deps.mint.createQuote({ unit, amount, pubkey: lockPubkey })
  const quotedAt = deps.now()
  if (
    quote.unit !== unit ||
    quote.amount !== amount ||
    quote.state !== "UNPAID" ||
    (quote.pubkey !== undefined && quote.pubkey !== lockPubkey)
  ) {
    throw new TopUpError("quote", "the mint quoted something other than what was asked")
  }
  const lifeMs = quote.expiry === null ? null : quoteLifeMs(quote.request, quote.expiry)
  if (lifeMs === undefined) {
    // Without it the quote's age could be told only by comparing the
    // phone's clock with the mint's, which is what `quoteAge` avoids.
    throw new TopUpError("quote", "the mint's invoice does not say when it was issued")
  }
  return {
    quote: {
      id: quote.quote,
      request: quote.request,
      expiry: quote.expiry,
      requestedAt,
      quotedAt,
      lifeMs,
    },
    lockKey: toHex(lockKey),
  }
}

/**
 * Quote the top-up and build its outputs, and save both before anything is
 * paid. Nothing here moves money: an interruption before the save leaves an
 * unpaid quote at the mint and nothing else.
 */
export async function prepareTopUp(
  deps: TopUpDeps,
  args: PrepareArgs,
): Promise<TopUpRecord> {
  const { amount, unit } = args
  const h3 = args.holder3x
  // Before anything is quoted or paid: the lock follows the card's protocol.
  // A 3.x card's pieces locked to P could never be loaded, and are lost.
  if (args.card.major !== 2 && args.card.major !== 3) {
    throw new TopUpError("state", `no top-up for a card of protocol ${args.card.major}`)
  }
  if (args.card.major === 3 && !h3) {
    throw new TopUpError("state", "a 3.x eCash Card's top-up needs its check tap")
  }
  if (args.card.major === 2 && h3) {
    throw new TopUpError("state", "a 2.x card's top-up never takes a 3.x check")
  }
  // Before anything is quoted or paid: an ownerless 2.x card refuses every load.
  if (!h3 && !args.card.hasOwner) {
    throw new TopUpError("owner-unset", "the card has no owner: set it up first")
  }
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_TOPUP_AMOUNT) {
    throw new TopUpError("amount", `a top-up is 1 to ${MAX_TOPUP_AMOUNT}, got ${amount}`)
  }
  const cardPubkey = args.cardPubkey.toLowerCase()
  // The record's lock, settled before anything else: P for a 2.x card, the
  // load key for a 3.x one (`pieceKey` refuses a missing or malformed one).
  const lock = h3
    ? { generation: 3 as const, loadKey: h3.loadKey.toLowerCase() }
    : ({} as { generation?: 3; loadKey?: string })
  const key = pieceKey({ cardPubkey, ...lock })
  if (h3) {
    // The unit byte LOAD_PROOF P2=03 sends is 00, sat (the keyset table's and
    // GET_CARD byte 2's labels): a 3.x top-up is sat, or nothing.
    if (unit !== "sat") {
      throw new TopUpError("unit", "a 3.x eCash Card is topped up in sat only")
    }
    const counts = [h3.dailyLimit, h3.loadsLeft]
    if (counts.some((n) => !Number.isSafeInteger(n) || n < 0)) {
      throw new TopUpError("state", "the card's day's limit or loads left are unreadable")
    }
  }
  const records = await deps.store.list()
  const committed = cardCommitments(records, cardPubkey, await deps.store.tidies.list())
  const units = [...committed.units, ...(args.card.unit ? [args.card.unit] : [])]
  if (units.some((held) => held !== unit)) {
    throw new TopUpError(
      "unit",
      `the card holds, or is being topped up in, ${units.join(", ")}: not ${unit}`,
    )
  }
  // A 3.x card keeps places free for the change of the payments to come.
  const changeRoom = h3 ? HOLDER3X_CHANGE_ROOM : 0
  const room =
    args.card.empty + (args.card.reclaimable ?? 0) - committed.slots - changeRoom
  const limit = h3?.dailyLimit ?? 0
  // The fewest slots: anything that fit before the card was shaped still fits.
  // On a 3.x card with a day's limit, the fewest pieces none above it.
  const needed = limit > 0 ? capPieces(amount, limit).length : slotsNeeded(amount)
  if (needed > room) {
    throw new TopUpError(
      "slots",
      `the top-up needs ${needed} slots and the card has ${Math.max(room, 0)} free`,
    )
  }
  // The pieces the card still loads today, less those this card's unfinished
  // top-ups will load: a load past them is 6A8F, with nothing written.
  const loadable = h3 ? h3.loadsLeft - committed.slots : Infinity
  if (needed > loadable) {
    throw new TopUpError(
      "limit",
      `the top-up needs ${needed} pieces and the card loads ${Math.max(
        loadable,
        0,
      )} more today`,
    )
  }
  // The card as it will be: its pieces as last read and its unfinished top-ups'.
  const existing = args.card.pieces && [
    ...args.card.pieces,
    ...committedPieces(records, cardPubkey),
  ]
  // Shaped only into the slots empty now. A reclaimable slot is free only if
  // the load tap's all-or-nothing CLEAR_SPENT goes through, and a burn at an
  // offline till between now and that tap stops it (`loadTopUp` then refuses
  // on slots). So the reclaim is leaned on only where the fewest pieces need
  // it, as before shaping: the extra pieces never are.
  const shapeRoom = Math.min(
    loadable,
    Math.max(needed, Math.min(room, args.card.empty - committed.slots - changeRoom)),
  )
  // Largest first, the order a record's outputs have always had.
  let pieces = topUpPieces(amount, existing, shapeRoom).reverse()
  // No piece above the day's limit (LOAD_PROOF 6A8F: such a piece is never
  // taken, and once locked to the card only the mint can split it).
  if (limit > 0 && pieces.some((piece) => piece > limit)) {
    pieces = capPieces(amount, limit)
  }
  if (
    h3 &&
    (pieces.length > room ||
      pieces.length > loadable ||
      (limit > 0 && pieces.some((piece) => piece > limit)) ||
      pieces.reduce((sum, piece) => sum + piece, 0) !== amount)
  ) {
    throw new TopUpError("state", "the 3.x top-up's pieces break the card's rules")
  }
  const keyset = await deps.mint.activeKeyset(unit)
  const outputs = pieces.map((piece) => makeCanonicalCardOutput(piece, keyset.id, key))
  const { quote, lockKey } = await lockedQuote(deps, unit, amount)
  const at = deps.now()
  return deps.store.put({
    version: 2,
    cardFormat: CARD_FORMAT,
    id: deps.newId(),
    cardPubkey,
    ...lock,
    mintUrl: deps.mint.url,
    unit,
    amount,
    keysetId: keyset.id,
    quote,
    lockKey,
    outputs: outputs.map(toSaved),
    payment: {
      walletId: args.walletId,
      idempotencyKey: deps.newId(),
      dispatched: false,
      everDispatched: false,
    },
    loadStarted: false,
    state: "quoted",
    createdAt: at,
    updatedAt: at,
  })
}

/**
 * A new quote for a record whose quote has too little life left and was never
 * sent for payment (so nothing can pay the old one). The saved outputs are
 * kept: the old quote is never minted, so nothing else signs them.
 */
const requote = async (deps: TopUpDeps, record: TopUpRecord): Promise<TopUpRecord> => {
  const fresh = await lockedQuote(deps, record.unit, record.amount)
  return deps.store.update(record.id, (r) => {
    if (r.state !== "quoted" || everSent(r) || r.quote.id !== record.quote.id) {
      throw new TopUpError("state", "the top-up changed while it was quoted again")
    }
    return {
      ...r,
      ...fresh,
      // A new invoice is a new payment.
      payment: { ...r.payment, idempotencyKey: deps.newId() },
    }
  })
}

export type PayResult =
  | { status: "paid" }
  | { status: "pending" }
  | { status: "failed"; message?: string }
  | { status: "unknown"; message?: string }
  /**
   * Not sent: the quote has too little life left to be paid and minted, and
   * either an earlier dispatch rules out quoting again (the record stays
   * until the mint says whether that dispatch landed), or a fresh quote has
   * too little life too.
   */
  | { status: "expired" }

/**
 * The mint holds the quote's invoice as paid (any state but UNPAID): saved at
 * once, so nothing reads this top-up as unpaid again (a Dismiss, a card-free
 * pass). Only a record still quoted on that same quote changes.
 */
const markPaid = (
  deps: Pick<TopUpDeps, "store">,
  record: TopUpRecord,
): Promise<TopUpRecord> =>
  deps.store.update(record.id, (r) =>
    r.state === "quoted" && r.quote.id === record.quote.id ? { ...r, state: "paid" } : r,
  )

/**
 * Pay the quote's invoice from the record's wallet. The mint is asked first:
 * an invoice it already holds as paid is never paid again, whatever the
 * wallet said last time. A quote near its expiry is never paid: a first
 * payment gets a new quote, checked again before it is paid, and a retry is
 * refused.
 */
export async function payTopUp(
  deps: TopUpDeps,
  id: string,
): Promise<{ record: TopUpRecord; result: PayResult }> {
  let record = await loadForMint(deps, id)
  if (record.state !== "quoted") return { record, result: { status: "paid" } }

  if ((await deps.mint.quoteState(record.quote.id)) !== "UNPAID") {
    record = await markPaid(deps, record)
    return { record, result: { status: "paid" } }
  }

  if (pastPayWindow(record, deps.now())) {
    if (everSent(record)) return { record, result: { status: "expired" } }
    record = await requote(deps, record)
    // A quote whose whole life is shorter than MIN_PAY_WINDOW_MS, one that
    // took too long to arrive, or a clock that moved while it was quoted, is
    // not paid either.
    if (pastPayWindow(record, deps.now())) {
      return { record, result: { status: "expired" } }
    }
  }

  const isRetry = record.payment.dispatched
  if (!isRetry) {
    record = await deps.store.update(id, (r) => ({
      ...r,
      payment: { ...r.payment, dispatched: true, everDispatched: true },
    }))
  }

  let outcome: PayOutcome
  try {
    outcome = await deps.pay({
      walletId: record.payment.walletId,
      paymentRequest: record.quote.request,
      idempotencyKey: record.payment.idempotencyKey,
      isRetry,
    })
  } catch (err) {
    // A thrown dispatch may still have executed: the next attempt asks the
    // mint first and retries with the same key.
    return {
      record,
      result: {
        status: "unknown",
        message: err instanceof Error ? err.message : undefined,
      },
    }
  }

  switch (outcome.kind) {
    case "paid":
      record = await deps.store.update(id, (r) =>
        r.state === "quoted" ? { ...r, state: "paid" } : r,
      )
      return { record, result: { status: "paid" } }
    case "pending":
      return { record, result: { status: "pending" } }
    case "unknown":
      return { record, result: { status: "unknown", message: outcome.message } }
    case "failed":
      if (isRetry && !outcome.definitive) {
        // This dispatch was refused before it ran, and says nothing about the
        // earlier one whose answer was lost: it may still land. The server's
        // contract is that such an answer is retried under the SAME key
        // (flash src/app/payments/idempotency.ts), so this stays a retry of it.
        return { record, result: { status: "unknown", message: outcome.message } }
      }
      // Nothing is out under this key: its only dispatch was refused before
      // it ran, or IBEX's verdict on the key is that the payment failed (the
      // server caches that verdict and replays it to every retry under the
      // key, so the key can never pay). A fresh key for the next attempt.
      // `everDispatched` stays: see `cancelTopUp`.
      record = await deps.store.update(id, (r) => ({
        ...r,
        payment: { ...r.payment, idempotencyKey: deps.newId(), dispatched: false },
      }))
      return { record, result: { status: "failed", message: outcome.message } }
  }
}

const restoreSignatures = async (
  deps: Pick<TopUpDeps, "mint">,
  messages: SerializedBlindedMessage[],
): Promise<SerializedBlindedSignature[]> => {
  const restored = await deps.mint.restore(messages)
  return messages.map((message) => {
    const index = restored.outputs.findIndex((output) => output.B_ === message.B_)
    if (index < 0 || !restored.signatures[index]) {
      throw new TopUpError("restore", "the mint returned no signature for an output")
    }
    return restored.signatures[index]
  })
}

type MintResult = { record: TopUpRecord; status: "minted" | "waiting" }

/** Said of a record minted to this phone (`held`): it never goes to the card. */
const heldError = (): TopUpError =>
  new TopUpError(
    "load-key-changed",
    "this eCash Card's load key changed before the top-up was minted: it was minted to this phone instead",
  )

/** Signatures checked and unblinded into proofs, or nothing kept. */
const unblindChecked = (
  outputs: OutputData[],
  signatures: SerializedBlindedSignature[],
  keyset: Parameters<OutputData["toProof"]>[1],
): Proof[] => {
  let proofs: Proof[]
  try {
    // toProof itself refuses a DLEQ proof that is present and wrong.
    proofs = outputs.map((output, i) => output.toProof(signatures[i], keyset))
  } catch (err) {
    throw new TopUpError(
      "dleq",
      `the mint's signature failed verification: ${
        err instanceof Error ? err.message : err
      }`,
    )
  }
  // And a signature that carries no DLEQ proof at all is refused here.
  if (!proofs.every((proof) => hasValidDleq(proof, keyset, { require: true }))) {
    throw new TopUpError("dleq", "a signature came without a valid DLEQ proof")
  }
  return proofs
}

/**
 * The signatures on `messages` for a quote the mint said is `quoteState`:
 * minted under the record's NUT-20 key while PAID, else (ISSUED, or a mint
 * call whose answer was lost) restored through NUT-09. `undefined` while a
 * mint call for the quote is running (PENDING).
 */
const signaturesFor = async (
  deps: CardFreeDeps,
  record: TopUpRecord,
  { quoteState, messages }: { quoteState: string; messages: SerializedBlindedMessage[] },
): Promise<SerializedBlindedSignature[] | undefined> => {
  if (quoteState !== "PAID") return restoreSignatures(deps, messages)
  if (!record.lockKey) {
    throw new TopUpError("state", "the quote's lock key is missing")
  }
  try {
    return await deps.mint.mint({
      quote: record.quote.id,
      outputs: messages,
      signature: signMintQuote(record.lockKey, record.quote.id, messages),
    })
  } catch (err) {
    // A mint call whose answer was lost leaves the quote ISSUED: the
    // signatures come back through NUT-09, not through a second mint.
    const after = await deps.mint.quoteState(record.quote.id)
    if (after === "PENDING") return undefined
    if (after !== "ISSUED") {
      // Nutshell refuses to mint a paid quote once its expiry has passed,
      // and will keep refusing: the value is at the mint, out of reach.
      // Only a call that got no answer from the mint is judged by the clocks.
      const expired = isMintOperationError(err)
        ? refusedAsExpired(err)
        : quoteExpired(record, deps.now())
      if (after === "PAID" && expired) {
        throw new TopUpError(
          "expired",
          "the mint no longer issues this paid quote: its expiry has passed",
        )
      }
      throw err
    }
    return restoreSignatures(deps, messages)
  }
}

/**
 * A key-changed record (`keyChangedAt`) whose quote was still paid, not
 * issued: the card's outputs lock to a load key the card no longer holds, so
 * the mint is asked to sign fresh outputs this phone makes (no lock) under
 * the record's NUT-20 key. They are saved before the mint is asked, so a cut
 * after the mint signs and before the proofs are kept asks for these same
 * outputs again (NUT-09), never new ones. Ends `held`, with the proofs kept
 * in this phone's store; the card gets nothing.
 */
const mintToPhone = async (
  deps: CardFreeDeps,
  read: TopUpRecord,
  quoteState: string,
): Promise<MintResult> => {
  const keyset = await deps.mint.keyset(read.keysetId)
  const record = read.phoneOutputs
    ? read
    : await deps.store.update(read.id, (r) =>
        r.phoneOutputs
          ? r
          : {
              ...r,
              phoneOutputs: OutputData.createRandomData(r.amount, keyset).map(toSaved),
            },
      )
  const outputs = (record.phoneOutputs ?? []).map((saved) =>
    fromSaved(saved, record.keysetId),
  )
  const messages = outputs.map((output) => output.blindedMessage)
  const signatures = await signaturesFor(deps, record, { quoteState, messages })
  if (!signatures) return { record, status: "waiting" }
  const proofs = unblindChecked(outputs, signatures, keyset)
  const held: HeldProof[] = proofs.map((proof) => ({
    id: proof.id,
    amount: Amount.from(proof.amount).toNumber(),
    secret: proof.secret,
    C: proof.C,
  }))
  const total = held.reduce((sum, proof) => sum + proof.amount, 0)
  if (total !== record.amount || held.some((proof) => proof.id !== record.keysetId)) {
    throw new TopUpError(
      "mint-mismatch",
      "the mint signed something other than what was paid",
    )
  }
  await deps.store.update(record.id, (r) => ({
    ...r,
    heldProofs: held,
    // Nothing else can be minted from the quote now.
    lockKey: undefined,
    mintRefused: undefined,
    state: "held",
  }))
  throw heldError()
}

const mintAttempt = async (deps: CardFreeDeps, id: string): Promise<MintResult> => {
  const read = await load(deps, id)
  if (read.state === "held") throw heldError()
  if (read.state === "minted" || read.state === "loaded") {
    return { record: read, status: "minted" }
  }
  const quoteState = await deps.mint.quoteState(read.quote.id)
  // UNPAID: the payment has not reached the mint.
  if (quoteState === "UNPAID") return { record: read, status: "waiting" }
  // Any other state means the invoice was paid: saved before anything else.
  const record = read.state === "quoted" ? await markPaid(deps, read) : read
  // Still quoted: quoted again since it was read, and the next ask is about
  // its new quote.
  if (record.state === "quoted") return { record, status: "waiting" }
  // PENDING: a mint call for this quote is running right now, and ends
  // ISSUED or PAID again.
  if (quoteState === "PENDING") return { record, status: "waiting" }
  // The card's load key changed before the quote was issued: never minted to
  // the card's outputs now. One already issued to them (no `phoneOutputs`) is
  // only restored below, still locked to the old key, and stays flagged.
  if (isKeyChanged(record) && (quoteState === "PAID" || record.phoneOutputs)) {
    return mintToPhone(deps, record, quoteState)
  }

  const outputs = record.outputs.map((saved) => fromSaved(saved, record.keysetId))
  const messages = outputs.map((output) => output.blindedMessage)
  const signatures = await signaturesFor(deps, record, { quoteState, messages })
  if (!signatures) return { record, status: "waiting" }

  const keyset = await deps.mint.keyset(record.keysetId)
  const proofs = unblindChecked(outputs, signatures, keyset)
  // Each proof must rebuild under the record's lock (`pieceKey`): its load key
  // on a 3.x card, never P.
  const slots = proofs.map((proof) => cardSlotFromProof(proof, pieceKey(record)))
  const total = slots.reduce((sum, slot) => sum + slot.amount, 0)
  if (
    total !== record.amount ||
    slots.some((slot) => slot.keysetId !== record.keysetId)
  ) {
    throw new TopUpError(
      "mint-mismatch",
      "the mint signed something other than what was paid",
    )
  }
  const saved = await deps.store.update(id, (r) => ({
    ...r,
    proofs: slots,
    // Nothing else can be minted from the quote now.
    lockKey: undefined,
    mintRefused: undefined,
    state: "minted",
  }))
  return { record: saved, status: "minted" }
}

/**
 * One mint of a top-up. A refusal the mint will repeat is saved on the paid
 * record (`mintRefused`), so the card-free pass stops asking the mint about
 * it; only the user asks again.
 */
const mintOnce = async (deps: CardFreeDeps, id: string): Promise<MintResult> => {
  // Refused before the try: a top-up of another mint is not the mint's to
  // refuse, and must not be saved as `mintRefused`, which would stop every
  // later pass once its own mint is back.
  await loadForMint(deps, id)
  try {
    return await mintAttempt(deps, id)
  } catch (err) {
    if (isFinal(err) && err.reason !== "not-found") {
      const { reason } = err
      await deps.store
        .update(id, (r) => (r.state === "paid" ? { ...r, mintRefused: reason } : r))
        // Unsaved, the next pass asks the mint once more: no harm.
        .catch(() => undefined)
    }
    throw err
  }
}

// One mint of a top-up at a time in this app: the screen and the card-free
// pass can both reach for the same record.
const minting = new Map<string, Promise<MintResult>>()

/**
 * Get the mint's signatures on the saved outputs and turn them into card
 * proofs. `waiting` while the mint has not seen the payment. Every proof is
 * DLEQ-checked against the mint's published key and checked to rebuild on
 * this card before it is saved; nothing that fails either check is kept.
 * Needs no card: run it as soon as the mint may say PAID. A top-up another
 * mint issued is refused (`state`), and left as it is.
 */
export function mintTopUp(deps: CardFreeDeps, id: string): Promise<MintResult> {
  const running = minting.get(id)
  if (running) return running
  const run = mintOnce(deps, id).finally(() => minting.delete(id))
  minting.set(id, run)
  return run
}

/** One record's card-free step. Resolves whether a payment for it may still land. */
const advanceOne = async (deps: CardFreeDeps, record: TopUpRecord): Promise<boolean> => {
  // A refusal the mint will repeat: asked again only when the user asks
  // (Finish), never by a pass.
  if (record.mintRefused) return false
  try {
    if (record.state === "quoted") {
      const state = await deps.mint.quoteState(record.quote.id)
      if (state === "UNPAID") {
        // Watched closely only while a payment of it may be out right now; a
        // quote whose last dispatch was refused is still checked on every
        // pass, in case that answer was wrong.
        if (!quoteIsDead(record, deps.now())) return record.payment.dispatched
        await deps.store.removeIf(
          record.id,
          (r) => r.state === "quoted" && r.quote.id === record.quote.id,
        )
        return false
      }
      // Any other state: the mint holds it paid. `mintTopUp` saves it as
      // paid before it mints (`markPaid`), so a mint that fails, a quote past
      // its expiry say, leaves a paid top-up, never a quote read as unpaid.
    }
    const { status } = await mintTopUp(deps, record.id)
    return status === "waiting" && !quoteIsDead(record, deps.now())
  } catch (err) {
    // A refusal the mint will repeat is saved (`mintRefused`) and waits for
    // the user; anything else is asked again while the quote can still be
    // minted.
    return !isFinal(err) && !quoteIsDead(record, deps.now())
  }
}

/**
 * Move every saved top-up forward that needs no card, and drop the quotes
 * nobody can pay any more. Run on launch, on foreground, while a payment may
 * still land, and when the card screen is focused:
 * - a paid top-up (or a sent quote the mint now holds as paid, saved as paid
 *   first) is minted at once, so its proofs are saved while the mint still
 *   issues the quote;
 * - a quote the mint still holds unpaid past its life and `EXPIRY_GRACE_MS`
 *   (`quoteIsDead`) is dropped, lock key and all: nothing can pay it now;
 * - a paid top-up the mint refused in a way it will repeat (`mintRefused`)
 *   is left for the user, and never asked about again by a pass.
 * Minted and loaded top-ups need the card and are left alone, and so is a
 * top-up another mint issued (`ofThisMint`). A mint that cannot be reached is
 * asked again on the next pass.
 *
 * Resolves how many top-ups are still waiting on a payment that may land,
 * so the caller knows whether to ask again.
 */
export async function advanceTopUps(deps: CardFreeDeps): Promise<{ waiting: number }> {
  const records = (await deps.store.list()).filter(
    (record) =>
      (record.state === "quoted" || record.state === "paid") &&
      ofThisMint(record, deps.mint) &&
      // A 0.x card's top-up is left for a human: never asked about, minted or dropped.
      isCurrentFormat(record),
  )
  let waiting = 0
  // One record at a time, gently: forge rate-limits its API per IP.
  for (const record of records) {
    if (await advanceOne(deps, record)) waiting += 1
  }
  return { waiting }
}

/** Y = hash_to_curve(secret): how the mint knows a proof (NUT-00, NUT-07). */
export const proofY = (nonce: string, key: string): string =>
  toHex(
    hashToCurve(new TextEncoder().encode(buildCardP2PKSecret(nonce, key))).toBytes(true),
  )

/** Mint verdicts keyed by the complete card, mint and proof snapshot. */
export type ReclaimVerdicts = ReadonlyMap<string, ProofState>
export type ReclaimContext = { mintUrl: string; cardPubkey: string }
type ReclaimProof = Pick<
  CardProofSlot,
  "slot" | "keysetId" | "amount" | "nonce" | "C" | "date"
>

const reclaimMintKey = (url: string): string => {
  try {
    const parsed = new URL(url)
    parsed.pathname = parsed.pathname.replace(/\/+$/, "")
    return parsed.href
  } catch {
    return url
  }
}

export const reclaimProofKey = (
  mintUrl: string,
  cardPubkey: string,
  slot: ReclaimProof,
): string =>
  JSON.stringify([
    reclaimMintKey(mintUrl),
    cardPubkey.toLowerCase(),
    slot.slot,
    slot.keysetId.slice(0, 16).toLowerCase(),
    slot.amount,
    slot.nonce.toLowerCase(),
    slot.C.toLowerCase(),
    slot.date,
  ])

/** Query only exactly reconstructable date-zero proofs before the NFC tap. */
export async function reclaimVerdicts(
  deps: Pick<TopUpDeps, "mint">,
  cardPubkey: string,
  spentSlots: readonly CardProofSlot[],
  /**
   * The key the card's date-0 pieces lock to: P on a 2.x card (the default),
   * and on a 3.x card its load key, `pieceKey` of a generation-3 record or
   * GROUP_KEYS for the date 0. The verdicts stay keyed by the card, P.
   */
  lock: Pick<TopUpRecord, "generation" | "loadKey"> = {},
): Promise<ReclaimVerdicts> {
  const proofs = spentSlots.filter((slot) => isProofShaped(slot) && slot.date === 0)
  if (proofs.length === 0) return new Map()
  const key = pieceKey({ cardPubkey, ...lock })
  const states = await deps.mint.proofStates(
    proofs.map((slot) => proofY(slot.nonce, key)),
  )
  if (states.length !== proofs.length) return new Map()
  return new Map(
    proofs.map((slot, i) => [
      reclaimProofKey(deps.mint.url, cardPubkey, slot),
      states[i],
    ]),
  )
}

/** Unreadable data supplies no evidence of a previously verified cleanup. */
const clearable = (
  slot: CardProofSlot,
  verdicts: ReclaimVerdicts | undefined,
  context: ReclaimContext,
): boolean =>
  isProofShaped(slot) &&
  slot.date === 0 &&
  verdicts?.get(reclaimProofKey(context.mintUrl, context.cardPubkey, slot)) === "SPENT"

export type ReclaimPlan = {
  /** Spent slots the load tap will free: every one of them, or none. */
  reclaimable: number
  /** Spent slots still owed at the mint, which hold every clear back. */
  settling: number
}

/**
 * What a load tap's reclaim will do with these spent slots, given the mint's
 * verdicts. CLEAR_SPENT frees every spent slot or none, so one slot still
 * settling makes none reclaimable. No verdicts (the mint could not be asked)
 * leaves every spent slot unverified, including malformed data.
 */
export const reclaimPlan = (
  spentSlots: readonly CardProofSlot[],
  verdicts: ReclaimVerdicts | undefined,
  context: ReclaimContext,
): ReclaimPlan => {
  const settling = spentSlots.filter((slot) => !clearable(slot, verdicts, context)).length
  return { reclaimable: settling === 0 ? spentSlots.length : 0, settling }
}

/**
 * A card's slots as one read in a session found them: every slot's status
 * (GET_SLOT_STATUS) and the contents of each spent one (GET_PROOF). Nothing
 * but this session's own APDUs can change the card while it stays in the
 * field, so the read holds until one of them (CLEAR_SPENT, LOAD_PROOF) does.
 */
export type CardInventory = {
  statuses: readonly SlotStatus[]
  /** The spent slots' contents, one per `"spent"` status. */
  spent: readonly CardProofSlot[]
}

export type ReclaimResult = ReclaimPlan & {
  /** What CLEAR_SPENT freed: the card's own count, 0 when it was not sent. */
  cleared: number
  /** Spent slots found on the card at the tap. */
  spent: number
  /**
   * The card as the reclaim read it, for `loadTopUp` to take in place of a
   * read of its own: set when no CLEAR_SPENT went out, so the read still
   * holds. Absent once one did, whatever the card's count: the load reads
   * the card again, and finds the spent slots gone.
   */
  inventory?: CardInventory
}

/**
 * Inside the load tap, before `loadTopUp`: free the card's spent slots when
 * every one of them may go. GET_SLOT_STATUS, then GET_PROOF for each spent
 * slot, checked against `verdicts` (`reclaimVerdicts`, asked before the tap):
 * CLEAR_SPENT goes out only with complete mint-SPENT snapshot coverage,
 * and otherwise nothing is sent and the owed slots are counted (`settling`).
 * A card with no spent slots gets no GET_PROOF and no CLEAR_SPENT.
 *
 * All or nothing because the applet's CLEAR_SPENT is: one burn whose
 * signature never left the card keeps every settled slot occupied until it
 * is redeemed or recovered. The card's own count of what it freed is logged;
 * a count other than the spent slots read is a tap cut short or a change
 * under the read, and logged as such. A partly zeroed slot remains blocked
 * until a separate recovery path can supply its durable verified scope.
 *
 * What was read is handed on (`inventory`) when nothing was cleared, so the
 * load that follows in the same tap need not read it again: on a resumed
 * load of a card with k spent and u unspent slots, that is the difference
 * between u GET_PROOFs before the first LOAD_PROOF and 1 + k + u.
 */
export async function reclaimSpentSlots(
  transceive: Transceiver,
  {
    maxSlots,
    verdicts,
    ...context
  }: ReclaimContext & { maxSlots: number; verdicts?: ReclaimVerdicts },
): Promise<ReclaimResult> {
  const statuses = await getSlotStatuses(transceive, maxSlots)
  const spent: CardProofSlot[] = []
  for (let slot = 0; slot < statuses.length; slot += 1) {
    if (statuses[slot] === "spent") spent.push(await getProof(transceive, slot))
  }
  const plan = reclaimPlan(spent, verdicts, context)
  if (spent.length === 0 || plan.reclaimable === 0) {
    return { ...plan, cleared: 0, spent: spent.length, inventory: { statuses, spent } }
  }
  const actualKey = toHex(await getPubkey(transceive))
  if (actualKey.toLowerCase() !== context.cardPubkey.toLowerCase()) {
    throw new TopUpError("state", "the card changed before cleanup")
  }
  const record = await getCardRecord(transceive)
  if (
    !record.recordSet ||
    reclaimMintKey(record.mint) !== reclaimMintKey(context.mintUrl)
  ) {
    throw new TopUpError("mint-mismatch", "the card's mint changed before cleanup")
  }
  const cleared = await clearSpent(transceive)
  if (cleared === spent.length) {
    console.log(`CLEAR_SPENT freed ${cleared} settled slots`)
  } else {
    console.warn(
      `CLEAR_SPENT freed ${cleared} slots where ${spent.length} were spent: a tap cut short, or the card changed under the read`,
    )
  }
  return { ...plan, cleared, spent: spent.length }
}

/**
 * Before a resumed load's tap: the mint's NUT-07 state of each of the
 * top-up's proofs, by nonce, asked here so the card session never waits on
 * the network. Undefined for a first load: none of its proofs can be on a
 * card, or spent, yet.
 */
export async function proofStatesForLoad(
  deps: Pick<TopUpDeps, "mint" | "store">,
  id: string,
): Promise<Map<string, ProofState> | undefined> {
  const record = await loadForMint(deps, id)
  const { proofs } = record
  if (record.state !== "minted" || !record.loadStarted || !proofs) return undefined
  const key = pieceKey(record)
  const states = await deps.mint.proofStates(
    proofs.map((proof) => proofY(proof.nonce, key)),
  )
  return new Map(proofs.map((proof, i) => [proof.nonce, states[i]]))
}

/**
 * Write the minted proofs onto the card, inside one card session the caller
 * has already opened for loading (the owner's grant, ALLOW_LOAD; or the PIN
 * verified; or a card with no PIN), and whose spent slots
 * `reclaimSpentSlots` has already dealt with.
 *
 * The first load saves `loadStarted` before its first LOAD_PROOF. Any later
 * load reads every occupied slot first and skips proofs already there, spent
 * or not: a LOAD_PROOF can land on the card and its answer be lost, and the
 * card takes the same proof twice. A spent slot whose data is not a proof (a
 * CLEAR_SPENT remnant, `isProofShaped`) holds nothing of the record's. A
 * proof the inventory does not find was either never written, or written,
 * spent and its slot cleared since, which only the mint can tell apart
 * (`mintStates`): only an UNSPENT one is written, a SPENT one never is, and a
 * PENDING one (being spent right now) waits for a later load, the record
 * staying unfinished.
 *
 * The reclaim that runs before this in the same tap has already read the
 * statuses and every spent slot; when it cleared nothing, that read still
 * holds and is taken as given (`inventory`), so a first load sends no
 * GET_SLOT_STATUS of its own and a resumed load reads only the unspent
 * slots. Without it (after a CLEAR_SPENT, or a load run on its own) the card
 * is read afresh: GET_SLOT_STATUS, then on a resumed load a GET_PROOF per
 * occupied slot, which after a full clear are the unspent ones alone.
 *
 * Only empty slots are written to, and `loadTopUp` itself never clears a
 * spent slot. CLEAR_SPENT is sent only by `reclaimSpentSlots`, which the load
 * tap runs before this, and only when every spent slot matches its complete
 * mint-SPENT snapshot (NUT-07): a burn whose signature never left the card
 * can be recovered only from its slot (flash-pos `hasUnsettledForCard`), and
 * a swap not yet made is UNSPENT or PENDING at the mint; either holds the
 * clear back. Malformed data without a durable verified cleanup scope stays
 * occupied. A card without enough empty slots is refused before writing: with every spent
 * slot still owed, nothing frees them, and the record stays minted.
 */
export type LoadArgs = {
  id: string
  /** An open card session, opened for loading: ALLOW_LOAD, or VERIFY_PIN when the card has a PIN. */
  transceive: Transceiver
  card: Pick<CardInfo, "maxSlots">
  /** Required for a resumed load: `proofStatesForLoad`, asked before the tap. */
  mintStates?: ReadonlyMap<string, ProofState>
  /**
   * The card as this session already read it and has not changed since
   * (`reclaimSpentSlots`'s `inventory`), taken in place of a read of its own.
   */
  inventory?: CardInventory
  /**
   * Run once every piece is on the card, before the record is saved
   * `loaded`, with the sum of the pieces this tap stored anew. A throw keeps
   * the record minted (and `loadStarted`): the next tap reads the card and
   * finishes. The 3.x load tap checks the card's balance here.
   */
  confirm?: (wrote: number) => Promise<void>
}

export async function loadTopUp(
  deps: Pick<TopUpDeps, "store">,
  { id, transceive, card, mintStates, inventory, confirm }: LoadArgs,
): Promise<TopUpRecord> {
  const record = refuseOldFormat(await load(deps, id))
  if (record.state === "loaded") return record
  const { proofs } = record
  if (record.state !== "minted" || !proofs) {
    throw new TopUpError("state", "the top-up has no proofs to load yet")
  }
  // Checked before the card is touched: a generation-3 record's lock is whole.
  const keysPerLoad = record.generation === 3 && pieceKey(record) !== record.cardPubkey
  const { held, wrote } = await loadPieces(transceive, proofs, {
    loadStarted: record.loadStarted,
    onStart: async () => {
      await deps.store.update(id, (r) => ({ ...r, loadStarted: true }))
    },
    mintStates,
    inventory,
    maxSlots: card.maxSlots,
    keysPerLoad,
  })
  if (held > 0) return load(deps, id)
  if (confirm) await confirm(wrote)
  return deps.store.update(id, (r) => ({ ...r, state: "loaded" }))
}

/** How `loadPieces` writes a set of pieces: see `loadTopUp`, whose load it is. */
export type LoadPiecesArgs = {
  /** A load of these pieces began before: the card is read first, and the mint's word is needed. */
  loadStarted: boolean
  /** Saves that a load began, before the first LOAD_PROOF; awaited. */
  onStart: () => Promise<void>
  /** Required when `loadStarted`: the mint's NUT-07 word on each piece, by nonce. */
  mintStates?: ReadonlyMap<string, ProofState>
  /** The card as this session already read it (`reclaimSpentSlots`' `inventory`). */
  inventory?: CardInventory
  maxSlots: number
  /**
   * Told how many of the pieces this tap writes are on the card, before the
   * first LOAD_PROOF and after each (ENG-706). Synchronous and never awaited.
   */
  onProgress?: (done: number, total: number) => void
  /**
   * A 3.x card's load (LOAD_PROOF P2 = 03, the unit byte first): the pieces
   * lock to its load key. Every piece's C is then held to the curve before
   * anything is sent at all, since a 3.2 card stores a 33-byte C with no root
   * and the piece is lost at the mint (D255).
   */
  keysPerLoad?: boolean
}

/**
 * The load itself, for a top-up (`loadTopUp`) and a card tidy's change
 * (ENG-702) alike: what `loadTopUp` describes, from the slot read to the
 * LOAD_PROOFs, unchanged. Resolves how many pieces are `held`: not on the
 * card and not written, a PENDING one or one whose nonce sits in a spent
 * slot. Zero means every piece is on the card. Never retried.
 */
export async function loadPieces(
  transceive: Transceiver,
  proofs: readonly CardSlotProof[],
  {
    loadStarted,
    onStart,
    mintStates,
    inventory,
    maxSlots,
    onProgress,
    keysPerLoad = false,
  }: LoadPiecesArgs,
): Promise<{ held: number; wrote: number }> {
  if (loadStarted && !mintStates) {
    throw new TopUpError("state", "a resumed load needs the mint's word on each proof")
  }
  // Before the first command of the load: the mint's proof (DLEQ) was already
  // required when these were minted (`mintAttempt`), and this is the rest of
  // a loader's own check of each piece (spec/APDU.md, LOAD_PROOF, D255).
  if (keysPerLoad && proofs.some((proof) => !isCurvePoint(proof.C))) {
    throw new TopUpError("curve", "a minted C is not a point of secp256k1")
  }
  const statuses = inventory?.statuses ?? (await getSlotStatuses(transceive, maxSlots))
  let pending: readonly CardSlotProof[] = proofs
  let held = 0
  // Nonces this tap found in spent slots, remnants included: a 2.0 card
  // refuses to load a piece whose nonce is in any slot (6A94), so one of these
  // answering "already on the card" is not on it to spend.
  const inSpentSlot = new Set<string>()
  if (loadStarted && mintStates) {
    const spentRead = new Map(
      (inventory?.spent ?? []).map((found) => [found.slot, found]),
    )
    const onCard = new Set<string>()
    for (let slot = 0; slot < statuses.length; slot += 1) {
      if (statuses[slot] !== "empty") {
        const found = spentRead.get(slot) ?? (await getProof(transceive, slot))
        if (found.status === "spent") inSpentSlot.add(found.nonce)
        // A spent slot a cut CLEAR_SPENT left behind holds no proof: whether
        // the record's proof is on the card is the mint's to say, not its.
        if (found.status === "unspent" || isProofShaped(found)) onCard.add(found.nonce)
      }
    }
    const missing = proofs.filter((proof) => !onCard.has(proof.nonce))
    const stateOf = (nonce: string): ProofState => {
      const state = mintStates.get(nonce)
      if (!state) throw new TopUpError("state", "the mint's word on a proof is missing")
      return state
    }
    pending = missing.filter((proof) => stateOf(proof.nonce) === "UNSPENT")
    held = missing.filter((proof) => stateOf(proof.nonce) === "PENDING").length
  }

  const empty = statuses.filter((status) => status === "empty").length
  if (empty < pending.length) {
    throw new TopUpError(
      "slots",
      `${pending.length} proofs to load and ${empty} empty slots on the card`,
    )
  }
  if (!loadStarted) await onStart()
  // One piece to a command, with the mint's DLEQ proof (P1 = 1). A 6A94 is a
  // piece already on the card (`alreadyOnCard`): an earlier load whose answer
  // was lost landed, and it counts as loaded. Unless this tap found its nonce
  // in a spent slot (a remnant a cut CLEAR_SPENT left, whose piece the mint
  // still holds unspent): then it is not on the card to spend, and the record
  // stays unfinished until a reclaim frees that slot and a later load writes
  // it. Never retried: one APDU per piece, once. The slot holds the keyset's
  // card id (8 bytes, `cardPrefix`); the record keeps the mint's full id.
  // On 3.x, 6A94 is also a nonce on the card's paid list (the last 1,024
  // pieces it signed for): a piece that was on the card and has been paid
  // from it. It reached the card either way, so it counts as loaded, and it
  // adds nothing to the balance (`wrote`).
  if (pending.length > 0) onProgress?.(0, pending.length)
  let wrote = 0
  for (const [i, proof] of pending.entries()) {
    const result = await loadProof(
      transceive,
      { ...proof, keysetId: cardPrefix(proof.keysetId) },
      { keysPerLoad },
    )
    if (result.alreadyOnCard && inSpentSlot.has(proof.nonce)) held += 1
    if (!result.alreadyOnCard) wrote += proof.amount
    onProgress?.(i + 1, pending.length)
  }
  return { held, wrote }
}

/**
 * Drop a top-up that can no longer take money: one never sent for payment,
 * or one whose invoice the mint still holds as unpaid well after it expired
 * (`quoteIsDead`). Anything else may be paid, or may still become paid,
 * even when the wallet's answer read as a refusal, and stays. One the mint
 * holds as paid is saved as paid on the way, so it is minted, not offered
 * for dropping again. A top-up another mint issued is refused (`state`): only
 * its own mint can say whether it was paid.
 */
export async function cancelTopUp(deps: CardFreeDeps, id: string): Promise<void> {
  const record = await loadForMint(deps, id)
  if (record.state !== "quoted") {
    throw new TopUpError("state", "a paid top-up cannot be cancelled")
  }
  if (everSent(record)) {
    if (!quoteIsDead(record, deps.now())) {
      throw new TopUpError("state", "this payment may still land")
    }
    if ((await deps.mint.quoteState(record.quote.id)) !== "UNPAID") {
      await markPaid(deps, record)
      throw new TopUpError("state", "the mint holds this top-up's payment")
    }
  }
  const removed = await deps.store.removeIf(
    id,
    (r) =>
      r.state === "quoted" &&
      r.quote.id === record.quote.id &&
      everSent(r) === everSent(record),
  )
  if (!removed) throw new TopUpError("state", "the top-up changed before it was dropped")
}

/** A card's top-ups that still need a payment, a mint or a tap. */
export const unfinishedTopUps = async (
  deps: Pick<TopUpDeps, "store">,
  cardPubkey: string,
): Promise<TopUpRecord[]> =>
  (await deps.store.list())
    .filter(
      (record) =>
        record.cardPubkey === cardPubkey.toLowerCase() && record.state !== "loaded",
    )
    .sort((a, b) => a.createdAt - b.createdAt)

/**
 * A card's generation-3 top-ups that may still hold money for it: anything
 * not loaded, except a quote never sent for payment. An owner claim, a reset
 * or a hand-over changes the card's load key and strands these pieces, so the
 * app's own set-up refuses the card until they are finished.
 */
/** A top-up whose card's load key changed after it was paid (`keyChangedAt`). */
export const isKeyChanged = (record: Pick<TopUpRecord, "keyChangedAt">): boolean =>
  record.keyChangedAt !== undefined

/**
 * Saves that a 3.x load tap found the card's load key changed: the record is
 * kept, flagged, and otherwise untouched.
 */
export const markKeyChanged = async (
  deps: Pick<TopUpDeps, "store" | "now">,
  id: string,
): Promise<void> => {
  const record = await deps.store.get(id)
  if (!record || record.state === "loaded" || isKeyChanged(record)) return
  const at = deps.now()
  // `update`, not `put`: `put` only adds a record, and refuses a saved one.
  await deps.store.update(id, (r) =>
    r.state === "loaded" || isKeyChanged(r)
      ? r
      : { ...r, keyChangedAt: at, updatedAt: at },
  )
}

/**
 * A tap read this card's load key as `loadKey`: each of the card's
 * generation-3 top-ups sent for payment and not yet minted whose pieces lock
 * to another key is flagged (`markKeyChanged`), so it is minted to this phone
 * (`held`) rather than to a key the card no longer holds. Resolves how many.
 * Pieces already minted are left: they are found at their load tap.
 */
export const flagChangedLoadKey = async (
  deps: Pick<TopUpDeps, "store" | "now">,
  cardPubkey: string,
  loadKey: string,
): Promise<number> => {
  const key = loadKey.toLowerCase()
  const stranded = (await unfinishedTopUps(deps, cardPubkey)).filter(
    (record) =>
      record.generation === 3 &&
      !isKeyChanged(record) &&
      (record.state === "paid" || (record.state === "quoted" && everSent(record))) &&
      pieceKey(record) !== key,
  )
  for (const record of stranded) await markKeyChanged(deps, record.id)
  return stranded.length
}

export const unfinishedHolder3xTopUps = async (
  deps: Pick<TopUpDeps, "store">,
  cardPubkey: string,
): Promise<TopUpRecord[]> =>
  (await unfinishedTopUps(deps, cardPubkey)).filter(
    (record) =>
      record.generation === 3 &&
      // Flagged for Flash Support: it can't go on this card as it is now.
      !isKeyChanged(record) &&
      !(record.state === "quoted" && !everSent(record)),
  )
