/**
 * An eCash Card with a PIN and no owner: the card of a holder whose phone has
 * no recovery phrase (spec/APDU.md at 3.2, "A holder with no phone", D189,
 * D196). Flash POS sets such cards up at the counter; this is the same card
 * set up on the holder's own phone. No owner key and no refund key exist for
 * it: the PIN is the only way to its money, and any signed-in phone tops it
 * up under the PIN.
 *
 * Set-up, in one tap and in the profile's order ("A simple card"): SET_PIN
 * sealed (on 3.1 and later it stands as the PIN given for the rest of the
 * selection, D235), SET_LIMIT_PIN, SET_CARD, SET_HEADER, then GET_INFO,
 * GET_CARD and GROUP_KEYS read back before the card is called set up. The
 * wallet's setup record (`SetupIntent.pinOnly`) is written before each write.
 *
 * A tap cut short. The card's first set-up ends with the selection that gave
 * its PIN (D196): SET_LIMIT_PIN and SET_CARD answer `6A91` in any later tap.
 * So the next tap reads where the card stands:
 * - no PIN: nothing landed; set it up from the start;
 * - our PIN and no record: the PIN, a held tap and RESET_CARD by the PIN
 *   clear it (D196: "a set-up cut short is finished after a reset"), and a
 *   card that kept its key is set up again in the same tap; one that came
 *   back under a new key (no sealed certificate) is told to be read again;
 * - our PIN, our limits and our record: only the clock and the read-back
 *   were left; they are done under the PIN.
 * Nothing else is ever overwritten.
 *
 * Reset. An empty card with no owner is reset by its PIN in a held tap:
 * VERIFY_PIN, GET_LOG asked until it answers, then RESET_CARD asked until it
 * answers (spec/APDU.md RESET_CARD "the reset by the PIN"). A card holding
 * money is refused before the PIN is sent.
 */
import {
  CardError,
  CardNeedsUpdateError,
  CardProtocolError,
  CardTap,
  HEADER_SIZE,
  INS,
  Transceiver,
  WrongCardError,
  buildApdu,
  cardRecordValue,
  getHolder31Info,
  getHolder31Record,
  getLoadKey,
  getPubkey,
  isHolder3xVersion,
  isValidCardPin,
  parseRefreshNow,
  parseResponse,
  sendCommand,
  setCardPin,
  setHeader,
  setOpenCardRecord,
  statusWordOf,
  toHex,
} from "./cashu-card"
import { CardLimits, limitValue } from "./cashu-card-owner"
import {
  CardNotOpenError,
  CardSetup,
  PersistSetup,
  SetupIntent,
  SetupProgress,
  SetupReadBackError,
  SetupVerification,
  compareReadBack,
  heldByCard,
  holder31FactoryRecord,
  limitFields,
  loadSeed,
  newSetupDesign,
  readHolder31State,
  setupRecord,
} from "./cashu-card-owner-store"
import { checkHeader } from "./cashu-card-headers"
import { SW_KEEP_HOLDING, verifyHolder3xPin } from "./cashu-card-topup/holder3x"

/**
 * The limits a PIN-only card is set up with. Its numbers are set once, in
 * its first set-up (SET_LIMIT_PIN, D196): a holder who wants others empties
 * the card, resets it by the PIN and sets it up again. Kept low, since a
 * card with no owner has no one to lower them later:
 * - 50,000 sats a day leave the card, half of the counter's 100,000
 *   (flash-pos `DEFAULT_SETUP_LIMITS`). A load above the day's limit is
 *   refused, so no piece on it is larger;
 * - no limit on one payment (it only makes a large payment wait);
 * - no allowance: every payment asks for the PIN;
 * - the rollover budget at its most (30): on a card with no owner only
 *   REFRESH under the PIN in a held tap gives the rolls back.
 */
export const PIN_ONLY_LIMITS: Readonly<CardLimits> = Object.freeze({
  day: 50_000,
  payment: 0,
  allowance: 0,
  rollBudget: 30,
})

/** GET_INFO P1 04 byte 55 bit 5: the card offers the holder-with-no-phone profile. */
const PROFILE_HOLDER_NO_PHONE = 0x20

