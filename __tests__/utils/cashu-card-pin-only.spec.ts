/**
 * A PIN-only eCash Card (spec/APDU.md at 3.2, "A holder with no phone", D189,
 * D196), against a modeled card that keeps the rules this code depends on:
 * the first set-up begins at the first SET_PIN and ends with the selection
 * (SET_LIMIT_PIN and SET_CARD answer 6A91 after it), a card with no owner
 * resets only under its PIN in a held tap and only when empty, and a reset
 * keeps the card key only where a certificate keeps it. The same paths run
 * against the real 3.2 applet in `cashu-card-pin-only-applet.spec.ts`.
 */
import { CardError, Transceiver } from "@app/utils/cashu-card"
import { NO_LIMITS } from "@app/utils/cashu-card-owner"
import {
  CardNotOpenError,
  CardSetup,
  freezeSetupIntent,
  newSetupProgress,
  setupWriteSent,
} from "@app/utils/cashu-card-owner-store"
import {
  PIN_ONLY_LIMITS,
  PinOnlyCardClearedError,
  PinOnlyResetRefused,
  PinOnlyResetUnknown,
  chooseSetupKind,
  isPinOnlyCard,
  pinOnlySetUpLoadKey,
  pinOnlySetUpOfAnother,
  pinOnlyStage,
  resetPinOnlyCard,
  settleLostReset,
  setUpPinOnly,
} from "@app/utils/cashu-card-pin-only"
import { checkHeader } from "@app/utils/cashu-card-headers"

import { headerBytes, HEADER_VECTORS } from "../helpers/block-headers"

const PUBKEY = "02" + "ab".repeat(32)
const NEW_KEY = "03" + "cd".repeat(32)
const MINT = "https://forge.flashapp.me"
const PIN = "2614"
const ANCHOR = headerBytes(HEADER_VECTORS[2])
const OK = [0x90, 0x00]
const KEEP_HOLDING = [0x6a, 0x98]

type Model = {
  pubkey: string
  /** A sealed certificate keeps the card key through a reset. */
  keepsKey: boolean
  pin?: string
  /** The PIN was given in this selection. */
  given: boolean
  /** The first set-up is open: from the first SET_PIN to the end of the selection. */
  firstSetUp: boolean
  /** A held tap in this selection. */
  held: boolean
  holdAskings: number
  resetAskings: number
  limits: typeof NO_LIMITS
  record: { recordSet: boolean; mint: string; design: string | null }
  hasOwner: boolean
  unspent: number
  now: number
  /** The step at which the card leaves the field. */
  cutAt?: string
  sent: string[]
}

let mockModel: Model

const newModel = (over: Partial<Model> = {}): Model => ({
  pubkey: PUBKEY,
  keepsKey: false,
  given: false,
  firstSetUp: false,
  held: false,
  holdAskings: 0,
  resetAskings: 0,
  limits: { ...NO_LIMITS },
  record: { recordSet: true, mint: "-", design: "FL2" },
  hasOwner: false,
  unspent: 0,
  now: 0,
  sent: [],
  ...over,
})

/** The card leaves the field before `step` reaches it. */
const step = (name: string) => {
  if (mockModel.cutAt === name) {
    mockModel.cutAt = undefined
    throw new Error("tag was lost")
  }
  mockModel.sent.push(name)
}

/** A new selection: whatever this one opened ends (D196). */
const newTap = () => {
  mockModel.given = false
  mockModel.firstSetUp = false
  mockModel.held = false
  mockModel.holdAskings = 0
  mockModel.resetAskings = 0
  return { pubkey: mockModel.pubkey, version: [3, 2] }
}

const info = () => ({
  major: 3,
  minor: 2,
  sealed: true,
  schnorr: true,
  secp256k1Native: true,
  profiles: [0xff, 0x03] as [number, number],
  format: 4,
  maxSlots: 128,
  empty: 128 - mockModel.unspent,
  unspent: mockModel.unspent,
  spent: 0,
  locked: false,
  changeOwed: false,
  keysetEntries: 0,
  nopinSpent: 0,
  spentToday: 0,
  rate: 0,
  hasOwner: mockModel.hasOwner,
  pinState: mockModel.pin ? "set" : "unset",
  recordSet: mockModel.record.recordSet,
  dailyLimit: mockModel.limits.day,
  paymentLimit: 0,
  allowance: mockModel.limits.allowance,
  now: mockModel.now,
})
const record = () => ({
  format: 4,
  recordSet: mockModel.record.recordSet,
  mint: mockModel.record.mint,
  unit: 0,
  refundKey: undefined,
  design: mockModel.record.design,
  dailyLimit: mockModel.limits.day,
  rollBudget: mockModel.limits.rollBudget,
  rolls: 0,
  allowanceArmed: false,
  lastHeader: "",
  noPinWindow: 0,
  hardestBits: 0,
})

