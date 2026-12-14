/**
 * ENG-616: the Cashu card top-up engine, against a mint that really signs and
 * a card that stores proofs like the applet. What it pins:
 *   - nothing is paid before the quote and the blinding data are saved;
 *   - the mint's quote state, not the wallet's answer, decides "paid", and a
 *     record that was ever sent for payment is dropped only once the mint
 *     still holds it unpaid well after it expired;
 *   - a paid quote is minted without the card, before the mint stops issuing
 *     it, and a quote near its expiry is never paid;
 *   - a lost mint answer is recovered by NUT-09 restore, never a second mint;
 *   - every proof is DLEQ-checked and checked to rebuild on the card before
 *     anything is written to it;
 *   - a resumed load never writes a proof the card already holds, nor one the
 *     mint has already seen spent;
 *   - spent slots are room only as `reclaimable`, and CLEAR_SPENT is sent by
 *     the load tap's reclaim alone, only once the mint has settled every
 *     spent slot (or the slot holds no proof); `loadTopUp` itself never clears;
 *   - a card's unfinished top-ups hold its slots and its unit.
 */
import * as Keychain from "react-native-keychain"

import {
  Amount,
  MintOperationError,
  SerializedBlindedSignature,
  hashToCurve,
} from "@cashu/cashu-ts"

import {
  CardProofSlot,
  getProof,
  getSlotStatuses,
  toHex,
} from "../../app/utils/cashu-card"
import { signMintQuote } from "../../app/utils/cashu-card-topup/nut20"
import { buildCardP2PKSecret } from "../../app/utils/cashu-card-outputs"
import { coversEveryAmount, targetPieces } from "../../app/utils/cashu-card-shape"
import {
  CardInventory,
  EXPIRY_GRACE_MS,
  MIN_PAY_WINDOW_MS,
  PAY_WINDOW_MS,
  PayArgs,
  PayOutcome,
  TopUpDeps,
  TopUpError,
  TopUpRecord,
  advanceTopUps,
  cancelTopUp,
  cardCommitments,
  createTopUpStore,
  loadTopUp,
  mintTopUp,
  payTopUp,
  payWindowMs,
  prepareTopUp,
  proofStatesForLoad,
  reclaimPlan,
  reclaimProofKey,
  reclaimSpentSlots,
  reclaimVerdicts,
  unfinishedTopUps,
} from "../../app/utils/cashu-card-topup"
import { FakeCard, FakeMint, createFakeCard, createFakeMint } from "../helpers/fake-cashu"

const CARD = createFakeCard(1).pubkey
const RECLAIM_CONTEXT = { mintUrl: "https://mint.test", cardPubkey: CARD }
const OTHER_CARD = "03" + "cd".repeat(32)
const WALLET = "btc-wallet-id"
const EMPTY_CARD = { empty: 32, hasOwner: true, major: 2 }
/** 1000 as a top-up mints it onto an empty card (ENG-700), largest first: 19 outputs. */
const SHAPE_1000 = [256, 256, 128, 128, 64, 64, 32, 16, 16, 8, 8, 8, 4, 4, 2, 2, 2, 1, 1]

let clock: number
let mint: FakeMint
let card: FakeCard
let pay: jest.Mock<Promise<PayOutcome>, [PayArgs]>
let deps: TopUpDeps
let ids: number

const settlesOnPay = (outcome: PayOutcome = { kind: "paid" }) =>
  pay.mockImplementation(async ({ paymentRequest }) => {
    const [id] =
      [...mint.quotes.entries()].find(([, q]) => q.request === paymentRequest) ?? []
    if (id && outcome.kind === "paid") mint.settle(id)
    return outcome
  })

type PrepareOver = Omit<Partial<Parameters<typeof prepareTopUp>[1]>, "card"> & {
  card?: Partial<Parameters<typeof prepareTopUp>[1]["card"]>
}

/** A top-up prepared for a card with an owner (2.0: an ownerless card takes none). */
const prepare = (amount = 1000, { card: cardOver, ...over }: PrepareOver = {}) =>
  prepareTopUp(deps, {
    cardPubkey: CARD,
    unit: "sat",
    amount,
    walletId: WALLET,
    card: { ...EMPTY_CARD, ...cardOver },
    ...over,
  })

/** A top-up through payment and minting, ready to load. */
const minted = async (amount = 1000) => {
  settlesOnPay()
  const record = await prepare(amount)
  await payTopUp(deps, record.id)
  return (await mintTopUp(deps, record.id)).record
}

/** The engine's clock, in ms, `ms` past a quote's expiry (which is in unix seconds). */
const pastExpiry = (record: TopUpRecord, ms: number) =>
  (record.quote.expiry as number) * 1000 + ms

/** How the mint knows a card proof: Y = hash_to_curve(secret). */
const yOf = (nonce: string) =>
  toHex(
    hashToCurve(new TextEncoder().encode(buildCardP2PKSecret(nonce, CARD))).toBytes(true),
  )

const nonceAt = (slot: number) => toHex(card.slots[slot].slice(13, 45))

/**
 * A load against the fake card, asking the mint first as the app does, and
 * taking the reclaim's read of the card (`inventory`) when the tap has one.
 */
const loadOnCard = async (id: string, inventory?: CardInventory) =>
  loadTopUp(deps, {
    id,
    transceive: card.transceive,
    card: { maxSlots: 32 },
    mintStates: await proofStatesForLoad(deps, id),
    inventory,
  })

/** The first load's tap is lost after `landed` LOAD_PROOFs reach the card. */
const cutLoadAfter = async (id: string, landed: number) => {
  const answer = card.transceive.getMockImplementation()!
  let loads = 0
  card.transceive.mockImplementation(async (apdu) => {
    if (apdu[1] === 0x30 && loads === landed) throw new Error("Tag was lost")
    const response = await answer(apdu)
    if (apdu[1] === 0x30) loads += 1
    return response
  })
  await expect(loadOnCard(id)).rejects.toThrow("Tag was lost")
  card.transceive.mockImplementation(answer)
  card.transceive.mockClear()
}

beforeEach(async () => {
  await Keychain.resetInternetCredentials({ server: "flashcard-v2-topups" })
  jest.clearAllMocks()
  clock = 1_000
  mint = createFakeMint({ now: () => clock })
  // A small card: the engine's slot logic is the same at 32 places as at 128.
  card = createFakeCard(32)
  pay = jest.fn(async (_args: PayArgs) => ({ kind: "paid" } as PayOutcome))
  ids = 0
  deps = {
    mint,
    store: createTopUpStore(() => clock),
    pay,
    now: () => clock,
    newId: () => {
      ids += 1
      return `id-${ids}`
    },
  }
})

describe("prepareTopUp", () => {
  it("quotes the amount locked to a key only this app holds, and saves it with its outputs before anything is paid", async () => {
    const record = await prepare(1000)

    expect(mint.createQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        unit: "sat",
        amount: 1000,
        pubkey: expect.stringMatching(/^0[23][0-9a-f]{64}$/),
      }),
    )
    expect(pay).not.toHaveBeenCalled()
    expect(await deps.store.get(record.id)).toEqual(record)
    expect(record).toMatchObject({
      state: "quoted",
      unit: "sat",
      amount: 1000,
      keysetId: mint.keysetId,
    })
    expect(record.lockKey).toMatch(/^[0-9a-f]{64}$/)
    // When the quote arrived, on the phone's clock, and its life, off the invoice.
    expect(record.quote).toMatchObject({
      requestedAt: clock,
      quotedAt: clock,
      lifeMs: mint.ttlSeconds.sat * 1000,
    })
    // 1000 as the covering shape (ENG-700): the ladder 1..256, the spares 1, 2,
    // 4, 8 and 256+128+64+16+8+2 for the rest, largest first. Every amount
    // from 1 to 1000 pays exactly from it; 512+256+128+64+32+8 paid only
    // multiples of 8. Each output is a card secret.
    expect(record.outputs.map((o) => o.amount)).toEqual(SHAPE_1000)
    expect(coversEveryAmount(record.outputs.map((o) => o.amount))).toBe(true)
    record.outputs.forEach((output) => {
      const { nonce } = JSON.parse(output.secret)[1]
      expect(output.secret).toBe(buildCardP2PKSecret(nonce, CARD))
    })
    expect(record.payment).toEqual({
      walletId: WALLET,
      idempotencyKey: expect.any(String),
      dispatched: false,
      everDispatched: false,
    })
  })

  it("refuses an amount out of range, or one the card has no room for, before asking the mint", async () => {
    await expect(prepare(0)).rejects.toMatchObject({ reason: "amount" })
    await expect(prepare(1_000_001)).rejects.toMatchObject({ reason: "amount" })
    await expect(prepare(2.5)).rejects.toMatchObject({ reason: "amount" })
    // 1023 needs ten slots; the card has nine empty.
    await expect(prepare(1023, { card: { empty: 9 } })).rejects.toMatchObject({
      reason: "slots",
    })
    expect(mint.createQuote).not.toHaveBeenCalled()
    await expect(prepare(1023, { card: { empty: 10 } })).resolves.toBeTruthy()
  })

  it("counts spent slots as room only as `reclaimable`: a spent slot is owed until the mint settles it", async () => {
    // Nine empty and twenty spent: the old rule (empty + spent) said yes.
    const spentCard = { empty: 9, spent: 20 }
    await expect(prepare(1023, { card: spentCard })).rejects.toMatchObject({
      reason: "slots",
    })
    expect(mint.createQuote).not.toHaveBeenCalled()
    // The load tap's reclaim will free every spent slot (`reclaimPlan`): room.
    await expect(
      prepare(1023, { card: { ...spentCard, reclaimable: 20 } }),
    ).resolves.toBeTruthy()
  })

  it("counts reclaimable slots against an unfinished top-up's hold like empty ones", async () => {
    // Ten slots held by a minted top-up; zero empty and ten reclaimable is no room.
    pay.mockResolvedValue({ kind: "paid" })
    await minted(1023)
    await expect(
      prepare(1, { card: { empty: 0, reclaimable: 10 } }),
    ).rejects.toMatchObject({ reason: "slots" })
    await expect(
      prepare(1, { card: { empty: 0, reclaimable: 11 } }),
    ).resolves.toBeTruthy()
  })

  const wrongQuotes: [string, Record<string, unknown>][] = [
    ["another amount", { amount: 999 }],
    ["another unit", { unit: "usd" }],
    ["a quote already paid", { state: "PAID" }],
    ["a quote locked to another key", { pubkey: "02" + "11".repeat(32) }],
    // Its age could then be told only against the mint's clock.
    ["an invoice that cannot be read", { request: "lnbc1notaninvoice" }],
    ["a quote that expires before its invoice was issued", { expiry: 0 }],
  ]
  wrongQuotes.forEach(([name, wrong]) => {
    it(`refuses ${name} and saves nothing`, async () => {
      const real = (mint.createQuote as jest.Mock).getMockImplementation()!
      ;(mint.createQuote as jest.Mock).mockImplementationOnce(async (args) => ({
        ...(await real(args)),
        ...wrong,
      }))
      await expect(prepare(1000)).rejects.toMatchObject({ reason: "quote" })
      expect(await deps.store.list()).toEqual([])
    })
  })
})