/**
 * How many times a held count may answer "keep holding" before it is given
 * up: GET_LOG takes 4 askings on 3.2 (3 on 3.1), RESET_CARD 6 after it.
 */
const HOLD_ASKINGS_MOST = 8

export type SetupKind = "owner" | "pin-only"

/**
 * Which set-up a 3.x card gets on this phone. A setup already under way
 * keeps its kind: a PIN-only one stays PIN-only, an owner's one (writes sent)
 * stays the owner's. Otherwise a phone with a recovery phrase sets the card
 * up as its owner, as before; a phone with none sets it up with a PIN alone.
 */
export const chooseSetupKind = ({
  hasPhrase,
  resumed,
}: {
  hasPhrase: boolean
  /** The stored setup this screen resumes, if any (writes already sent). */
  resumed?: Pick<CardSetup, "intent">
}): SetupKind => {
  if (resumed) return resumed.intent.pinOnly ? "pin-only" : "owner"
  return hasPhrase ? "owner" : "pin-only"
}

/** Whether this phone holds a wallet recovery phrase. Throws when the Keychain does not answer. */
export const hasRecoveryPhrase = async (): Promise<boolean> =>
  (await loadSeed()) !== undefined

/** A PIN-only card is one with a PIN and no owner, as a read said. */
export const isPinOnlyCard = (card: { hasOwner: boolean; pinState: string }): boolean =>
  !card.hasOwner && card.pinState === "set"

/**
 * The reset by the PIN cleared the card, and it came back under a new card
 * key (a card with no sealed certificate makes a new one, RESET_CARD): to
 * this phone it is a new card, to be read again.
 */
export class PinOnlyCardClearedError extends Error {
  constructor(readonly pubkey: string) {
    super("the card was reset and has a new key")
    this.name = "PinOnlyCardClearedError"
  }
}

/** Why a PIN-only card's reset was refused before its PIN was sent. */
/** RESET_CARD went out and no answer came back: the card may or may not be reset. */
export class PinOnlyResetUnknown extends Error {
  constructor(readonly lost: unknown) {
    super("the reset's answer was lost: the card may or may not be reset")
    this.name = "PinOnlyResetUnknown"
  }
}

export type PinOnlyResetRefusal = "funded" | "owned" | "no-pin" | "locked"

export class PinOnlyResetRefused extends Error {
  constructor(readonly reason: PinOnlyResetRefusal) {
    super(`the card was not reset (${reason})`)
    this.name = "PinOnlyResetRefused"
  }
}

/** SET_LIMIT_PIN: the holder's numbers under the PIN, in the 13-byte form (budget included). */
export async function setLimitsByPin(
  transceive: Transceiver,
  limits: CardLimits,
): Promise<void> {
  await sendCommand(transceive, INS.SET_LIMIT_PIN, {
    data: limitValue(limits),
    context: "SET_LIMIT_PIN",
  })
}

/**
 * Sends the same command until the card stops saying "keep holding"
 * (`6A98`), at most `HOLD_ASKINGS_MOST` times, with nothing in between: any
 * other command begins the count again.
 */
const askedUntilAnswered = async (
  transceive: Transceiver,
  { apdu, context, onWait }: { apdu: number[]; context: string; onWait?: () => void },
): Promise<number[]> => {
  for (let asking = 1; ; asking += 1) {
    const response = await transceive(apdu)
    if (statusWordOf(response) !== SW_KEEP_HOLDING)
      return parseResponse(response, context)
    if (asking >= HOLD_ASKINGS_MOST) throw new CardError(SW_KEEP_HOLDING, context)
    onWait?.()
  }
}

/**
 * The held tap (spec/APDU.md "A holder with no phone", item 3): GET_LOG under
 * the PIN given in this tap, asked until it answers. The log itself is
 * dropped. After it no payment is taken in this field, and the holder's say
 * (a reset among it) is open.
 */
export async function holdForHolder(
  transceive: Transceiver,
  onWait?: () => void,
): Promise<void> {
  const log = await askedUntilAnswered(transceive, {
    apdu: buildApdu(INS.GET_LOG, { le: 0 }),
    context: "GET_LOG",
    onWait,
  })
  log.fill(0)
}

/**
 * RESET_CARD P1 00 on a card with no owner, after the PIN and the held tap
 * in this tap: asked until it answers (six askings on 3.2). The card comes
 * back as out of its packet: no PIN, no record, no limits, a new secret c.
 */