jest.mock("@app/utils/cashu-card", () => {
  const actual = jest.requireActual("@app/utils/cashu-card")
  return {
    ...actual,
    getHolder31Info: async () => info(),
    getHolder31Record: async () => record(),
    getPubkey: async () => Array.from(Buffer.from(mockModel.pubkey, "hex")),
    setCardPin: async (_t: unknown, pin: string) => {
      step("SET_PIN")
      if (mockModel.pin) throw new actual.CardError(0x6982, "SET_PIN")
      mockModel.pin = pin
      mockModel.given = true
      mockModel.firstSetUp = true
    },
    setOpenCardRecord: async (
      _t: unknown,
      r: { mint: string; design: string | null },
    ) => {
      step("SET_CARD")
      if (!mockModel.firstSetUp || !mockModel.given)
        throw new actual.CardError(0x6a91, "SET_CARD")
      mockModel.record = { recordSet: true, mint: r.mint, design: r.design }
    },
    setHeader: async (_t: unknown, header: number[]) => {
      step("SET_HEADER")
      const { checkHeader: check } = jest.requireActual("@app/utils/cashu-card-headers")
      mockModel.now = Math.max(mockModel.now, check(header).time)
      return mockModel.now
    },
    getLoadKey: async () => {
      step("GROUP_KEYS")
      if (!mockModel.given) throw new actual.CardError(0x6982, "GROUP_KEYS")
      return "02" + "ee".repeat(32)
    },
  }
})
jest.mock("@app/utils/cashu-card-topup/holder3x", () => ({
  ...jest.requireActual("@app/utils/cashu-card-topup/holder3x"),
  verifyHolder3xPin: async (_t: unknown, pin: string) => {
    step("VERIFY_PIN")
    if (pin !== mockModel.pin) {
      const { CardError: Refused } = jest.requireActual("@app/utils/cashu-card")
      throw new Refused(0x63c1, "VERIFY_PIN")
    }
    mockModel.given = true
  },
}))

/** SET_LIMIT_PIN, GET_LOG and RESET_CARD go over the wire. */
const transceive: Transceiver = async (apdu) => {
  const ins = apdu[1]
  if (ins === 0x33) {
    step("SET_LIMIT_PIN")
    if (!mockModel.firstSetUp || !mockModel.given) return [0x6a, 0x91]
    const d = apdu.slice(5)
    const u32 = (at: number) => Buffer.from(d.slice(at, at + 4)).readUInt32BE(0)
    mockModel.limits = {
      day: u32(0),
      payment: u32(4),
      allowance: u32(8),
      rollBudget: d[12],
    }
    return OK
  }
  if (ins === 0x18) {
    step("GET_LOG")
    if (!mockModel.given) return [0x69, 0x82]
    mockModel.holdAskings += 1
    if (mockModel.holdAskings < 4) return KEEP_HOLDING
    mockModel.held = true
    return [0, ...OK]
  }
  if (ins === 0x51) {
    step("RESET_CARD")
    if (!mockModel.pin) return [0x6a, 0x97]
    if (!mockModel.given || !mockModel.held) return [0x69, 0x82]
    if (mockModel.unspent > 0) return [0x6a, 0x8d]
    mockModel.resetAskings += 1
    if (mockModel.resetAskings < 6) return KEEP_HOLDING
    Object.assign(mockModel, {
      pin: undefined,
      given: false,
      firstSetUp: false,
      held: false,
      limits: { ...NO_LIMITS },
      record: { recordSet: false, mint: "", design: null },
      pubkey: mockModel.keepsKey ? mockModel.pubkey : NEW_KEY,
    })
    return OK
  }
  throw new Error(`unexpected APDU ${ins.toString(16)}`)
}