describe("prepareTopUp shapes the card as a covering ladder (ENG-700)", () => {
  const amounts = (record: TopUpRecord) => record.outputs.map((o) => o.amount)
  const sorted = (pieces: number[]) => [...pieces].sort((x, y) => x - y)

  it("mints 60 sats as the 12-piece covering shape, not 32+16+8+4", async () => {
    const record = await prepare(60)

    expect(sorted(amounts(record))).toEqual([1, 1, 2, 2, 2, 4, 4, 4, 8, 8, 8, 16])
    // Every amount from 1 to 60 pays exactly offline; 32+16+8+4 paid only multiples of 4.
    expect(coversEveryAmount(amounts(record))).toBe(true)
    expect(amounts(record).reduce((a, b) => a + b, 0)).toBe(60)
    expect(mint.createQuote).toHaveBeenCalledWith(expect.objectContaining({ amount: 60 }))
  })

  it("fills the gaps of the card's pieces as last read", async () => {
    // A card shaped the old way, 32+16+8+4: 3 more makes the whole card cover 1..63.
    const filled = await prepare(3, { card: { pieces: [32, 16, 8, 4] } })
    expect(sorted(amounts(filled))).toEqual([1, 2])
    expect(coversEveryAmount([32, 16, 8, 4, ...amounts(filled)])).toBe(true)

    // A card holding a 16: 100 more completes the whole card's target shape for
    // 116 in twelve pieces, where 100 shaped alone would take thirteen.
    const completed = await prepare(100, { card: { pieces: [16] } })
    expect(sorted([16, ...amounts(completed)])).toEqual(targetPieces(116))
    expect(amounts(completed)).toHaveLength(12)

    // The slot read was lost: the amount is shaped on its own.
    const alone = await prepare(100, { card: { pieces: undefined } })
    expect(sorted(amounts(alone))).toEqual(targetPieces(100))
  })

  it("counts the card's unfinished top-ups' outputs as pieces the card will hold", async () => {
    // A top-up of 16 into one free slot: a single 16, paid and minted, not loaded.
    settlesOnPay()
    const held = await prepare(16, { card: { empty: 1 } })
    expect(amounts(held)).toEqual([16])
    await payTopUp(deps, held.id)
    await mintTopUp(deps, held.id)

    // The card as read holds nothing yet; the 16 it is owed is filled around.
    const record = await prepare(100, { card: { empty: 32, pieces: [] } })
    expect(sorted([16, ...amounts(record)])).toEqual(targetPieces(116))
  })

  it("degrades to fit the room, never below the fewest pieces", async () => {
    // Four free slots: 60 fits as 32+16+8+4, as it did before shaping.
    const tight = await prepare(60, { card: { empty: 4 } })
    expect(amounts(tight)).toEqual([32, 16, 8, 4])
    // Three do not: the refusal is at the fewest pieces.
    await expect(prepare(60, { card: { empty: 3 } })).rejects.toMatchObject({
      reason: "slots",
      message: "the top-up needs 4 slots and the card has 3 free",
    })
    // Nine free: the fewest pieces that still cover 1..60.
    const nine = await prepare(60, { card: { empty: 9 } })
    expect(sorted(amounts(nine))).toEqual([1, 1, 2, 4, 4, 8, 8, 16, 16])
    expect(coversEveryAmount(amounts(nine))).toBe(true)
  })

  it("shapes only into the slots empty now: the extra pieces never lean on the load tap's reclaim", async () => {
    // Five empty and ten reclaimable: the 12-piece shape would need seven of
    // the reclaimed slots, and a burn at an offline till before the load tap
    // stops the reclaim. It mints into the five empty slots alone.
    const five = await prepare(60, { card: { empty: 5, reclaimable: 10 } })
    expect(amounts(five).length).toBeLessThanOrEqual(5)
    expect(amounts(five).reduce((a, b) => a + b, 0)).toBe(60)

    // Two empty: the fewest pieces need the reclaim, as they did before
    // shaping, and the top-up takes no more than them.
    const two = await prepare(60, { card: { empty: 2, reclaimable: 10 } })
    expect(amounts(two)).toEqual([32, 16, 8, 4])

    // An unfinished top-up holds slots too: what is empty now is less its hold.
    await minted(3) // 2+1: two slots held
    const held = await prepare(60, { card: { empty: 6, reclaimable: 10 } })
    expect(amounts(held)).toEqual([32, 16, 8, 4])
  })

  it("a shaped 60-sat top-up holds its 12 slots against the next one", async () => {
    await minted(60)

    expect(cardCommitments(await deps.store.list(), CARD)).toEqual({
      slots: 12,
      units: ["sat"],
    })
    // Thirteen empty, twelve held: one free, and 3 sats needs two.
    await expect(prepare(3, { card: { empty: 13 } })).rejects.toMatchObject({
      reason: "slots",
    })
    await expect(prepare(1, { card: { empty: 13 } })).resolves.toBeTruthy()
  })
})

describe("a card's unfinished top-ups hold its slots and its unit", () => {
  it("counts the slots of a top-up paid for and not loaded, so a second one cannot be paid into no room", async () => {
    // 1023 sats: ten slots, minted and not on the card.
    await minted(1023)
    // The card as last read: twelve empty, which the first top-up will take ten of.
    await expect(prepare(1023, { card: { empty: 12 } })).rejects.toMatchObject({
      reason: "slots",
    })
    expect(mint.createQuote).toHaveBeenCalledTimes(1)
    // Two slots are still free.
    await expect(prepare(3, { card: { empty: 12 } })).resolves.toBeTruthy()
  })

  it("counts a quote whose payment may be out, and not one never sent or refused", async () => {
    const out = await prepare(1023)
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, out.id)
    const refused = await prepare(1023)
    pay.mockResolvedValueOnce({ kind: "failed", message: "insufficient balance" })
    await payTopUp(deps, refused.id)
    await prepare(1023)

    expect(cardCommitments(await deps.store.list(), CARD.toUpperCase())).toEqual({
      slots: 10,
      units: ["sat"],
    })
  })

  it("refuses a unit other than the card's, or than an unfinished top-up's, before asking the mint", async () => {
    await expect(
      prepare(100, { unit: "usd", card: { empty: 32, unit: "sat" } }),
    ).rejects.toMatchObject({ reason: "unit" })

    // An empty card, with a USD top-up minted and not loaded (the flag was on).
    const usd = await minted(100)
    await deps.store.update(usd.id, (r) => ({ ...r, unit: "usd" }))
    await expect(prepare(100, { unit: "sat" })).rejects.toMatchObject({
      reason: "unit",
    })
    expect(mint.createQuote).toHaveBeenCalledTimes(1)
    expect(mint.activeKeyset).toHaveBeenCalledTimes(1)
  })
})

describe("payTopUp", () => {
  it("marks the payment dispatched before the wallet is asked, then records the invoice paid", async () => {
    const record = await prepare()
    let savedDuringPay: TopUpRecord["payment"] | undefined
    pay.mockImplementation(async () => {
      savedDuringPay = (await deps.store.get(record.id))?.payment
      return { kind: "paid" }
    })

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(savedDuringPay).toMatchObject({ dispatched: true, everDispatched: true })
    expect(pay).toHaveBeenCalledWith({
      walletId: WALLET,
      paymentRequest: record.quote.request,
      idempotencyKey: record.payment.idempotencyKey,
      isRetry: false,
    })
    expect(result).toEqual({ status: "paid" })
    expect(after.state).toBe("paid")
  })

  it("never pays an invoice the mint already holds as paid", async () => {
    const record = await prepare()
    mint.settle(record.quote.id)

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(pay).not.toHaveBeenCalled()
    expect(result).toEqual({ status: "paid" })
    expect(after.state).toBe("paid")
  })

  it("a first dispatch refused before it ran takes a fresh key; the record still counts as once sent", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "failed", message: "insufficient balance" })

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(result).toEqual({ status: "failed", message: "insufficient balance" })
    expect(after.state).toBe("quoted")
    expect(after.payment.dispatched).toBe(false)
    expect(after.payment.everDispatched).toBe(true)
    expect(after.payment.idempotencyKey).not.toBe(record.payment.idempotencyKey)
  })

  it("an unknown outcome keeps the key, and the retry goes out as a retry of it", async () => {
    const record = await prepare()
    pay.mockRejectedValueOnce(new Error("Network request failed"))

    const first = await payTopUp(deps, record.id)
    expect(first.result).toEqual({ status: "unknown", message: "Network request failed" })
    expect(first.record.payment).toMatchObject({
      dispatched: true,
      idempotencyKey: record.payment.idempotencyKey,
    })

    await payTopUp(deps, record.id)
    expect(pay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        idempotencyKey: record.payment.idempotencyKey,
        isRetry: true,
      }),
    )
  })

  it("a retry refused before it ran says nothing about the dispatch whose answer was lost: same key, still unknown", async () => {
    const record = await prepare()
    pay.mockRejectedValueOnce(new Error("Network request failed"))
    await payTopUp(deps, record.id)
    // The server is still executing the first dispatch: the retry is refused.
    pay.mockResolvedValueOnce({ kind: "failed", message: "busy" })

    const retry = await payTopUp(deps, record.id)

    expect(retry.result).toEqual({ status: "unknown", message: "busy" })
    expect(retry.record.payment).toMatchObject({
      dispatched: true,
      everDispatched: true,
      idempotencyKey: record.payment.idempotencyKey,
    })
    await payTopUp(deps, record.id)
    expect(pay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        idempotencyKey: record.payment.idempotencyKey,
        isRetry: true,
      }),
    )
  })

  it("a retry answered with IBEX's failure, which the server caches under the key, retires the key: the next Pay is a first dispatch", async () => {
    const record = await prepare()
    pay.mockRejectedValueOnce(new Error("Network request failed"))
    await payTopUp(deps, record.id)
    // The first dispatch ran and failed at IBEX (a route failure); the
    // server replays that cached FAILURE, with no error, to every retry.
    pay.mockResolvedValueOnce({ kind: "failed", definitive: true })

    const retry = await payTopUp(deps, record.id)

    expect(pay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        idempotencyKey: record.payment.idempotencyKey,
        isRetry: true,
      }),
    )
    expect(retry.result).toEqual({ status: "failed" })
    expect(retry.record.payment).toMatchObject({
      dispatched: false,
      everDispatched: true,
    })
    expect(retry.record.payment.idempotencyKey).not.toBe(record.payment.idempotencyKey)

    await payTopUp(deps, record.id)
    expect(pay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        idempotencyKey: retry.record.payment.idempotencyKey,
        isRetry: false,
      }),
    )
  })

  it("never pays a fresh quote whose whole life is shorter than the least pay window, even quoted again", async () => {
    mint.ttlSeconds.sat = MIN_PAY_WINDOW_MS / 2_000
    const record = await prepare()

    const { result } = await payTopUp(deps, record.id)

    expect(result).toEqual({ status: "expired" })
    expect(mint.createQuote).toHaveBeenCalledTimes(2)
    expect(pay).not.toHaveBeenCalled()
  })

  it("quotes again, and pays the new invoice under a new key, when a quote never sent is too close to its expiry", async () => {
    const record = await prepare()
    clock = pastExpiry(record, -PAY_WINDOW_MS + 1)

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(result).toEqual({ status: "paid" })
    expect(mint.createQuote).toHaveBeenCalledTimes(2)
    expect(after.quote.id).not.toBe(record.quote.id)
    expect(after.lockKey).not.toBe(record.lockKey)
    expect(after.outputs).toEqual(record.outputs)
    expect(pay).toHaveBeenCalledTimes(1)
    expect(pay).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentRequest: after.quote.request,
        idempotencyKey: after.payment.idempotencyKey,
      }),
    )
    expect(after.payment.idempotencyKey).not.toBe(record.payment.idempotencyKey)
  })

  it("never pays a quote once sent when too little of its life is left, and never quotes it again", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)
    clock = pastExpiry(record, -PAY_WINDOW_MS + 1)

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(result).toEqual({ status: "expired" })
    expect(pay).toHaveBeenCalledTimes(1)
    expect(mint.createQuote).toHaveBeenCalledTimes(1)
    expect(after.quote.id).toBe(record.quote.id)
    expect(after.lockKey).toBe(record.lockKey)
  })

  it("the same holds after a refusal: an expired quote once sent is left to the mint", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "failed", message: "insufficient balance" })
    await payTopUp(deps, record.id)
    clock = pastExpiry(record, 1)

    await expect(payTopUp(deps, record.id)).resolves.toMatchObject({
      result: { status: "expired" },
    })
    expect(pay).toHaveBeenCalledTimes(1)
  })

  it("sizes the pay window to the quote: a quarter of its life, between the least window and two minutes", () => {
    // A sat quote on phoenixd's hour-long invoice.
    expect(payWindowMs(3_600_000)).toBe(PAY_WINDOW_MS)
    expect(payWindowMs(240_000)).toBe(60_000)
    // A usd quote on a 60 s Flash invoice: paid only in its first 20 s.
    expect(payWindowMs(60_000)).toBe(MIN_PAY_WINDOW_MS)
    expect(MIN_PAY_WINDOW_MS).toBe(40_000)
  })
})