export async function resetByPin(
  transceive: Transceiver,
  onWait?: () => void,
): Promise<void> {
  await askedUntilAnswered(transceive, {
    apdu: buildApdu(INS.RESET_CARD, { p1: 0x00, p2: 0xad }),
    context: "RESET_CARD",
    onWait,
  })
}

/**
 * REFRESH P1 01 on a card with no owner (spec/APDU.md REFRESH and "What
 * bounds a walked clock", D20, D189): after the PIN given in this tap, the
 * held tap (GET_LOG asked until it answers, nothing between), then REFRESH
 * with the header alone. The header is taken as SET_HEADER takes one and the
 * rollover count goes back to 0, so the card opens new days again. Resolves
 * the card's `now`.
 */
export async function refreshByPin(
  transceive: Transceiver,
  header: readonly number[],
  onWait?: () => void,
): Promise<number> {
  if (header.length !== HEADER_SIZE) {
    throw new CardProtocolError(`REFRESH: a header is ${HEADER_SIZE} bytes`)
  }
  await holdForHolder(transceive, onWait)
  return parseRefreshNow(
    await sendCommand(transceive, INS.REFRESH, {
      p1: 0x01,
      data: [...header],
      le: 0x04,
      context: "REFRESH",
    }),
  )
}

/**
 * The load key this phone read back when it set `cardPubkey` up with its
 * PIN alone, for the top-up's check (`checkHolder3xTap`): undefined when this
 * phone did not, or set it up before the key was kept.
 */
export const pinOnlySetUpLoadKey = (
  setup: Pick<CardSetup, "intent" | "status" | "loadKey"> | undefined,
  cardPubkey: string,
): string | undefined =>
  setup?.intent.pinOnly &&
  setup.status === "set-up" &&
  setup.intent.cardPubkey.toLowerCase() === cardPubkey.toLowerCase()
    ? setup.loadKey
    : undefined

/**
 * Whether this phone holds a finished PIN-only set-up of an eCash Card other
 * than `cardPubkey`. Today's cards take a new number at every reset, so a
 * card this phone set up, reset and set up again by someone else, reads as a
 * card with a PIN and no owner that this phone has no record of.
 */
export const pinOnlySetUpOfAnother = (
  setups: Record<string, Pick<CardSetup, "intent" | "status"> | undefined> | undefined,
  cardPubkey: string,
): boolean =>
  Object.values(setups ?? {}).some(
    (setup) =>
      setup !== undefined &&
      setup.intent.pinOnly === true &&
      setup.status === "set-up" &&
      setup.intent.cardPubkey.toLowerCase() !== cardPubkey.toLowerCase(),
  )

/** Where a card stands against a PIN-only setup's intent. */
export type PinOnlyStage =
  /** No PIN, no limits, the factory record or none: nothing of anyone's. */
  | "fresh"
  /** A PIN and no holder's record: cut between SET_PIN and SET_CARD. */
  | "pin"
  /** The PIN, and the intent's record and limits: only the clock and the read-back left. */
  | "record"
  /** Anything else: never written to. */
  | "other"

type HolderState = Awaited<ReturnType<typeof readHolder31State>>

/** Pure: where `state` stands against `intent`. */
export const pinOnlyStage = (
  { info, record }: HolderState,
  intent: SetupIntent,
): PinOnlyStage => {
  const noLimits =
    info.dailyLimit === 0 &&
    info.allowance === 0 &&
    record.dailyLimit === 0 &&
    info.rate === 0 &&
    !record.allowanceArmed &&
    record.noPinWindow === 0
  if (info.pinState === "unset") {
    return holder31FactoryRecord(record) && noLimits ? "fresh" : "other"
  }
  if (info.pinState !== "set") return "other"
  if (holder31FactoryRecord(record)) return "pin"
  const limits = intent.limits
  if (
    limits &&
    compareReadBack(intent, record).length === 0 &&
    limitFields(limits, info, record).length === 0 &&
    info.rate === 0
  ) {
    return "record"
  }
  return "other"
}