const sequence = () => {
  const records: CardSetup[] = []
  return {
    intent: freezeSetupIntent({
      cardPubkey: PUBKEY,
      mint: MINT,
      pin: PIN,
      limits: PIN_ONLY_LIMITS,
      design: "FL2",
      pinOnly: true,
    }),
    progress: newSetupProgress(),
    pin: PIN,
    anchor: ANCHOR,
    records,
    persist: async (setup: CardSetup) => {
      records.push(JSON.parse(JSON.stringify(setup)))
    },
  }
}

beforeEach(() => {
  mockModel = newModel()
})

describe("chooseSetupKind", () => {
  it("a phone with a recovery phrase keeps the owner's set-up", () => {
    expect(chooseSetupKind({ hasPhrase: true })).toBe("owner")
  })
  it("a phone with no recovery phrase sets the card up with its PIN alone", () => {
    expect(chooseSetupKind({ hasPhrase: false })).toBe("pin-only")
  })
  it("a setup under way keeps its kind, phrase or none", () => {
    const pinOnly = { intent: sequence().intent }
    const owner = {
      intent: freezeSetupIntent({ cardPubkey: PUBKEY, mint: MINT, pin: PIN }),
    }
    expect(chooseSetupKind({ hasPhrase: true, resumed: pinOnly })).toBe("pin-only")
    expect(chooseSetupKind({ hasPhrase: false, resumed: owner })).toBe("owner")
  })
  it("an owner's intent carries no pinOnly mark", () => {
    expect(freezeSetupIntent({ cardPubkey: PUBKEY, mint: MINT }).pinOnly).toBeUndefined()
    expect(sequence().intent.pinOnly).toBe(true)
  })
})

describe("the PIN-only limits", () => {
  it("are low and fixed: 50,000 sats a day, a PIN for every payment, the most rolls", () => {
    expect(PIN_ONLY_LIMITS).toEqual({
      day: 50_000,
      payment: 0,
      allowance: 0,
      rollBudget: 30,
    })
  })
})