describe("a usd top-up, whose quote lives 60 s (IBEX's cap on the Flash invoice behind it)", () => {
  const USD_CARD = { empty: 32, unit: "usd" as const }
  const prepareUsd = (amount = 500) => prepare(amount, { unit: "usd", card: USD_CARD })

  it("pays a fresh quote and mints it inside its life, under the usd keyset", async () => {
    settlesOnPay()
    const record = await prepareUsd()
    expect(record.quote.lifeMs).toBe(60_000)

    await expect(payTopUp(deps, record.id)).resolves.toMatchObject({
      result: { status: "paid" },
    })
    expect(mint.createQuote).toHaveBeenCalledTimes(1)
    clock += 5_000
    const { record: after } = await mintTopUp(deps, record.id)

    expect(after.state).toBe("minted")
    expect(after.proofs?.every((proof) => proof.keysetId === mint.usdKeysetId)).toBe(true)
    expect(after.proofs?.reduce((sum, proof) => sum + proof.amount, 0)).toBe(500)
  })

  it("retries under the same key after an unknown answer while the window is open, and mints", async () => {
    const record = await prepareUsd()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)
    // 15 s in, 45 s left: more than the 40 s window.
    clock += 15_000
    settlesOnPay()

    await expect(payTopUp(deps, record.id)).resolves.toMatchObject({
      result: { status: "paid" },
    })
    expect(pay).toHaveBeenCalledTimes(2)
    expect(pay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        paymentRequest: record.quote.request,
        idempotencyKey: record.payment.idempotencyKey,
        isRetry: true,
      }),
    )
    expect(mint.createQuote).toHaveBeenCalledTimes(1)
    await expect(mintTopUp(deps, record.id)).resolves.toMatchObject({ status: "minted" })
  })

  it("quotes again once a quote never sent is past its first 20 s, and pays the new one", async () => {
    settlesOnPay()
    const record = await prepareUsd()
    clock += 21_000

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(result).toEqual({ status: "paid" })
    expect(mint.createQuote).toHaveBeenCalledTimes(2)
    expect(pay).toHaveBeenCalledTimes(1)
    expect(pay).toHaveBeenCalledWith(
      expect.objectContaining({ paymentRequest: after.quote.request }),
    )
    await expect(mintTopUp(deps, record.id)).resolves.toMatchObject({ status: "minted" })
  })

  it("never retries a sent quote past its first 20 s", async () => {
    const record = await prepareUsd()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)
    clock += 21_000

    await expect(payTopUp(deps, record.id)).resolves.toMatchObject({
      result: { status: "expired" },
    })
    expect(pay).toHaveBeenCalledTimes(1)
    expect(mint.createQuote).toHaveBeenCalledTimes(1)
  })

  it("counts the time the quote took to arrive against paying it", async () => {
    settlesOnPay()
    // The mint takes 10 s to answer: the invoice is 10 s old when its quote arrives.
    const real = (mint.createQuote as jest.Mock).getMockImplementation()!
    ;(mint.createQuote as jest.Mock).mockImplementationOnce(async (args) => {
      const quote = await real(args)
      clock += 10_000
      return quote
    })
    const record = await prepareUsd()
    // 11 s after the quote arrived, 21 s after its invoice was issued.
    clock += 11_000

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(result).toEqual({ status: "paid" })
    expect(mint.createQuote).toHaveBeenCalledTimes(2)
    expect(after.quote.request).not.toBe(record.quote.request)
    expect(pay).toHaveBeenCalledTimes(1)
    expect(pay).toHaveBeenCalledWith(
      expect.objectContaining({ paymentRequest: after.quote.request }),
    )
  })
})

describe("mintTopUp", () => {
  it("waits while the mint has not seen the payment", async () => {
    const record = await prepare()
    const { status } = await mintTopUp(deps, record.id)
    expect(status).toBe("waiting")
    expect(mint.mint).not.toHaveBeenCalled()
  })

  it("waits while a mint call for the quote is running (PENDING), without a restore", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    mint.quotes.get(record.quote.id)!.state = "PENDING"

    await expect(mintTopUp(deps, record.id)).resolves.toMatchObject({ status: "waiting" })
    expect(mint.mint).not.toHaveBeenCalled()
    expect(mint.restore).not.toHaveBeenCalled()
  })

  it("mints with the quote's NUT-20 signature, checks every proof, saves them and drops the lock key", async () => {
    const record = await minted(1000)

    expect(record.state).toBe("minted")
    expect(record.lockKey).toBeUndefined()
    expect(record.proofs?.map((p) => p.amount)).toEqual(SHAPE_1000)
    record.proofs?.forEach((proof, i) => {
      expect(proof.keysetId).toBe(mint.keysetId)
      expect(buildCardP2PKSecret(proof.nonce, CARD)).toBe(record.outputs[i].secret)
      expect(proof.C).toMatch(/^0[23][0-9a-f]{64}$/)
    })
    expect(mint.mint).toHaveBeenCalledTimes(1)
  })

  it("mints once when asked twice at once (the screen and the card-free pass)", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)

    const [a, b] = await Promise.all([
      mintTopUp(deps, record.id),
      mintTopUp(deps, record.id),
    ])

    expect(a.status).toBe("minted")
    expect(b.status).toBe("minted")
    expect(mint.mint).toHaveBeenCalledTimes(1)
  })

  it("recovers the signatures with NUT-09 when a mint's answer was lost, instead of minting again", async () => {
    settlesOnPay()
    const record = await prepare(1000)
    await payTopUp(deps, record.id)
    // The mint signs, and the answer never arrives.
    const signOnce = (mint.mint as jest.Mock).getMockImplementation()
    ;(mint.mint as jest.Mock).mockImplementationOnce(async (args) => {
      await signOnce?.(args)
      throw new Error("Network request failed")
    })

    const { status, record: after } = await mintTopUp(deps, record.id)

    expect(status).toBe("minted")
    expect(mint.restore).toHaveBeenCalledTimes(1)
    expect(mint.mint).toHaveBeenCalledTimes(1)
    expect(after.proofs).toHaveLength(SHAPE_1000.length)
  })

  it("a mint failure that did not issue the quote is not papered over", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    ;(mint.mint as jest.Mock).mockRejectedValueOnce(new Error("503"))

    await expect(mintTopUp(deps, record.id)).rejects.toThrow("503")
    expect((await deps.store.get(record.id))?.state).toBe("paid")
    expect(mint.restore).not.toHaveBeenCalled()
  })

  it("a paid quote past its expiry is refused by the mint, as Nutshell does, and the engine says so", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    clock = pastExpiry(record, 1_000)

    await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({ reason: "expired" })
    expect(mint.quotes.get(record.quote.id)?.state).toBe("PAID")
    const after = await deps.store.get(record.id)
    expect(after?.state).toBe("paid")
    expect(after?.lockKey).toBe(record.lockKey)
  })

  it("reads Nutshell 0.20.3's form of the refusal (code 11000, same detail) the same way", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    ;(mint.mint as jest.Mock).mockRejectedValueOnce(
      new MintOperationError(11000, "quote expired"),
    )

    await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({ reason: "expired" })
  })

  it("any other refusal from the mint is its own answer, never read as the quote's expiry", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    clock = pastExpiry(record, 1_000)
    ;(mint.mint as jest.Mock).mockRejectedValueOnce(
      new MintOperationError(11000, "transaction error"),
    )

    const err = await mintTopUp(deps, record.id).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(MintOperationError)
    expect((await deps.store.get(record.id))?.mintRefused).toBeUndefined()
  })

  it("a call that got no answer is read as the quote's expiry only when its age and the phone's clock both say so", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    clock = pastExpiry(record, 1_000)
    ;(mint.mint as jest.Mock).mockRejectedValueOnce(new Error("Network request failed"))

    await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({ reason: "expired" })
  })

  it("resumes an ISSUED quote by restore alone (the app died after the mint signed)", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    // The mint call went out and signed; the app died before the answer.
    const outputs = record.outputs.map((o) => ({
      id: record.keysetId,
      amount: Amount.from(o.amount),
      B_: o.B_,
    }))
    await mint.mint({
      quote: record.quote.id,
      outputs,
      signature: signMintQuote(record.lockKey!, record.quote.id, outputs),
    })
    ;(mint.mint as jest.Mock).mockClear()

    const { status, record: after } = await mintTopUp(deps, record.id)

    expect(status).toBe("minted")
    expect(mint.mint).not.toHaveBeenCalled()
    expect(mint.restore).toHaveBeenCalledTimes(1)
    expect(after.proofs?.map((p) => p.amount)).toEqual(SHAPE_1000)
  })

  it("refuses a signature whose DLEQ proof does not verify, and keeps nothing", async () => {
    settlesOnPay()
    const record = await prepare(8)
    await payTopUp(deps, record.id)
    const real = (mint.mint as jest.Mock).getMockImplementation()
    ;(mint.mint as jest.Mock).mockImplementationOnce(async (args) => {
      const signatures = await real?.(args)
      return signatures.map((s: { dleq: { e: string; s: string } }) => ({
        ...s,
        dleq: { ...s.dleq, s: "11".repeat(32) },
      }))
    })

    await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({ reason: "dleq" })
    const after = await deps.store.get(record.id)
    expect(after?.state).toBe("paid")
    expect(after?.proofs).toBeUndefined()
  })
  it("refuses a signature that comes without a DLEQ proof", async () => {
    settlesOnPay()
    const record = await prepare(8)
    await payTopUp(deps, record.id)
    const real = (mint.mint as jest.Mock).getMockImplementation()
    ;(mint.mint as jest.Mock).mockImplementationOnce(async (args) => {
      const signatures = await real?.(args)
      return signatures.map(({ dleq: _dleq, ...s }: { dleq: unknown }) => s)
    })

    await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({ reason: "dleq" })
    expect((await deps.store.get(record.id))?.proofs).toBeUndefined()
  })
})