export type PinOnlySetupArgs = {
  /** What this tap's SELECT and GET_PUBKEY said. */
  tap: CardTap
  intent: SetupIntent
  /** Updated here before each write. */
  progress: SetupProgress
  /** The PIN the holder chose (or, on a resume, typed once). Never kept. */
  pin: string
  /** The tip block header: the card's clock. */
  anchor: number[]
  /** Writes the setup record and resolves once it is on disk. */
  persist: PersistSetup
  /** The card said "keep holding". */
  onWait?: () => void
}

/**
 * Sets a 3.x card up with its PIN alone, or finishes one this phone started
 * (see the file's head). Resolves once the card read back everything the
 * intent wrote, with its load key; the setup record is then `set-up` and
 * verified. Every APDU here follows SELECT, GET_PUBKEY and AUTH in
 * `runCardOperation`.
 */
export async function setUpPinOnly(
  transceive: Transceiver,
  { tap, intent, progress, pin, anchor, persist, onWait }: PinOnlySetupArgs,
): Promise<SetupVerification> {
  if (tap.pubkey !== intent.cardPubkey) throw new WrongCardError(tap.pubkey)
  if (!isHolder3xVersion(tap.version)) throw new CardNeedsUpdateError("refused")
  const { limits } = intent
  if (
    !intent.pinOnly ||
    !limits ||
    !intent.pinChosen ||
    intent.unit !== 0 ||
    intent.refundKey !== null ||
    !isValidCardPin(pin)
  ) {
    throw new CardNotOpenError("unreadable")
  }
  cardRecordValue(intent)
  limitValue(limits)
  const checked = checkHeader(anchor)

  const mark = async (next: Partial<SetupProgress>) => {
    const state = { ...progress, ...next }
    await persist(setupRecord(intent, state, { status: "started" }))
    Object.assign(progress, state)
  }

  let state = await readHolder31State(transceive)
  // eslint-disable-next-line no-bitwise -- GET_INFO byte 55, bit 5
  if ((state.info.profiles[0] & PROFILE_HOLDER_NO_PHONE) === 0) {
    throw new CardNotOpenError("unreadable")
  }
  if (state.info.hasOwner) throw new CardNotOpenError("owned")
  let stage = pinOnlyStage(state, intent)
  if (stage === "other") {
    throw new CardNotOpenError(state.info.pinState === "unset" ? "limits-set" : "pin-set")
  }
  // A PIN, or a record, on the card that this phone did not send: not ours.
  if (stage !== "fresh" && !progress.pinSent) throw new CardNotOpenError("pin-set")

  let cleared = false
  if (stage === "pin") {
    // Cut after the PIN: only a reset by that PIN lets the card be set up again.
    await verifyHolder3xPin(transceive, pin, {
      cardPubkey: tap.pubkey,
      hasOwner: false,
      onWait,
    })
    await holdForHolder(transceive, onWait)
    await mark({ resetSent: true })
    await resetByPin(transceive, onWait)
    cleared = true
    // Kept `resetSent`: this sequence cleared the card, so its next tap
    // writes the intent's design on a card that carries none.
    await mark({
      pinSent: false,
      limitsSent: false,
      recordSent: false,
      anchor: undefined,
    })
    const key = toHex(await getPubkey(transceive))
    if (key !== tap.pubkey) throw new PinOnlyCardClearedError(key)
    state = await readHolder31State(transceive)
    stage = pinOnlyStage(state, intent)
    if (stage !== "fresh") throw new CardNotOpenError("unreadable")
  }

  if (stage === "fresh") {
    // The design the card came with; after a reset (this tap's, or one whose
    // answer was lost) it carries none, and the intent's, the card's printed
    // one, is written.
    if (
      !cleared &&
      !progress.resetSent &&
      newSetupDesign({ ...state.info, record: state.record }) !== intent.design
    ) {
      throw new CardNotOpenError("unreadable")
    }
    await mark({
      pinSent: true,
      anchor: { time: checked.time, hash: checked.hash },
      limitsSent: false,
      recordSent: false,
    })
    // On 3.1 and later the first SET_PIN stands as the PIN given (D235).
    await setCardPin(transceive, pin, { sealed: true, cardPubkey: tap.pubkey })
    await mark({ limitsSent: true })
    await setLimitsByPin(transceive, limits)
    await mark({ recordSent: true })
    await setOpenCardRecord(transceive, intent)
  } else {
    // Set up but for the clock and the read-back: the PIN, given in this tap.
    await verifyHolder3xPin(transceive, pin, {
      cardPubkey: tap.pubkey,
      hasOwner: false,
      onWait,
    })
  }

  const now = await setHeader(transceive, anchor)
  if (now < checked.time) {
    throw new CardProtocolError("the card's clock did not take the tip header")
  }

  // Read back, under the PIN given in this tap.
  const info = await getHolder31Info(transceive)
  const record = await getHolder31Record(transceive)
  if (info.hasOwner || info.pinState !== "set" || info.locked) {
    throw new CardProtocolError("the card did not read back as a PIN-only card")
  }
  const mismatch = [
    ...compareReadBack(intent, record),
    ...limitFields(limits, info, record),
  ]
  if (mismatch.length > 0 || info.rate !== 0) {
    await persist(
      setupRecord(intent, progress, {
        status: "mismatched",
        heldByCard: heldByCard(record),
        mismatch,
      }),
    )
    throw new SetupReadBackError(mismatch)
  }
  // The load key every top-up locks to: the card loads under this PIN.
  const loadKey = await getLoadKey(transceive, tap.pubkey)

  const held = heldByCard(record)
  const at = Date.now()
  const verification: SetupVerification = {
    at,
    held: { ...held, owner: false, ...limits },
  }
  const done = { ...progress, verified: true }
  await persist(
    setupRecord(intent, done, {
      status: "set-up",
      verification,
      heldByCard: held,
      setUpAt: at,
      loadKey,
      at,
    }),
  )
  Object.assign(progress, done)
  return verification
}