describe("setUpPinOnly", () => {
  it("sets a fresh card up in one tap, in the profile's order, with no owner", async () => {
    const s = sequence()
    const result = await setUpPinOnly(transceive, { ...s, tap: newTap() })
    expect(mockModel.sent).toEqual([
      "SET_PIN",
      "SET_LIMIT_PIN",
      "SET_CARD",
      "SET_HEADER",
      "GROUP_KEYS",
    ])
    expect(mockModel).toMatchObject({
      hasOwner: false,
      pin: PIN,
      limits: PIN_ONLY_LIMITS,
      record: { recordSet: true, mint: MINT, design: "FL2" },
      now: checkHeader(ANCHOR).time,
    })
    expect(result.held).toMatchObject({ owner: false, mint: MINT, ...PIN_ONLY_LIMITS })
    // A record before every write, and a verified one last.
    expect(s.records.map((r) => r.status)).toEqual([
      "started",
      "started",
      "started",
      "set-up",
    ])
    expect(s.records[0].progress).toMatchObject({ pinSent: true, limitsSent: false })
    expect(s.records.at(-1)).toMatchObject({
      progress: { verified: true, ownerSent: false },
      verification: { held: { owner: false } },
      // The load key read back is kept: a top-up checks the card against it.
      loadKey: "02" + "ee".repeat(32),
    })
    expect(pinOnlySetUpLoadKey(s.records.at(-1), mockModel.pubkey)).toBe(
      "02" + "ee".repeat(32),
    )
  })

  it("names the kept load key only for this phone's finished PIN-only set-up of that card", async () => {
    const s = sequence()
    await setUpPinOnly(transceive, { ...s, tap: newTap() })
    const done = s.records.at(-1) as CardSetup
    expect(pinOnlySetUpLoadKey(done, "03" + "11".repeat(32))).toBeUndefined()
    expect(
      pinOnlySetUpLoadKey({ ...done, status: "started" }, mockModel.pubkey),
    ).toBeUndefined()
    const { pinOnly: _, ...ownerIntent } = done.intent
    expect(
      pinOnlySetUpLoadKey({ ...done, intent: ownerIntent }, mockModel.pubkey),
    ).toBeUndefined()
    // A record saved before the key was kept: nothing to compare.
    expect(
      pinOnlySetUpLoadKey({ ...done, loadKey: undefined }, mockModel.pubkey),
    ).toBeUndefined()
    expect(pinOnlySetUpLoadKey(undefined, mockModel.pubkey)).toBeUndefined()
  })

  it("a tap cut after the PIN: the next tap resets the card by its PIN and sets it up again when it kept its key", async () => {
    mockModel.keepsKey = true
    const s = sequence()
    mockModel.cutAt = "SET_CARD"
    await expect(setUpPinOnly(transceive, { ...s, tap: newTap() })).rejects.toThrow(
      "tag was lost",
    )
    // Half set up: a PIN and limits, no record. The set-up ended with the tap.
    expect(mockModel).toMatchObject({ pin: PIN, record: { recordSet: true, mint: "-" } })
    expect(setupWriteSent(s.progress)).toBe(true)

    mockModel.sent = []
    const result = await setUpPinOnly(transceive, { ...s, tap: newTap() })
    expect(mockModel.sent).toEqual([
      "VERIFY_PIN",
      ...Array(4).fill("GET_LOG"),
      ...Array(6).fill("RESET_CARD"),
      "SET_PIN",
      "SET_LIMIT_PIN",
      "SET_CARD",
      "SET_HEADER",
      "GROUP_KEYS",
    ])
    expect(result.held).toMatchObject({ mint: MINT, design: "FL2", owner: false })
    expect(mockModel.record).toEqual({ recordSet: true, mint: MINT, design: "FL2" })
    expect(s.progress).toMatchObject({ resetSent: true, verified: true })
  })

  it("a card that came back under a new key is cleared and told to be read again, never left half set up", async () => {
    const s = sequence()
    mockModel.cutAt = "SET_LIMIT_PIN"
    await expect(setUpPinOnly(transceive, { ...s, tap: newTap() })).rejects.toThrow()
    await expect(setUpPinOnly(transceive, { ...s, tap: newTap() })).rejects.toEqual(
      new PinOnlyCardClearedError(NEW_KEY),
    )
    expect(mockModel).toMatchObject({
      pin: undefined,
      limits: NO_LIMITS,
      record: { recordSet: false, mint: "" },
    })
    // The record says nothing is on the card but the reset.
    expect(s.records.at(-1)?.progress).toMatchObject({
      pinSent: false,
      recordSent: false,
      resetSent: true,
    })
  })

  it("a reset whose answer was lost: the next tap sets the cleared card up, its design written again", async () => {
    mockModel.keepsKey = true
    const s = sequence()
    mockModel.cutAt = "SET_CARD"
    await expect(setUpPinOnly(transceive, { ...s, tap: newTap() })).rejects.toThrow()
    // The sixth RESET_CARD lands; the card leaves before its GET_PUBKEY.
    let resets = 0
    const lossy: Transceiver = async (apdu) => {
      const answer = await transceive(apdu)
      if (apdu[1] === 0x51) resets += 1
      if (apdu[1] === 0x51 && resets === 6) throw new Error("tag was lost")
      return answer
    }
    await expect(setUpPinOnly(lossy, { ...s, tap: newTap() })).rejects.toThrow()
    expect(mockModel.pin).toBeUndefined()
    await setUpPinOnly(transceive, { ...s, tap: newTap() })
    expect(mockModel.record).toEqual({ recordSet: true, mint: MINT, design: "FL2" })
  })

  it("a tap cut after the record: the next one gives the PIN, the clock and the read-back only", async () => {
    const s = sequence()
    mockModel.cutAt = "SET_HEADER"
    await expect(setUpPinOnly(transceive, { ...s, tap: newTap() })).rejects.toThrow()
    mockModel.sent = []
    await setUpPinOnly(transceive, { ...s, tap: newTap() })
    expect(mockModel.sent).toEqual(["VERIFY_PIN", "SET_HEADER", "GROUP_KEYS"])
  })

  it("a wrong PIN on the next tap is the card's refusal, and nothing is reset", async () => {
    const s = sequence()
    mockModel.cutAt = "SET_CARD"
    await expect(setUpPinOnly(transceive, { ...s, tap: newTap() })).rejects.toThrow()
    mockModel.sent = []
    await expect(
      setUpPinOnly(transceive, { ...s, pin: "9753", tap: newTap() }),
    ).rejects.toBeInstanceOf(CardError)
    expect(mockModel.sent).toEqual(["VERIFY_PIN"])
    expect(mockModel.pin).toBe(PIN)
  })

  it("never writes to a card with a PIN this phone did not set", async () => {
    mockModel.pin = "1357"
    await expect(
      setUpPinOnly(transceive, { ...sequence(), tap: newTap() }),
    ).rejects.toEqual(new CardNotOpenError("pin-set"))
    expect(mockModel.sent).toEqual([])
  })

  it("never writes to a card with an owner", async () => {
    mockModel.hasOwner = true
    await expect(
      setUpPinOnly(transceive, { ...sequence(), tap: newTap() }),
    ).rejects.toEqual(new CardNotOpenError("owned"))
    expect(mockModel.sent).toEqual([])
  })

  it("refuses an owner's intent", async () => {
    const s = sequence()
    const intent = freezeSetupIntent({ cardPubkey: PUBKEY, mint: MINT, pin: PIN })
    await expect(
      setUpPinOnly(transceive, { ...s, intent, tap: newTap() }),
    ).rejects.toEqual(new CardNotOpenError("unreadable"))
    expect(mockModel.sent).toEqual([])
  })
})