describe("advanceTopUps: minting without the card", () => {
  it("mints a payment that landed after the user left, card or no card, while the mint still issues it", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "pending" })
    await payTopUp(deps, record.id)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 1 })

    // The Lightning payment settles; the app is still open, the card is not near.
    mint.settle(record.quote.id)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })

    expect((await deps.store.get(record.id))?.state).toBe("minted")
    expect(card.transceive).not.toHaveBeenCalled()
    // The next morning, past the quote's expiry: the proofs are already saved.
    clock = pastExpiry(record, 12 * 3_600_000)
    await expect(loadOnCard(record.id)).resolves.toMatchObject({ state: "loaded" })
  })

  it("a paid quote left until after its expiry can no longer be minted: saved as paid and refused, and no later pass asks again", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "pending" })
    await payTopUp(deps, record.id)
    mint.settle(record.quote.id)
    clock = pastExpiry(record, 1_000)

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    // The mint holds the money: the record says paid, never "expired unpaid".
    expect(await deps.store.get(record.id)).toMatchObject({
      state: "paid",
      mintRefused: "expired",
      lockKey: record.lockKey,
    })
    expect(mint.mint).toHaveBeenCalledTimes(1)

    // Every later pass (each foreground) leaves it alone: no POST for it.
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(mint.mint).toHaveBeenCalledTimes(1)
    // Finish asks the mint once more, and hears the same; Dismiss is refused.
    await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({ reason: "expired" })
    expect(mint.mint).toHaveBeenCalledTimes(2)
    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })
    expect(await deps.store.get(record.id)).toMatchObject({ state: "paid" })
  })

  it("saves a sent quote the mint holds as paid as paid before minting it, so a failed mint call leaves it paid", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "pending" })
    await payTopUp(deps, record.id)
    mint.settle(record.quote.id)
    ;(mint.mint as jest.Mock).mockRejectedValueOnce(new Error("503"))

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 1 })
    const after = await deps.store.get(record.id)
    expect(after?.state).toBe("paid")
    expect(after?.mintRefused).toBeUndefined()

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect((await deps.store.get(record.id))?.state).toBe("minted")
  })

  it("drops a quote the mint still holds unpaid past its expiry and the grace, whether it was sent or not", async () => {
    const sent = await prepare(8)
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, sent.id)
    const neverSent = await prepare(16)

    clock = pastExpiry(sent, EXPIRY_GRACE_MS)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 1 })
    expect(await deps.store.list()).toHaveLength(2)

    clock = pastExpiry(sent, EXPIRY_GRACE_MS + 1)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(await deps.store.list()).toEqual([])
    expect(neverSent.quote.expiry).toBe(sent.quote.expiry)
  })

  it("keeps asking while a payment may still land or a mint call failed in passing, and never drops a paid one", async () => {
    const sent = await prepare(8)
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, sent.id)
    settlesOnPay()
    const paid = await prepare(16)
    await payTopUp(deps, paid.id)
    ;(mint.mint as jest.Mock).mockRejectedValue(new Error("503"))

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 2 })

    clock = pastExpiry(sent, EXPIRY_GRACE_MS + 1)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect((await deps.store.list()).map((r) => r.id)).toEqual([paid.id])
  })

  it("stops asking about a refusal the mint will repeat, on this pass and every later one", async () => {
    settlesOnPay()
    const record = await prepare(8)
    await payTopUp(deps, record.id)
    const real = (mint.mint as jest.Mock).getMockImplementation()
    ;(mint.mint as jest.Mock).mockImplementation(async (args) => {
      const signatures = await real?.(args)
      return signatures.map(({ dleq: _dleq, ...s }: { dleq: unknown }) => s)
    })

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(await deps.store.get(record.id)).toMatchObject({
      state: "paid",
      mintRefused: "dleq",
    })
    // The quote is ISSUED now: a pass that asked again would restore.
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(mint.mint).toHaveBeenCalledTimes(1)
    expect(mint.restore).not.toHaveBeenCalled()
  })
})

describe("a phone clock that is not the mint's: a quote is judged by its age on the phone's own clock", () => {
  const HOUR = 3_600_000
  /** The phone's clock `offset` ms from the mint's (`clock`). */
  const phoneAt = (offset: number) => {
    deps = { ...deps, now: () => clock + offset }
  }

  it("2 h fast: pays a fresh quote as it is, keeps it while the payment is pending, and mints it when it lands", async () => {
    phoneAt(2 * HOUR)
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "pending" })

    await expect(payTopUp(deps, record.id)).resolves.toMatchObject({
      result: { status: "pending" },
    })
    // Not quoted again: the quote is minutes old, whatever the phone says the time is.
    expect(mint.createQuote).toHaveBeenCalledTimes(1)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 1 })
    expect(await deps.store.get(record.id)).toMatchObject({ state: "quoted" })

    mint.settle(record.quote.id)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect((await deps.store.get(record.id))?.state).toBe("minted")
  })

  it("2 h fast: a mint call that fails in passing is asked again, never read as the quote's expiry", async () => {
    phoneAt(2 * HOUR)
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    ;(mint.mint as jest.Mock).mockRejectedValueOnce(new Error("503"))

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 1 })
    expect((await deps.store.get(record.id))?.mintRefused).toBeUndefined()
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect((await deps.store.get(record.id))?.state).toBe("minted")
  })

  it("2 h fast: drops a sent quote the mint holds unpaid, and lets Dismiss drop it, only once it is really past its life and the grace", async () => {
    phoneAt(2 * HOUR)
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)

    clock = pastExpiry(record, EXPIRY_GRACE_MS)
    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 1 })
    expect(await deps.store.list()).toHaveLength(1)

    clock = pastExpiry(record, EXPIRY_GRACE_MS + 1)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(await deps.store.list()).toEqual([])
  })

  it("30 min slow: quotes again rather than pay an invoice with less than the window left", async () => {
    phoneAt(-30 * 60_000)
    const record = await prepare()
    // The mint's clock is inside the invoice's last two minutes; the phone's
    // reads thirty-two minutes left.
    clock = pastExpiry(record, -PAY_WINDOW_MS + 1)

    const { result, record: after } = await payTopUp(deps, record.id)

    expect(result).toEqual({ status: "paid" })
    expect(mint.createQuote).toHaveBeenCalledTimes(2)
    expect(after.quote.request).not.toBe(record.quote.request)
    expect(pay).toHaveBeenCalledTimes(1)
    expect(pay).toHaveBeenCalledWith(
      expect.objectContaining({ paymentRequest: after.quote.request }),
    )
  })

  it("30 min slow: never retries a sent quote with less than the window left", async () => {
    phoneAt(-30 * 60_000)
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)
    clock = pastExpiry(record, -PAY_WINDOW_MS + 1)

    await expect(payTopUp(deps, record.id)).resolves.toMatchObject({
      result: { status: "expired" },
    })
    expect(pay).toHaveBeenCalledTimes(1)
  })

  it("30 min slow: keeps a sent quote the mint holds unpaid until the phone's own clock is past its expiry too, never earlier", async () => {
    phoneAt(-30 * 60_000)
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)

    clock = pastExpiry(record, EXPIRY_GRACE_MS + 1)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 1 })
    expect(await deps.store.list()).toHaveLength(1)

    clock = pastExpiry(record, EXPIRY_GRACE_MS + 30 * 60_000 + 1)
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(await deps.store.list()).toEqual([])
  })

  it("30 min slow: a paid quote the mint refuses as expired is asked about once, and Finish says why", async () => {
    phoneAt(-30 * 60_000)
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "pending" })
    await payTopUp(deps, record.id)
    // The payment settles while the app is away, and the app comes back a
    // second after the quote's expiry, which the phone's clock reads as half
    // an hour off.
    mint.settle(record.quote.id)
    clock = pastExpiry(record, 1_000)

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(await deps.store.get(record.id)).toMatchObject({
      state: "paid",
      mintRefused: "expired",
    })
    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect(mint.mint).toHaveBeenCalledTimes(1)
    await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({ reason: "expired" })
    expect(mint.mint).toHaveBeenCalledTimes(2)
  })

  it("slow when the quote arrived and set right since: a call that got no answer is not read as the quote's expiry", async () => {
    phoneAt(-30 * 60_000)
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    // Set right a minute before the expiry. The quote's age reads 29 min past
    // its life; the phone's clock, now the mint's, does not.
    phoneAt(0)
    clock = pastExpiry(record, -60_000)
    ;(mint.mint as jest.Mock).mockRejectedValueOnce(new Error("Network request failed"))

    await expect(mintTopUp(deps, record.id)).rejects.toThrow("Network request failed")
    expect((await deps.store.get(record.id))?.mintRefused).toBeUndefined()
    await expect(mintTopUp(deps, record.id)).resolves.toMatchObject({ status: "minted" })
  })

  it("a clock set back since the quote arrived hides the quote's age: a sent quote is not retried on it", async () => {
    clock = HOUR
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)
    phoneAt(-10 * 60_000)

    await expect(payTopUp(deps, record.id)).resolves.toMatchObject({
      result: { status: "expired" },
    })
    expect(pay).toHaveBeenCalledTimes(1)
  })
})