/**
 * Resets an empty card with no owner by its PIN (spec/APDU.md RESET_CARD,
 * D196). Refused with nothing sent for a card that holds money or is owed
 * change, has an owner, has no PIN, or is locked. Resolves whether the card
 * kept its key (a sealed certificate keeps it; any other card makes a new
 * one, and is a new card to this phone).
 */
export async function resetPinOnlyCard(
  transceive: Transceiver,
  { tap, pin, onWait }: { tap: CardTap; pin: string; onWait?: () => void },
): Promise<{ keyKept: boolean }> {
  if (!isHolder3xVersion(tap.version)) throw new CardNeedsUpdateError("refused")
  if (!isValidCardPin(pin)) throw new CardProtocolError("a PIN is 4 to 8 digits")
  const info = await getHolder31Info(transceive)
  if (info.hasOwner) throw new PinOnlyResetRefused("owned")
  if (info.pinState !== "set") throw new PinOnlyResetRefused("no-pin")
  if (info.locked) throw new PinOnlyResetRefused("locked")
  if (info.unspent > 0 || info.changeOwed) throw new PinOnlyResetRefused("funded")
  await verifyHolder3xPin(transceive, pin, {
    cardPubkey: tap.pubkey,
    hasOwner: false,
    onWait,
  })
  await holdForHolder(transceive, onWait)
  try {
    await resetByPin(transceive, onWait)
    const key = toHex(await getPubkey(transceive))
    return { keyKept: key === tap.pubkey }
  } catch (err) {
    // The card answered: it says what happened. Anything else after
    // RESET_CARD went out (the tap lost, an answer cut) leaves it unknown.
    if (err instanceof CardError) throw err
    throw new PinOnlyResetUnknown(err)
  }
}

/**
 * Settles a reset whose answer was lost (`PinOnlyResetUnknown`), in the next
 * hold: the card is read first. One with no PIN and no owner took the reset
 * (it comes back as out of its packet); one that still has its PIN did not,
 * and is reset now, as `resetPinOnlyCard` does.
 */
export async function settleLostReset(
  transceive: Transceiver,
  { tap, pin, onWait }: { tap: CardTap; pin: string; onWait?: () => void },
): Promise<{ keyKept: boolean; resetNow: boolean }> {
  if (!isHolder3xVersion(tap.version)) throw new CardNeedsUpdateError("refused")
  const info = await getHolder31Info(transceive)
  if (!info.hasOwner && info.pinState === "unset")
    return { keyKept: true, resetNow: false }
  const { keyKept } = await resetPinOnlyCard(transceive, { tap, pin, onWait })
  return { keyKept, resetNow: true }
}