describe("pinOnlyStage", () => {
  const state = () => ({ info: info(), record: record() } as never)
  it("reads a new card as fresh, a cut one by what it holds, and anything else as other", () => {
    const { intent } = sequence()
    expect(pinOnlyStage(state(), intent)).toBe("fresh")
    mockModel.pin = PIN
    expect(pinOnlyStage(state(), intent)).toBe("pin")
    mockModel.limits = { ...PIN_ONLY_LIMITS }
    mockModel.record = { recordSet: true, mint: MINT, design: "FL2" }
    expect(pinOnlyStage(state(), intent)).toBe("record")
    mockModel.limits = { ...PIN_ONLY_LIMITS, day: 100_000 }
    expect(pinOnlyStage(state(), intent)).toBe("other")
    mockModel.pin = undefined
    expect(pinOnlyStage(state(), intent)).toBe("other")
  })
})

describe("resetPinOnlyCard", () => {
  beforeEach(() => {
    mockModel = newModel({
      pin: PIN,
      limits: { ...PIN_ONLY_LIMITS },
      record: { recordSet: true, mint: MINT, design: "FL2" },
    })
  })

  it("resets an empty card by its PIN in a held tap", async () => {
    mockModel.keepsKey = true
    const result = await resetPinOnlyCard(transceive, { tap: newTap(), pin: PIN })
    expect(result).toEqual({ keyKept: true })
    expect(mockModel.sent).toEqual([
      "VERIFY_PIN",
      ...Array(4).fill("GET_LOG"),
      ...Array(6).fill("RESET_CARD"),
    ])
    expect(mockModel).toMatchObject({ pin: undefined, limits: NO_LIMITS })
    expect(isPinOnlyCard(info())).toBe(false)
  })

  it("says when the card came back under a new key", async () => {
    expect(await resetPinOnlyCard(transceive, { tap: newTap(), pin: PIN })).toEqual({
      keyKept: false,
    })
  })

  it("refuses a card that holds money before its PIN is sent", async () => {
    mockModel.unspent = 2
    await expect(
      resetPinOnlyCard(transceive, { tap: newTap(), pin: PIN }),
    ).rejects.toEqual(new PinOnlyResetRefused("funded"))
    expect(mockModel.sent).toEqual([])
    expect(mockModel.pin).toBe(PIN)
  })

  it("refuses an owned card and a card with no PIN", async () => {
    mockModel.hasOwner = true
    await expect(
      resetPinOnlyCard(transceive, { tap: newTap(), pin: PIN }),
    ).rejects.toEqual(new PinOnlyResetRefused("owned"))
    mockModel = newModel()
    await expect(
      resetPinOnlyCard(transceive, { tap: newTap(), pin: PIN }),
    ).rejects.toEqual(new PinOnlyResetRefused("no-pin"))
  })

  it("a wrong PIN resets nothing", async () => {
    await expect(
      resetPinOnlyCard(transceive, { tap: newTap(), pin: "9753" }),
    ).rejects.toBeInstanceOf(CardError)
    expect(mockModel.sent).toEqual(["VERIFY_PIN"])
    expect(mockModel.pin).toBe(PIN)
  })

  /** The answer to the `nth` RESET_CARD never comes back (the card may have taken it). */
  const losingReset =
    (nth: number): Transceiver =>
    async (apdu) => {
      if (apdu[1] === 0x51) {
        const count = mockModel.sent.filter((name) => name === "RESET_CARD").length + 1
        if (count === nth) {
          await transceive(apdu)
          throw new Error("tag was lost")
        }
      }
      return transceive(apdu)
    }

  it("a lost answer after RESET_CARD went out is not known, never 'not reset'", async () => {
    mockModel.keepsKey = true
    const err = await resetPinOnlyCard(losingReset(6), { tap: newTap(), pin: PIN }).catch(
      (e) => e,
    )
    expect(err).toBeInstanceOf(PinOnlyResetUnknown)
    // A lost answer before RESET_CARD is the tap's failure, as before.
    mockModel = newModel({
      pin: PIN,
      limits: { ...PIN_ONLY_LIMITS },
      record: { recordSet: true, mint: MINT, design: "FL2" },
    })
    const early: Transceiver = async (apdu) => {
      if (apdu[1] === 0x18) throw new Error("tag was lost")
      return transceive(apdu)
    }
    const before = await resetPinOnlyCard(early, { tap: newTap(), pin: PIN }).catch(
      (e) => e,
    )
    expect(before).not.toBeInstanceOf(PinOnlyResetUnknown)
  })

  it("settles a lost reset that went through: the card is read, nothing is sent again", async () => {
    mockModel.keepsKey = true
    await resetPinOnlyCard(losingReset(6), { tap: newTap(), pin: PIN }).catch(
      () => undefined,
    )
    expect(mockModel.pin).toBeUndefined()
    mockModel.sent = []
    const result = await settleLostReset(transceive, { tap: newTap(), pin: PIN })
    expect(result).toEqual({ keyKept: true, resetNow: false })
    expect(mockModel.sent).toEqual([])
  })

  it("settles a lost reset that did not go through: the card is reset in that hold", async () => {
    mockModel.keepsKey = true
    // The first RESET_CARD's answer is lost before the card counted it.
    const nothingTaken: Transceiver = async (apdu) => {
      if (apdu[1] === 0x51) throw new Error("tag was lost")
      return transceive(apdu)
    }
    const err = await resetPinOnlyCard(nothingTaken, { tap: newTap(), pin: PIN }).catch(
      (e) => e,
    )
    expect(err).toBeInstanceOf(PinOnlyResetUnknown)
    expect(mockModel.pin).toBe(PIN)
    mockModel.sent = []
    const result = await settleLostReset(transceive, { tap: newTap(), pin: PIN })
    expect(result).toEqual({ keyKept: true, resetNow: true })
    expect(mockModel.sent).toEqual([
      "VERIFY_PIN",
      ...Array(4).fill("GET_LOG"),
      ...Array(6).fill("RESET_CARD"),
    ])
    expect(mockModel.pin).toBeUndefined()
  })
})