describe("at a mint that serves v2 keyset ids (ENG-787)", () => {
  /** The keyset id a slot holds: the 8 bytes after its status byte. */
  const slotKeyset = (slot: number) => toHex(card.slots[slot].slice(1, 9))
  const filled = () => card.slots.flatMap((slot, i) => (slot[0] === 0 ? [] : [i]))

  beforeEach(() => {
    mint = createFakeMint({ now: () => clock, versionByte: 1 })
    deps = { ...deps, mint }
  })

  it("mints under the mint's full 33-byte id and writes its first 8 bytes to each slot", async () => {
    expect(mint.keysetId).toMatch(/^01[0-9a-f]{64}$/)
    const record = await minted(1000)

    expect(record.keysetId).toBe(mint.keysetId)
    // The mint is sent and signs the full id, and the DLEQ is checked under it.
    const [{ outputs }] = (mint.mint as jest.Mock).mock.calls[0]
    expect(outputs.every((o: { id: string }) => o.id === mint.keysetId)).toBe(true)
    expect(mint.keyset).toHaveBeenCalledWith(mint.keysetId)
    record.proofs?.forEach((proof) => expect(proof.keysetId).toBe(mint.keysetId))

    const after = await loadOnCard(record.id)

    expect(after.state).toBe("loaded")
    // The record keeps the full id; the card, its 8-byte prefix.
    expect(after.keysetId).toBe(mint.keysetId)
    expect(filled()).toHaveLength(SHAPE_1000.length)
    filled().forEach((slot) => expect(slotKeyset(slot)).toBe(mint.keysetId.slice(0, 16)))
  })

  it("refuses a signature under another keyset than the one paid for, and keeps no proof", async () => {
    settlesOnPay()
    const record = await prepare(16)
    await payTopUp(deps, record.id)
    const mintCall = mint.mint as jest.Mock
    const real = mintCall.getMockImplementation()!
    // The mint answers under the 8-byte form of its own id: not the keyset
    // the outputs were made for.
    mintCall.mockImplementationOnce(async (args) =>
      ((await real(args)) as SerializedBlindedSignature[]).map((signature) => ({
        ...signature,
        id: signature.id.slice(0, 16),
      })),
    )

    // cashu-ts toProof refuses the id mismatch first, so the engine reports
    // it as a failed signature check, before its own mint-mismatch guard.
    const refused = mintTopUp(deps, record.id)
    await expect(refused).rejects.toBeInstanceOf(TopUpError)
    await expect(refused).rejects.toMatchObject({ reason: "dleq" })
    const saved = await deps.store.get(record.id)
    expect(saved?.proofs).toBeUndefined()
    expect(saved?.state).toBe("paid")
  })

  it("loads a v2 top-up beside a card's v1 pieces: each slot holds its own keyset's card id", async () => {
    const v1 = createFakeMint({ now: () => clock })
    const atV1 = { ...deps, mint: v1 }
    settlesOnPay()
    pay.mockImplementation(async ({ paymentRequest }) => {
      for (const m of [v1, mint]) {
        const [id] =
          [...m.quotes.entries()].find(([, q]) => q.request === paymentRequest) ?? []
        if (id) m.settle(id)
      }
      return { kind: "paid" } as PayOutcome
    })
    const first = await prepareTopUp(atV1, {
      cardPubkey: CARD,
      unit: "sat",
      amount: 3,
      walletId: WALLET,
      card: EMPTY_CARD,
    })
    await payTopUp(atV1, first.id)
    await mintTopUp(atV1, first.id)
    await loadTopUp(atV1, {
      id: first.id,
      transceive: card.transceive,
      card: { maxSlots: 32 },
      mintStates: await proofStatesForLoad(atV1, first.id),
    })
    const v1Slots = filled()

    const second = await prepare(3, { card: { empty: 32 - v1Slots.length } })
    await payTopUp(deps, second.id)
    await mintTopUp(deps, second.id)
    const after = await loadOnCard(second.id)

    expect(after.state).toBe("loaded")
    const v2Slots = filled().filter((slot) => !v1Slots.includes(slot))
    expect(v2Slots.length).toBeGreaterThan(0)
    v1Slots.forEach((slot) => expect(slotKeyset(slot)).toBe(v1.keysetId))
    v2Slots.forEach((slot) => expect(slotKeyset(slot)).toBe(mint.keysetId.slice(0, 16)))
    // A reclaim knows each piece by its card id either way.
    const read = await getProof(card.transceive, v2Slots[0])
    expect(
      JSON.parse(reclaimProofKey("https://mint.test", CARD, read as CardProofSlot))[3],
    ).toBe(mint.keysetId.slice(0, 16))
  })
})

describe("loadTopUp", () => {
  it("writes every proof onto the card, saving that loading started before the first write", async () => {
    const record = await minted(1000)
    // What the store said at the first LOAD_PROOF.
    const seenAtFirstLoad: (boolean | undefined)[] = []
    const answer = card.transceive.getMockImplementation()
    card.transceive.mockImplementation(async (apdu) => {
      if (apdu[1] === 0x30 && seenAtFirstLoad.length === 0) {
        seenAtFirstLoad.push((await deps.store.get(record.id))?.loadStarted)
      }
      return answer!(apdu)
    })

    const after = await loadOnCard(record.id)

    expect(seenAtFirstLoad).toEqual([true])
    expect(after.state).toBe("loaded")
    expect(card.unspentNonces()).toEqual(record.proofs?.map((p) => p.nonce))
    // A first load reads no inventory: GET_SLOT_STATUS, then nineteen LOAD_PROOFs.
    expect(card.ins()).toEqual([0x14, ...new Array(19).fill(0x30)])
    // And asks the mint nothing: none of its proofs can be spent yet.
    expect(mint.proofStates).not.toHaveBeenCalled()
  })

  it("a resumed load skips what the card already holds, spent or not, and loads the rest once", async () => {
    const record = await minted(1000)
    // The first tap: the third LOAD_PROOF lands on the card and its answer is lost.
    const answer = card.transceive.getMockImplementation()!
    let loads = 0
    card.transceive.mockImplementation(async (apdu) => {
      const response = await answer(apdu)
      if (apdu[1] === 0x30 && (loads += 1) === 3) throw new Error("Tag was lost")
      return response
    })
    await expect(loadOnCard(record.id)).rejects.toThrow("Tag was lost")
    expect(card.unspentNonces()).toHaveLength(3)
    // One of those three is spent at a till before the holder taps again.
    card.slots[1][0] = 2
    card.transceive.mockImplementation(answer)
    card.transceive.mockClear()

    const after = await loadOnCard(record.id)

    expect(after.state).toBe("loaded")
    // The sixteen of the nineteen that had not landed.
    expect(card.ins().filter((ins) => ins === 0x30)).toHaveLength(16)
    const onCard = card.slots
      .filter((slot) => slot[0] !== 0)
      .map((slot) => toHex(slot.slice(13, 45)))
    expect(onCard).toHaveLength(19)
    expect(new Set(onCard)).toEqual(new Set(record.proofs?.map((p) => p.nonce)))
  })

  it("never writes back a proof the mint has seen spent, once its slot was cleared since (the phantom)", async () => {
    // 7 sats: 4 + 2 + 1. The tap is cut after the 4 lands.
    const record = await minted(7)
    await cutLoadAfter(record.id, 1)
    const four = nonceAt(0)
    expect(record.proofs?.[0]).toMatchObject({ amount: 4, nonce: four })
    // The 4 is spent at a till and settles at the mint; some other tool then
    // runs CLEAR_SPENT, and its slot is gone.
    card.slots[0][0] = 2
    mint.proofStatesByY.set(yOf(four), "SPENT")
    card.slots[0] = new Array(card.slots[0].length).fill(0)

    const after = await loadOnCard(record.id)

    expect(after.state).toBe("loaded")
    expect(mint.proofStates).toHaveBeenCalledWith(record.proofs?.map((p) => yOf(p.nonce)))
    expect(card.unspentNonces()).toEqual(record.proofs?.slice(1).map((p) => p.nonce))
  })

  it("holds a proof the mint has as PENDING for a later load, and loads the rest", async () => {
    const record = await minted(7)
    await cutLoadAfter(record.id, 1)
    const four = nonceAt(0)
    card.slots[0] = new Array(card.slots[0].length).fill(0)
    mint.proofStatesByY.set(yOf(four), "PENDING")

    const held = await loadOnCard(record.id)

    expect(held.state).toBe("minted")
    expect(card.unspentNonces()).toEqual(record.proofs?.slice(1).map((p) => p.nonce))
    // The spend settles: the next load finds everything accounted for.
    mint.proofStatesByY.set(yOf(four), "SPENT")
    card.transceive.mockClear()
    await expect(loadOnCard(record.id)).resolves.toMatchObject({ state: "loaded" })
    expect(card.ins()).not.toContain(0x30)
  })

  it("a resumed load without the mint's word on each proof touches nothing", async () => {
    const record = await minted(7)
    await cutLoadAfter(record.id, 1)

    await expect(
      loadTopUp(deps, {
        id: record.id,
        transceive: card.transceive,
        card: { maxSlots: 32 },
      }),
    ).rejects.toMatchObject({ reason: "state" })
    expect(card.transceive).not.toHaveBeenCalled()
  })

  it("never clears a spent slot itself: with too few empty ones it refuses before writing, and an unsettled burn stays readable", async () => {
    const record = await minted(1000)
    // 28 spent slots and 4 empty: nineteen proofs do not fit. Slot 0 is a burn
    // whose signature never left the card, UNSPENT at the mint: only its
    // slot can recover it.
    card.slots.forEach((slot, i) => {
      if (i < 28) {
        slot[0] = 2
        slot[13] = i + 1
      }
    })
    const before = card.slots.map((slot) => [...slot])

    await expect(loadOnCard(record.id)).rejects.toMatchObject({ reason: "slots" })

    expect(card.ins()).not.toContain(0x31)
    expect(card.ins()).not.toContain(0x30)
    expect(card.slots).toEqual(before)
    // Nothing was written, so the next load is still a first one.
    expect(await deps.store.get(record.id)).toMatchObject({
      state: "minted",
      loadStarted: false,
    })
  })

  it("refuses before writing anything when the card cannot take the proofs", async () => {
    const record = await minted(1000)
    card.slots.forEach((slot, i) => {
      if (i < 30) slot[0] = 1
    })

    await expect(loadOnCard(record.id)).rejects.toMatchObject({ reason: "slots" })
    expect(card.ins()).not.toContain(0x30)
    expect(card.ins()).not.toContain(0x31)
  })

  it("will not load a top-up that is not minted", async () => {
    const record = await prepare()
    await expect(loadOnCard(record.id)).rejects.toBeInstanceOf(TopUpError)
    expect(card.transceive).not.toHaveBeenCalled()
  })

  it("retains an unfinished top-up when malformed spent data has no verified cleanup scope", async () => {
    // 7 sats: 4 + 2 + 1. The tap is cut after the 4 lands; it is then spent,
    // and a CLEAR_SPENT cut short zeroes its keyset and amount but not its
    // nonce. The nonce alone would say the 4 is on the card.
    const record = await minted(7)
    await cutLoadAfter(record.id, 1)
    const four = nonceAt(0)
    card.slots[0][0] = 2
    card.slots[0].fill(0, 1, 13)

    // UNSPENT at the mint (the burn's signature never left the card, and
    // its slot no longer holds it): the proof is written again. A 2.0 card
    // refuses it while the remnant still holds its nonce (6A94), so the 4 is
    // held and the record stays unfinished; the rest load.
    const held = await loadOnCard(record.id)

    expect(held.state).toBe("minted")
    expect(card.ins().filter((ins) => ins === 0x30)).toHaveLength(3)
    expect(card.unspentNonces()).toEqual(record.proofs?.slice(1).map((p) => p.nonce))

    // Malformed data cannot prove that this slot was safe to clear. Keep
    // the slot and the unfinished top-up until supervised recovery.
    card.transceive.mockClear()
    const reclaim = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      verdicts: new Map(),
    })
    expect(reclaim.cleared).toBe(0)
    const after = await loadOnCard(record.id, reclaim.inventory)
    expect(after.state).toBe("minted")
    expect(card.unspentNonces()).not.toContain(four)
    expect(card.unspentNonces()).toHaveLength(2)
    expect(card.slots[0][0]).toBe(2)
  })

  it("the same remnant, SPENT at the mint, is not written again", async () => {
    const record = await minted(7)
    await cutLoadAfter(record.id, 1)
    const four = nonceAt(0)
    card.slots[0][0] = 2
    card.slots[0].fill(0, 1, 13)
    mint.proofStatesByY.set(yOf(four), "SPENT")

    const after = await loadOnCard(record.id)

    expect(after.state).toBe("loaded")
    expect(card.unspentNonces()).toEqual(record.proofs?.slice(1).map((p) => p.nonce))
  })
})

/** The spent slots on the fake card, as a tap reads them. */
const spentSlotsOnCard = async (): Promise<CardProofSlot[]> => {
  const statuses = await getSlotStatuses(card.transceive, 32)
  const spent: CardProofSlot[] = []
  for (const [slot, status] of statuses.entries()) {
    if (status === "spent") spent.push(await getProof(card.transceive, slot))
  }
  return spent
}

/** Spend the card's slots at a till; the mint settles them when `settled`. */
const spendAtTill = (slots: number[], settled = true) => {
  slots.forEach((slot) => {
    card.slots[slot][0] = 2
    if (settled) mint.proofStatesByY.set(yOf(nonceAt(slot)), "SPENT")
  })
}

/** secp256k1's generator, compressed: a C that is a point. */
const ON_CURVE_C = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"

/** Fill slots `from` up to `to` with proof-shaped spent slots, settled at the mint when `settled`. */
const fillSpent = (from: number, to: number, settled = true) => {
  const keyset = (mint.keysetId.match(/../g) ?? []).map((h) => parseInt(h, 16))
  const cBytes = (ON_CURVE_C.match(/../g) ?? []).map((h) => parseInt(h, 16))
  for (let slot = from; slot < to; slot += 1) {
    const nonce = new Array(32).fill(0)
    nonce[0] = 0x10 + slot
    card.slots[slot] = [2, ...keyset, 0, 0, 0, 1, ...nonce, ...cBytes, 0, 0, 0, 0]
    if (settled) mint.proofStatesByY.set(yOf(toHex(nonce)), "SPENT")
  }
}

/** The reclaim as the load tap runs it: the verdicts asked before the tap, then the card. */
const reclaimOnCard = async () => {
  const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
  card.transceive.mockClear()
  return reclaimSpentSlots(card.transceive, {
    maxSlots: 32,
    ...RECLAIM_CONTEXT,
    verdicts,
  })
}

describe("reclaimSpentSlots", () => {
  let log: jest.SpyInstance
  let warn: jest.SpyInstance

  beforeEach(() => {
    log = jest.spyOn(console, "log").mockImplementation(() => {})
    warn = jest.spyOn(console, "warn").mockImplementation(() => {})
  })

  afterEach(() => {
    log.mockRestore()
    warn.mockRestore()
  })

  /** A card holding 4 + 2 + 1 in slots 0-2, all spent at a till. */
  const spentCard = async (settled = true) => {
    const record = await minted(7)
    await loadOnCard(record.id)
    spendAtTill([0, 1, 2], settled)
    return record
  }

  it("frees every spent slot once the mint has settled each: GET_SLOT_STATUS, a GET_PROOF per spent slot, then CLEAR_SPENT, and the card's count", async () => {
    const record = await spentCard()
    const before = record.proofs?.map((p) => yOf(p.nonce))

    const result = await reclaimOnCard()

    expect(result).toEqual({ reclaimable: 3, settling: 0, cleared: 3, spent: 3 })
    // The read went stale with the clear: nothing is handed on to the load.
    expect(result.inventory).toBeUndefined()
    expect(card.ins()).toEqual([0x14, 0x13, 0x13, 0x13, 0x10, 0x16, 0x31])
    expect(card.slots.every((slot) => slot[0] === 0)).toBe(true)
    // The mint was asked about exactly those three, by Y.
    expect(mint.proofStates).toHaveBeenCalledWith(before)
    expect(log).toHaveBeenCalledWith("CLEAR_SPENT freed 3 settled slots")
    expect(warn).not.toHaveBeenCalled()
  })

  it("one spent slot the mint has as UNSPENT (a burn whose signature never left the card) holds every clear back", async () => {
    await spentCard()
    mint.proofStatesByY.delete(yOf(nonceAt(2)))
    const before = card.slots.map((slot) => [...slot])

    const result = await reclaimOnCard()

    expect(result).toMatchObject({ reclaimable: 0, settling: 1, cleared: 0, spent: 3 })
    expect(card.ins()).toEqual([0x14, 0x13, 0x13, 0x13])
    expect(card.slots).toEqual(before)
    // Nothing was cleared, so what was read still describes the card, and
    // is handed on for the load to take instead of reading it again.
    expect(result.inventory?.statuses).toEqual([
      "spent",
      "spent",
      "spent",
      ...new Array(29).fill("empty"),
    ])
    expect(result.inventory?.spent.map((slot) => slot.slot)).toEqual([0, 1, 2])
    expect(result.inventory?.spent.map((slot) => slot.nonce)).toEqual(
      [0, 1, 2].map(nonceAt),
    )
  })

  it("one the mint has as PENDING (being redeemed right now) holds every clear back too", async () => {
    await spentCard()
    mint.proofStatesByY.set(yOf(nonceAt(1)), "PENDING")

    const result = await reclaimOnCard()

    expect(result).toMatchObject({ settling: 1, cleared: 0 })
    expect(card.ins()).not.toContain(0x31)
  })

  it("no verdicts (the mint could not be asked before the tap) frees nothing, and every spent proof is settling", async () => {
    await spentCard()
    await expect(
      reclaimSpentSlots(card.transceive, {
        maxSlots: 32,
        ...RECLAIM_CONTEXT,
        verdicts: undefined,
      }),
    ).resolves.toMatchObject({ reclaimable: 0, settling: 3, cleared: 0, spent: 3 })
    expect(card.ins()).not.toContain(0x31)
  })

  it("a verdict map that does not name a slot's nonce frees nothing: a spent slot read since the mint was asked is owed until asked about", async () => {
    await spentCard()
    await expect(
      reclaimSpentSlots(card.transceive, {
        maxSlots: 32,
        ...RECLAIM_CONTEXT,
        verdicts: new Map(),
      }),
    ).resolves.toMatchObject({ settling: 3, cleared: 0 })
    expect(card.ins()).not.toContain(0x31)
  })

  it("retains a malformed spent slot when no verified cleanup scope exists", async () => {
    // A tap cut mid-CLEAR_SPENT: the slot still reads 02 with its data zeroed.
    card.slots[3] = [2, ...new Array(81).fill(0)]

    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    expect(mint.proofStates).not.toHaveBeenCalled()
    card.transceive.mockClear()

    await expect(
      reclaimSpentSlots(card.transceive, { maxSlots: 32, ...RECLAIM_CONTEXT, verdicts }),
    ).resolves.toMatchObject({ reclaimable: 0, settling: 1, cleared: 0, spent: 1 })
    expect(card.ins()).toEqual([0x14, 0x13])
    expect(card.slots[3][0]).toBe(2)
  })

  it("a malformed spent slot blocks clearing alongside settled proofs", async () => {
    await spentCard()
    card.slots[5] = [2, ...new Array(81).fill(0)]

    const result = await reclaimOnCard()

    expect(result).toMatchObject({ reclaimable: 0, settling: 1, cleared: 0, spent: 4 })
    expect(card.ins()).not.toContain(0x31)
    expect((mint.proofStates as jest.Mock).mock.calls[0][0]).toHaveLength(3)
  })

  it("a card with no spent slots gets no GET_PROOF and no CLEAR_SPENT", async () => {
    const record = await minted(7)
    await loadOnCard(record.id)

    const result = await reclaimOnCard()

    expect(result).toMatchObject({ reclaimable: 0, settling: 0, cleared: 0, spent: 0 })
    expect(result.inventory).toEqual({
      statuses: [...new Array(3).fill("unspent"), ...new Array(29).fill("empty")],
      spent: [],
    })
    expect(card.ins()).toEqual([0x14])
    expect(mint.proofStates).not.toHaveBeenCalled()
  })

  it("a card that frees fewer slots than were spent is reported, with the card's own count", async () => {
    await spentCard()
    const answer = card.transceive.getMockImplementation()
    card.transceive.mockImplementation(async (apdu) =>
      apdu[1] === 0x31 ? [1, 0x90, 0x00] : answer?.(apdu) ?? [0x6d, 0x00],
    )

    const result = await reclaimOnCard()

    expect(result).toMatchObject({ cleared: 1, spent: 3 })
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("freed 1 slots where 3 were spent"),
    )
  })

  it("keeps malformed spent data when no verified cleanup scope was retained", async () => {
    card.slots[3] = [2, ...new Array(81).fill(0)]
    const result = await reclaimOnCard()
    expect(result.cleared).toBe(0)
    expect(card.slots[3][0]).toBe(2)
    expect(card.ins()).not.toContain(0x31)
  })

  it("binds a cached SPENT verdict to the full slot contents", async () => {
    await spentCard()
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    // Another valid point, with the original nonce: nonce-only lookup accepts it.
    card.slots[0].splice(45, 33, ...card.slots[1].slice(45, 78))
    card.transceive.mockClear()
    const result = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      verdicts,
    })
    expect(result.cleared).toBe(0)
    expect(card.ins()).not.toContain(0x31)
  })

  it("keeps cached settlement evidence scoped to its authenticated card key", async () => {
    await spentCard()
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    card.transceive.mockClear()
    const result = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      cardPubkey: OTHER_CARD,
      verdicts,
    })
    expect(result.cleared).toBe(0)
    expect(card.ins()).not.toContain(0x31)
  })

  it("rechecks the live card key before clearing a fully verified snapshot", async () => {
    await spentCard()
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    const answer = card.transceive.getMockImplementation()
    if (!answer) throw new Error("missing fake transceiver")
    const different = createFakeCard(1, { cardKey: "33".repeat(32) }).pubkey
    card.transceive.mockClear()
    card.transceive.mockImplementation(async (apdu) =>
      apdu[1] === 0x10
        ? [...(different.match(/../g) ?? []).map((h) => parseInt(h, 16)), 0x90, 0]
        : answer(apdu),
    )
    await expect(
      reclaimSpentSlots(card.transceive, {
        maxSlots: 32,
        ...RECLAIM_CONTEXT,
        verdicts,
      }),
    ).rejects.toMatchObject({ reason: "state" })
    expect(card.ins()).not.toContain(0x31)
    expect(card.slots.filter((slot) => slot[0] === 2)).toHaveLength(3)
  })

  it("rechecks the live mint before clearing a fully verified snapshot", async () => {
    await spentCard()
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    const answer = card.transceive.getMockImplementation()
    if (!answer) throw new Error("missing fake transceiver")
    card.transceive.mockClear()
    card.transceive.mockImplementation(async (apdu) => {
      const reply = await answer(apdu)
      if (apdu[1] !== 0x16) return reply
      // GET_CARD: 105 bytes of flags/keys, then URL length, URL, design and SW.
      const url = Array.from(new TextEncoder().encode("https://other.test"))
      return [...reply.slice(0, 105), url.length, ...url, ...reply.slice(-5)]
    })
    await expect(
      reclaimSpentSlots(card.transceive, {
        maxSlots: 32,
        ...RECLAIM_CONTEXT,
        verdicts,
      }),
    ).rejects.toMatchObject({ reason: "mint-mismatch" })
    expect(card.ins()).not.toContain(0x31)
    expect(card.slots.filter((slot) => slot[0] === 2)).toHaveLength(3)
  })

  it("does not query a dated proof using the date-zero secret", async () => {
    await spentCard()
    card.slots[0][81] = 1
    const spent = (await spentSlotsOnCard()).filter((slot) => slot.slot === 0)
    ;(mint.proofStates as jest.Mock).mockClear()
    const verdicts = await reclaimVerdicts(deps, CARD, spent)
    expect(mint.proofStates).not.toHaveBeenCalled()
    expect(reclaimPlan(spent, verdicts, RECLAIM_CONTEXT).reclaimable).toBe(0)
  })

  it("the load tap: the reclaim frees a full card's settled slots, then the load fills the slots just freed", async () => {
    // Nineteen proofs to load onto a card with no empty slot: 32 spent, all settled.
    const record = await minted(1000)
    fillSpent(0, 32)
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    expect(reclaimPlan(await spentSlotsOnCard(), verdicts, RECLAIM_CONTEXT)).toEqual({
      reclaimable: 32,
      settling: 0,
    })
    card.transceive.mockClear()

    const reclaim = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      verdicts,
    })
    const after = await loadOnCard(record.id)

    expect(reclaim).toMatchObject({ cleared: 32, settling: 0 })
    expect(after.state).toBe("loaded")
    expect(card.unspentNonces()).toEqual(record.proofs?.map((p) => p.nonce))
    expect(card.ins()).toEqual([
      0x14,
      ...new Array(32).fill(0x13),
      0x10,
      0x16,
      0x31,
      0x14,
      ...new Array(19).fill(0x30),
    ])
  })

  it("the load tap on a full card with one unsettled spend: nothing is freed, and the load refuses with the slots it lacks", async () => {
    const record = await minted(1000)
    fillSpent(0, 31)
    fillSpent(31, 32, false)
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    card.transceive.mockClear()

    const reclaim = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      verdicts,
    })
    await expect(loadOnCard(record.id, reclaim.inventory)).rejects.toMatchObject({
      reason: "slots",
    })

    expect(reclaim).toMatchObject({ reclaimable: 0, settling: 1, cleared: 0, spent: 32 })
    // The refusal cost the tap nothing beyond the reclaim's own read: the
    // load took that read as given, and sent no GET_SLOT_STATUS or GET_PROOF.
    expect(card.ins()).toEqual([0x14, ...new Array(32).fill(0x13)])
    expect(await deps.store.get(record.id)).toMatchObject({
      state: "minted",
      loadStarted: false,
    })
  })

  it("a first load after a reclaim that cleared nothing sends no GET_SLOT_STATUS of its own", async () => {
    // Three spent slots, one of them still settling: nothing is cleared.
    const spent = await minted(7)
    await loadOnCard(spent.id)
    spendAtTill([0, 1], true)
    spendAtTill([2], false)
    const record = await minted(1000)
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    card.transceive.mockClear()

    const reclaim = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      verdicts,
    })
    const after = await loadOnCard(record.id, reclaim.inventory)

    expect(reclaim).toMatchObject({ cleared: 0, settling: 1, spent: 3 })
    expect(after.state).toBe("loaded")
    expect(card.unspentNonces()).toEqual(record.proofs?.map((p) => p.nonce))
    // One GET_SLOT_STATUS for the whole tap, then straight to the loads.
    expect(card.ins()).toEqual([0x14, 0x13, 0x13, 0x13, ...new Array(19).fill(0x30)])
  })

  it("a resumed load after a reclaim that cleared nothing reads only the unspent slots: the spent ones it takes from the reclaim's read", async () => {
    // Nineteen proofs; the first tap lands three, then one of those is spent at a
    // till and the mint has not settled it: the reclaim frees nothing.
    const record = await minted(1000)
    await cutLoadAfter(record.id, 3)
    spendAtTill([0], false)
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    card.transceive.mockClear()

    const reclaim = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      verdicts,
    })
    const after = await loadOnCard(record.id, reclaim.inventory)

    expect(reclaim).toMatchObject({ cleared: 0, settling: 1, spent: 1 })
    expect(after.state).toBe("loaded")
    // The reclaim: GET_SLOT_STATUS and the one spent slot. The load: the two
    // unspent slots alone (no second GET_SLOT_STATUS, no second read of slot
    // 0), then the sixteen proofs still to land.
    expect(card.ins()).toEqual([0x14, 0x13, 0x13, 0x13, ...new Array(16).fill(0x30)])
    // The spent slot's proof came from the reclaim's read: it is the record's
    // own, which the mint still has as UNSPENT, and was not written again.
    const onCard = card.slots
      .filter((slot) => slot[0] !== 0)
      .map((slot) => toHex(slot.slice(13, 45)))
    expect(onCard).toHaveLength(19)
    expect(new Set(onCard)).toEqual(new Set(record.proofs?.map((p) => p.nonce)))
  })

  it("after a CLEAR_SPENT the load reads the card afresh: GET_SLOT_STATUS, then on a resumed load the unspent slots alone, the spent ones being gone", async () => {
    const record = await minted(1000)
    await cutLoadAfter(record.id, 3)
    // Three settled spends in other slots: the reclaim frees them.
    fillSpent(3, 6)
    const verdicts = await reclaimVerdicts(deps, CARD, await spentSlotsOnCard())
    card.transceive.mockClear()

    const reclaim = await reclaimSpentSlots(card.transceive, {
      maxSlots: 32,
      ...RECLAIM_CONTEXT,
      verdicts,
    })
    const after = await loadOnCard(record.id, reclaim.inventory)

    expect(reclaim).toMatchObject({ cleared: 3, settling: 0, spent: 3 })
    expect(reclaim.inventory).toBeUndefined()
    expect(after.state).toBe("loaded")
    expect(card.ins()).toEqual([
      0x14,
      0x13,
      0x13,
      0x13,
      0x10,
      0x16,
      0x31,
      0x14,
      0x13,
      0x13,
      0x13,
      ...new Array(16).fill(0x30),
    ])
    expect(card.unspentNonces()).toEqual(record.proofs?.map((p) => p.nonce))
  })
})