describe("pinOnlySetUpOfAnother", () => {
  const OTHER = "03" + "11".repeat(32)
  const setUp = (
    cardPubkey: string,
    over: Partial<Pick<CardSetup, "intent" | "status">> = {},
  ): Pick<CardSetup, "intent" | "status"> => ({
    intent: {
      cardPubkey,
      mint: MINT,
      unit: 0,
      refundKey: null,
      design: null,
      pinChosen: true,
      pinOnly: true,
    },
    status: "set-up",
    ...over,
  })

  it("true for a finished PIN-only set-up of another card", () => {
    expect(pinOnlySetUpOfAnother({ [OTHER]: setUp(OTHER) }, PUBKEY)).toBe(true)
  })

  it("false for this card's own record, whatever the case of its key", () => {
    const upper = PUBKEY.toUpperCase()
    expect(pinOnlySetUpOfAnother({ [upper]: setUp(upper) }, upper.toLowerCase())).toBe(
      false,
    )
  })

  it("false for a set-up not finished, an owner's set-up, or no records", () => {
    expect(
      pinOnlySetUpOfAnother({ [OTHER]: setUp(OTHER, { status: "started" }) }, PUBKEY),
    ).toBe(false)
    const { pinOnly: _, ...ownerIntent } = setUp(OTHER).intent
    expect(
      pinOnlySetUpOfAnother(
        { [OTHER]: { intent: ownerIntent, status: "set-up" } },
        PUBKEY,
      ),
    ).toBe(false)
    expect(pinOnlySetUpOfAnother(undefined, PUBKEY)).toBe(false)
    expect(pinOnlySetUpOfAnother({}, PUBKEY)).toBe(false)
  })
})