describe("reclaimVerdicts", () => {
  it("binds each mint verdict to its complete card, mint and slot snapshot", async () => {
    const record = await minted(7)
    await loadOnCard(record.id)
    spendAtTill([0, 1], true)
    spendAtTill([2], false)
    const spent = await spentSlotsOnCard()

    const verdicts = await reclaimVerdicts(deps, CARD, spent)

    expect(mint.proofStates).toHaveBeenCalledWith(spent.map((slot) => yOf(slot.nonce)))
    expect(verdicts).toEqual(
      new Map([
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, spent[0]), "SPENT"],
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, spent[1]), "SPENT"],
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, spent[2]), "UNSPENT"],
      ]),
    )
  })

  it("asks the mint nothing for no spent slots, or for remnants alone", async () => {
    await expect(reclaimVerdicts(deps, CARD, [])).resolves.toEqual(new Map())
    const remnant: CardProofSlot = {
      slot: 0,
      status: "spent",
      keysetId: "0000000000000000",
      amount: 0,
      nonce: "00".repeat(32),
      C: "00".repeat(33),
      date: 0,
    }
    await expect(reclaimVerdicts(deps, CARD, [remnant])).resolves.toEqual(new Map())
    expect(mint.proofStates).not.toHaveBeenCalled()
  })

  it("a mint that cannot be asked throws: the caller decides what that costs", async () => {
    ;(mint.proofStates as jest.Mock).mockRejectedValueOnce(
      new Error("Network request failed"),
    )
    const record = await minted(7)
    await loadOnCard(record.id)
    spendAtTill([0])
    await expect(reclaimVerdicts(deps, CARD, await spentSlotsOnCard())).rejects.toThrow(
      "Network request failed",
    )
  })
})

describe("reclaimPlan", () => {
  const proof = (nonce: string): CardProofSlot => ({
    slot: 0,
    status: "spent",
    keysetId: "0059534ce0bfa19a",
    amount: 4,
    nonce,
    C: ON_CURVE_C,
    date: 0,
  })
  const remnant: CardProofSlot = { ...proof("11".repeat(32)), amount: 0 }
  const a = proof("aa".repeat(32))
  const b = proof("bb".repeat(32))

  const table: [
    string,
    CardProofSlot[],
    Map<string, "UNSPENT" | "PENDING" | "SPENT"> | undefined,
    { reclaimable: number; settling: number },
  ][] = [
    ["no spent slots", [], new Map(), { reclaimable: 0, settling: 0 }],
    [
      "every proof SPENT",
      [a, b],
      new Map([
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, a), "SPENT"],
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, b), "SPENT"],
      ]),
      { reclaimable: 2, settling: 0 },
    ],
    [
      "one UNSPENT: none",
      [a, b],
      new Map([
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, a), "SPENT"],
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, b), "UNSPENT"],
      ]),
      { reclaimable: 0, settling: 1 },
    ],
    [
      "one PENDING: none",
      [a, b],
      new Map([
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, a), "PENDING"],
        [reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, b), "SPENT"],
      ]),
      { reclaimable: 0, settling: 1 },
    ],
    [
      "a nonce the verdicts do not name: owed",
      [a, b],
      new Map([[reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, a), "SPENT"]]),
      { reclaimable: 0, settling: 1 },
    ],
    ["no verdicts: every proof owed", [a, b], undefined, { reclaimable: 0, settling: 2 }],
    [
      "malformed data needs verified recovery",
      [remnant],
      undefined,
      { reclaimable: 0, settling: 1 },
    ],
    [
      "a remnant beside a SPENT proof: none",
      [remnant, a],
      new Map([[reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, a), "SPENT"]]),
      { reclaimable: 0, settling: 1 },
    ],
    [
      "a remnant beside an UNSPENT proof: none",
      [remnant, a],
      new Map([[reclaimProofKey(RECLAIM_CONTEXT.mintUrl, CARD, a), "UNSPENT"]]),
      { reclaimable: 0, settling: 2 },
    ],
  ]
  table.forEach(([name, slots, verdicts, expected]) => {
    it(name, () => {
      expect(reclaimPlan(slots, verdicts, RECLAIM_CONTEXT)).toEqual(expected)
    })
  })
})

describe("cancelTopUp", () => {
  it("drops a top-up that was never sent for payment", async () => {
    const record = await prepare()
    await cancelTopUp(deps, record.id)
    expect(await deps.store.list()).toEqual([])
  })

  it("keeps a dispatched payment that may still land", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)

    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })
    expect(await deps.store.get(record.id)).toBeTruthy()
  })

  it("keeps a record read as refused, whose invoice then settles, and mints it", async () => {
    const record = await prepare()
    // The answer read as a refusal was wrong: the payment lands after all.
    pay.mockResolvedValueOnce({ kind: "failed", message: "An unexpected error occurred" })
    await payTopUp(deps, record.id)

    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })
    mint.settle(record.quote.id)
    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })
    await advanceTopUps(deps)

    const after = await deps.store.get(record.id)
    expect(after?.state).toBe("minted")
    expect(after?.proofs).toHaveLength(SHAPE_1000.length)
  })

  it("drops a dispatched payment only once its invoice expired unpaid at the mint, past the grace", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)

    clock = pastExpiry(record, EXPIRY_GRACE_MS)
    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })

    clock = pastExpiry(record, EXPIRY_GRACE_MS + 1)
    await cancelTopUp(deps, record.id)
    expect(await deps.store.list()).toEqual([])
  })

  it("never drops an expired quote the mint holds as paid, and saves it as paid", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "unknown" })
    await payTopUp(deps, record.id)
    mint.settle(record.quote.id)
    clock = pastExpiry(record, EXPIRY_GRACE_MS + 1)

    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })
    expect(await deps.store.get(record.id)).toMatchObject({ state: "paid" })
  })

  it("never drops a paid top-up", async () => {
    const record = await minted()
    await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({ reason: "state" })
  })
})

describe("a top-up belongs to the mint that issued it", () => {
  // A development build can point the card at another mint (the card bridge,
  // ENG-634), so the store can hold top-ups of two mints. Each is asked about
  // only at its own: the other mint does not know its quote.
  let other: FakeMint
  let otherDeps: TopUpDeps

  beforeEach(() => {
    other = { ...createFakeMint({ now: () => clock }), url: "https://other-mint.test" }
    otherDeps = { ...deps, mint: other }
  })

  const otherMintCalls = () =>
    [other.quoteState, other.mint, other.restore, other.proofStates].reduce(
      (sum, fn) => sum + (fn as jest.Mock).mock.calls.length,
      0,
    )

  it("advanceTopUps leaves another mint's top-up alone, and its own mint advances it", async () => {
    const record = await prepare()
    pay.mockResolvedValueOnce({ kind: "pending" })
    await payTopUp(deps, record.id)
    mint.settle(record.quote.id)
    const saved = await deps.store.get(record.id)

    await expect(advanceTopUps(otherDeps)).resolves.toEqual({ waiting: 0 })
    expect(otherMintCalls()).toBe(0)
    expect(await deps.store.get(record.id)).toEqual(saved)

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect((await deps.store.get(record.id))?.state).toBe("minted")
  })

  it("mintTopUp refuses another mint's top-up without saving a refusal, and its own mint mints it", async () => {
    settlesOnPay()
    const record = await prepare()
    await payTopUp(deps, record.id)
    const saved = await deps.store.get(record.id)
    expect(saved?.state).toBe("paid")

    await expect(mintTopUp(otherDeps, record.id)).rejects.toMatchObject({
      reason: "state",
      message: "the top-up belongs to another mint",
    })
    expect(otherMintCalls()).toBe(0)
    // No `mintRefused`: a later pass at its own mint still mints it.
    expect(await deps.store.get(record.id)).toEqual(saved)

    await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
    expect((await deps.store.get(record.id))?.state).toBe("minted")
  })

  it("cancelTopUp refuses another mint's top-up and keeps it; its own mint drops it", async () => {
    const record = await prepare()

    await expect(cancelTopUp(otherDeps, record.id)).rejects.toMatchObject({
      reason: "state",
      message: "the top-up belongs to another mint",
    })
    expect(await deps.store.get(record.id)).toBeTruthy()

    await cancelTopUp(deps, record.id)
    expect(await deps.store.list()).toEqual([])
  })

  it("payTopUp never pays another mint's quote", async () => {
    const record = await prepare()

    await expect(payTopUp(otherDeps, record.id)).rejects.toMatchObject({
      reason: "state",
    })
    expect(pay).not.toHaveBeenCalled()
    expect(otherMintCalls()).toBe(0)
    expect((await deps.store.get(record.id))?.state).toBe("quoted")
  })

  it("reads a mint URL spelled another way (case, trailing slash) as the same mint", async () => {
    // Every production record holds the literal CASHU_MINT_URL. A cosmetic
    // edit to it must not orphan the paid-but-unminted top-ups already saved.
    const forge = {
      ...createFakeMint({ now: () => clock }),
      url: "https://forge.flashapp.me",
    }
    const forgeDeps = { ...deps, mint: forge }
    const record = await prepareTopUp(forgeDeps, {
      cardPubkey: CARD,
      unit: "sat",
      amount: 1000,
      walletId: WALLET,
      card: EMPTY_CARD,
    })
    expect(record.mintUrl).toBe("https://forge.flashapp.me")
    pay.mockResolvedValueOnce({ kind: "pending" })
    await payTopUp(forgeDeps, record.id)
    forge.settle(record.quote.id)

    const respelled = {
      ...forgeDeps,
      mint: { ...forge, url: "https://Forge.flashapp.me/" },
    }
    await expect(advanceTopUps(respelled)).resolves.toEqual({ waiting: 0 })
    expect((await deps.store.get(record.id))?.state).toBe("minted")
  })

  it("proofStatesForLoad never asks another mint about a top-up's proofs", async () => {
    const record = await minted()
    await deps.store.update(record.id, (r) => ({ ...r, loadStarted: true }))

    await expect(proofStatesForLoad(otherDeps, record.id)).rejects.toMatchObject({
      reason: "state",
    })
    expect(otherMintCalls()).toBe(0)
    await expect(proofStatesForLoad(deps, record.id)).resolves.toBeInstanceOf(Map)
  })
})

describe("unfinishedTopUps", () => {
  it("lists a card's top-ups that still need a payment, a mint or a tap, oldest first", async () => {
    const first = await prepare(8)
    await prepareTopUp(deps, {
      cardPubkey: OTHER_CARD,
      unit: "sat",
      amount: 8,
      walletId: WALLET,
      card: EMPTY_CARD,
    })
    const done = await minted(16)
    await loadOnCard(done.id)

    const unfinished = await unfinishedTopUps(deps, CARD.toUpperCase())
    expect(unfinished.map((r) => r.id)).toEqual([first.id])
  })
})

describe("card protocol 2.0 (ENG-675)", () => {
  it("refuses a top-up for a card with no owner before anything is quoted or paid", async () => {
    settlesOnPay()
    await expect(prepare(1000, { card: { hasOwner: false } })).rejects.toMatchObject({
      reason: "owner-unset",
    })
    expect(mint.createQuote).not.toHaveBeenCalled()
    expect(mint.activeKeyset).not.toHaveBeenCalled()
    expect(pay).not.toHaveBeenCalled()
    await expect(deps.store.list()).resolves.toEqual([])
  })

  it("saves every new top-up as a 2.0 record of format-4 pieces", async () => {
    const record = await prepare(8)
    expect(record).toMatchObject({ version: 2, cardFormat: 4 })
    expect(
      record.outputs.every((o) => o.secret.endsWith('"tags":[["sigflag","SIG_ALL"]]}]')),
    ).toBe(true)
  })

  it("loads each piece with the mint's DLEQ proof: LOAD_PROOF P1 = 1, 177 bytes, one piece to a command", async () => {
    const record = await minted(7)
    await loadOnCard(record.id)
    const loads = card.transceive.mock.calls
      .map(([apdu]) => apdu)
      .filter((a) => a[1] === 0x30)
    expect(loads).toHaveLength(3)
    loads.forEach((apdu) => {
      expect(apdu.slice(2, 5)).toEqual([0x01, 0x00, 177])
      expect(apdu[apdu.length - 1]).toBe(0x02)
    })
    // The card kept each proof beside its piece: e, s and the blinding factor r.
    expect([...card.dleqs.keys()]).toEqual([0, 1, 2])
    record.proofs?.forEach((proof, slot) => {
      expect(toHex(card.dleqs.get(slot) ?? [])).toBe(
        proof.dleq.e + proof.dleq.s + proof.dleq.r,
      )
    })
  })

  it("a piece the card answers is already on it (6A94) counts as loaded, and nothing is sent again", async () => {
    const record = await minted(7)
    const [first] = record.proofs ?? []
    // The first piece is on the card already, unspent: a load whose answer was lost.
    card.slots[5] = [
      1,
      ...Array.from(Buffer.from(first.keysetId, "hex")),
      0,
      0,
      0,
      first.amount,
      ...Array.from(Buffer.from(first.nonce, "hex")),
      ...Array.from(Buffer.from(first.C, "hex")),
      0,
      0,
      0,
      0,
    ]
    const after = await loadOnCard(record.id)
    expect(after.state).toBe("loaded")
    expect(card.ins().filter((ins) => ins === 0x30)).toHaveLength(3)
    expect(card.unspentNonces()).toHaveLength(3)
  })

  describe("a top-up saved before 2.0 (cardFormat 0): kept for a human, never paid, minted, loaded or dropped", () => {
    const zeroX = async (state: TopUpRecord["state"]) => {
      const record = await prepare(8)
      return deps.store.update(record.id, (r) => ({ ...r, cardFormat: 0, state }))
    }

    it("payTopUp and cancelTopUp refuse it, and the mint is never asked", async () => {
      const record = await zeroX("quoted")
      ;(mint.quoteState as jest.Mock).mockClear()
      await expect(payTopUp(deps, record.id)).rejects.toMatchObject({
        reason: "needs-update",
      })
      await expect(cancelTopUp(deps, record.id)).rejects.toMatchObject({
        reason: "needs-update",
      })
      expect(mint.quoteState).not.toHaveBeenCalled()
      expect(pay).not.toHaveBeenCalled()
      await expect(deps.store.get(record.id)).resolves.toMatchObject({ state: "quoted" })
    })

    it("mintTopUp and the card-free pass leave a paid one alone", async () => {
      const record = await zeroX("paid")
      ;(mint.quoteState as jest.Mock).mockClear()
      await expect(mintTopUp(deps, record.id)).rejects.toMatchObject({
        reason: "needs-update",
      })
      await expect(advanceTopUps(deps)).resolves.toEqual({ waiting: 0 })
      expect(mint.quoteState).not.toHaveBeenCalled()
      expect(mint.mint).not.toHaveBeenCalled()
      // Not saved as refused by the mint either: the mint never saw it.
      const kept = await deps.store.get(record.id)
      expect(kept?.state).toBe("paid")
      expect(kept?.mintRefused).toBeUndefined()
    })

    it("loadTopUp refuses a minted one before anything reaches the card", async () => {
      const done = await minted(8)
      const record = await deps.store.update(done.id, (r) => ({ ...r, cardFormat: 0 }))
      card.transceive.mockClear()
      await expect(loadOnCard(record.id)).rejects.toMatchObject({
        reason: "needs-update",
      })
      expect(card.transceive).not.toHaveBeenCalled()
    })

    it("is still listed as unfinished for its card", async () => {
      const record = await zeroX("paid")
      await expect(unfinishedTopUps(deps, CARD)).resolves.toEqual([
        expect.objectContaining({ id: record.id, cardFormat: 0 }),
      ])
    })
  })
})
