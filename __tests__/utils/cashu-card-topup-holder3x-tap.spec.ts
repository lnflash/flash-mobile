/**
 * W5: a 3.x card's check tap and load tap, in order: the sealed PIN, the load
 * key equal to the record's (nothing written before), the keyset taught, the
 * reclaim, LOAD_PROOF P2 = 03, then the card read back.
 */
import { CardError } from "@app/utils/cashu-card"
import {
  TopUpError,
  checkHolder3xTap,
  loadHolder3xTap,
  prepareTopUp,
  proofStatesForLoad,
  verifyHolder3xPin,
} from "@app/utils/cashu-card-topup"

import {
  Gen3Env,
  gen3Env,
  holder3xSlotCard,
  insOf,
  mintedGen3,
} from "../helpers/holder3x-slots"

jest.mock("@app/utils/cashu-card", () => {
  const actual = jest.requireActual("@app/utils/cashu-card")
  return {
    ...actual,
    // The sealed envelope is the seal spec's; here VERIFY_PIN is one APDU.
    verifyCardPin: jest.fn(
      async (
        t: (a: number[]) => Promise<number[]>,
        _pin: string,
        form: { sealed: boolean },
      ) => {
        if (!form.sealed) throw new Error("a 3.x PIN goes sealed")
        actual.parseResponse(await t([0xb0, 0x40, 0x01, 0x00, 0x01, 0x00]), "VERIFY_PIN")
      },
    ),
  }
})

const WRITES = [0x30, 0x31, 0x38]
let env: Gen3Env
beforeEach(async () => {
  env = await gen3Env()
})

const loadArgs = async (
  card: ReturnType<typeof holder3xSlotCard>,
  record: Awaited<ReturnType<typeof mintedGen3>>,
  over: { hasOwner?: boolean; pubkey?: string } = {},
) => ({
  record,
  tap: { pubkey: over.pubkey ?? card.pubkey, version: [3, 2] },
  pin: "1234",
  hasOwner: over.hasOwner ?? true,
  maxSlots: 128,
  keys: await env.mint.keyset(record.keysetId),
  mintStates: await proofStatesForLoad(env.deps, record.id),
})

describe("the check tap", () => {
  it("reads the load key and the room under the PIN, and writes nothing", async () => {
    const card = holder3xSlotCard({ dailyLimit: 50, loadsLeft: 120 })
    const check = await checkHolder3xTap(card.transceive, {
      pin: "1234",
      pubkey: card.pubkey,
      hasOwner: true,
      keysetId: env.mint.keysetId,
    })
    expect(check).toEqual({
      loadKey: card.loadKey,
      dailyLimit: 50,
      loadsLeft: 120,
      empty: 128,
      keysKnown: false,
    })
    expect(insOf(card.sent).slice(0, 2)).toEqual([0x40, 0x1d])
    expect(insOf(card.sent).filter((ins) => WRITES.includes(ins))).toEqual([])
    const record = await prepareTopUp(env.deps, {
      cardPubkey: card.pubkey,
      unit: "sat",
      amount: 300,
      walletId: "w",
      card: { empty: check.empty, hasOwner: true, major: 3 },
      holder3x: check,
    })
    expect(Math.max(...record.outputs.map((o) => o.amount))).toBeLessThanOrEqual(50)
  })

  it("refuses a card that is not a sat card", async () => {
    const card = holder3xSlotCard({
      respond: (apdu) => {
        if (apdu[1] !== 0x16 || apdu[2] !== 0) return undefined
        return undefined
      },
    })
    // The fixture's record is sat; a usd one is refused (GET_CARD byte 2).
    const usd = holder3xSlotCard({
      respond: async (apdu) => {
        if (apdu[1] === 0x16 && apdu[2] === 0) {
          const answer = await card.transceive(apdu)
          answer[2] = 1
          return answer
        }
        return undefined
      },
    })
    const err = await checkHolder3xTap(usd.transceive, {
      pin: "1234",
      pubkey: usd.pubkey,
      hasOwner: true,
      keysetId: env.mint.keysetId,
    }).catch((e) => e)
    expect(err).toMatchObject({ reason: "unit" })
  })
})

describe("a card this phone set up with its PIN alone (reset since?)", () => {
  const check = (card: ReturnType<typeof holder3xSlotCard>, over: object) =>
    checkHolder3xTap(card.transceive, {
      pin: "1234",
      pubkey: card.pubkey,
      hasOwner: false,
      keysetId: env.mint.keysetId,
      ...over,
    })

  it("the same load key as at set-up: the check goes on to a quote", async () => {
    const card = holder3xSlotCard()
    const read = await check(card, { setUpLoadKey: card.loadKey })
    expect(read.loadKey).toBe(card.loadKey)
  })

  it("another load key: refused, nothing written, no quote", async () => {
    const card = holder3xSlotCard({ tweak: "2e".repeat(32) })
    const err = await check(card, {
      setUpLoadKey: holder3xSlotCard().loadKey,
    }).catch((e) => e)
    expect(err).toBeInstanceOf(TopUpError)
    expect(err.reason).toBe("set-up-elsewhere")
    expect(insOf(card.sent).filter((ins) => WRITES.includes(ins))).toEqual([])
    expect(insOf(card.sent)).toEqual([0x40, 0x1d])
  })

  it("an owner now: refused before the PIN is sent", async () => {
    const card = holder3xSlotCard()
    const err = await check(card, {
      hasOwner: true,
      setUpLoadKey: card.loadKey,
    }).catch((e) => e)
    expect(err).toBeInstanceOf(TopUpError)
    expect(err.reason).toBe("set-up-elsewhere")
    expect(card.sent).toEqual([])
  })
})

describe("REFRESH after the load, on a card with no owner", () => {
  const HEADER = Array.from({ length: 80 }, (_, i) => i)
  /** GET_LOG holds three askings, then answers; REFRESH answers `refresh`. */
  const holdingCard = (refresh: number[] = [0, 0, 0, 7, 0x90, 0x00]) => {
    let askings = 0
    return holder3xSlotCard({
      respond: (apdu) => {
        if (apdu[1] === 0x18) {
          askings += 1
          return askings < 4 ? [0x6a, 0x98] : [0, 0x90, 0x00]
        }
        if (apdu[1] === 0x53) return refresh
        return undefined
      },
    })
  }
  const minted = (card: ReturnType<typeof holder3xSlotCard>) =>
    mintedGen3(env, {
      cardPubkey: card.pubkey,
      amount: 21,
      holder3x: { loadKey: card.loadKey, dailyLimit: 0, loadsLeft: 300 },
    })

  it("is sent after the load, in a held tap: GET_LOG held, then REFRESH P1 01 with the header", async () => {
    const card = holdingCard()
    const record = await minted(card)
    const result = await loadHolder3xTap(env.deps, card.transceive, {
      ...(await loadArgs(card, record, { hasOwner: false })),
      header: HEADER,
    })
    expect(result.record.state).toBe("loaded")
    expect(result.refresh).toBe("refreshed")
    const ins = insOf(card.sent)
    const firstLog = ins.indexOf(0x18)
    expect(firstLog).toBeGreaterThan(ins.lastIndexOf(0x30))
    expect(ins.slice(firstLog)).toEqual([0x18, 0x18, 0x18, 0x18, 0x53])
    const refresh = card.sent[card.sent.length - 1]
    expect(refresh.slice(0, 5)).toEqual([0xb0, 0x53, 0x01, 0x00, 80])
    expect(refresh.slice(5, 85)).toEqual(HEADER)
  })

  it("is never sent for an owned card", async () => {
    const card = holdingCard()
    const record = await minted(card)
    const result = await loadHolder3xTap(env.deps, card.transceive, {
      ...(await loadArgs(card, record, { hasOwner: true })),
      header: HEADER,
    })
    expect(result.refresh).toBe("owned")
    expect(insOf(card.sent).filter((ins) => ins === 0x18 || ins === 0x53)).toEqual([])
  })

  it("a refused REFRESH leaves the load good; the next top-up tries again", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined)
    const card = holdingCard([0x69, 0x82])
    const record = await minted(card)
    const result = await loadHolder3xTap(env.deps, card.transceive, {
      ...(await loadArgs(card, record, { hasOwner: false })),
      header: HEADER,
    })
    expect(result.record.state).toBe("loaded")
    expect(result.refresh).toBe("failed")
    expect(card.loads).toHaveLength(record.outputs.length)
    expect(await env.deps.store.get(record.id)).toMatchObject({ state: "loaded" })
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it("a phone that holds no header yet sends none, and the load stands", async () => {
    const card = holdingCard()
    const record = await minted(card)
    const result = await loadHolder3xTap(
      env.deps,
      card.transceive,
      await loadArgs(card, record, { hasOwner: false }),
    )
    expect(result.refresh).toBe("no-header")
    expect(insOf(card.sent)).not.toContain(0x53)
  })

  it("a refresh skipped for want of a header is said in the log", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined)
    const card = holdingCard()
    const record = await minted(card)
    const result = await loadHolder3xTap(
      env.deps,
      card.transceive,
      await loadArgs(card, record, { hasOwner: false }),
    )
    expect(result.refresh).toBe("no-header")
    expect(insOf(card.sent)).not.toContain(0x53)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("REFRESH was skipped"))
    warn.mockRestore()
  })

  it("an owned card logs no skipped refresh", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined)
    const card = holdingCard()
    const record = await minted(card)
    const result = await loadHolder3xTap(
      env.deps,
      card.transceive,
      await loadArgs(card, record, { hasOwner: true }),
    )
    expect(result.refresh).toBe("owned")
    expect(
      warn.mock.calls.some(([line]) => String(line).includes("REFRESH was skipped")),
    ).toBe(false)
    warn.mockRestore()
  })
})

describe("the load tap", () => {
  it("runs PIN, key, teach, reclaim, load, read-back in that order", async () => {
    const card = holder3xSlotCard()
    const record = await mintedGen3(env, {
      cardPubkey: card.pubkey,
      amount: 21,
      holder3x: {
        loadKey: card.loadKey,
        dailyLimit: 0,
        loadsLeft: 300,
      },
    })
    const { record: loaded } = await loadHolder3xTap(
      env.deps,
      card.transceive,
      await loadArgs(card, record),
    )
    expect(loaded.state).toBe("loaded")
    const ins = insOf(card.sent)
    expect(ins.slice(0, 2)).toEqual([0x40, 0x1d])
    const firstWrite = ins.findIndex((i) => WRITES.includes(i))
    expect(ins[firstWrite]).toBe(0x38)
    expect(ins.lastIndexOf(0x38)).toBeLessThan(ins.indexOf(0x14))
    expect(ins.indexOf(0x14)).toBeLessThan(ins.indexOf(0x30))
    expect(ins[ins.length - 1]).toBe(0x11)
    expect(card.loads).toHaveLength(record.outputs.length)
    for (const apdu of card.loads) {
      expect(apdu.slice(2, 4)).toEqual([0x01, 0x03])
      expect(apdu[5]).toBe(0x00)
      expect(Buffer.from(apdu.slice(6, 14)).toString("hex")).toBe(
        record.keysetId.slice(0, 16),
      )
    }
  })

  it("a changed load key: no LOAD_PROOF, nothing written, the record kept", async () => {
    const card = holder3xSlotCard({ tweak: "2e".repeat(32) })
    const record = await mintedGen3(env, {
      cardPubkey: card.pubkey,
      amount: 21,
      holder3x: {
        loadKey: holder3xSlotCard().loadKey,
        dailyLimit: 0,
        loadsLeft: 300,
      },
    })
    const err = await loadHolder3xTap(
      env.deps,
      card.transceive,
      await loadArgs(card, record),
    ).catch((e) => e)
    expect(err).toBeInstanceOf(TopUpError)
    expect(err.reason).toBe("load-key-changed")
    expect(insOf(card.sent).filter((ins) => WRITES.includes(ins))).toEqual([])
    expect(await env.deps.store.get(record.id)).toMatchObject({ state: "minted" })
  })

  it("a wrong PIN: no LOAD_PROOF, no key read", async () => {
    const card = holder3xSlotCard({
      respond: (apdu) => (apdu[1] === 0x40 ? [0x63, 0xc2] : undefined),
    })
    const record = await mintedGen3(env, {
      cardPubkey: card.pubkey,
      amount: 5,
      holder3x: {
        loadKey: card.loadKey,
        dailyLimit: 0,
        loadsLeft: 300,
      },
    })
    const err = await loadHolder3xTap(
      env.deps,
      card.transceive,
      await loadArgs(card, record),
    ).catch((e) => e)
    expect(err).toBeInstanceOf(CardError)
    expect(err.sw).toBe(0x63c2)
    expect(insOf(card.sent)).toEqual([0x40])
    expect(await env.deps.store.get(record.id)).toMatchObject({ state: "minted" })
  })
})

describe("VERIFY_PIN's keep holding (6A98)", () => {
  const waiting = (times: number) => {
    let left = times
    return holder3xSlotCard({
      respond: (apdu) =>
        apdu[1] === 0x40 && (left -= 1) >= 0 ? [0x6a, 0x98] : undefined,
    })
  }

  it("on a card with no owner, sends the same VERIFY_PIN again, nothing between", async () => {
    const card = waiting(2)
    await verifyHolder3xPin(card.transceive, "1234", {
      cardPubkey: card.pubkey,
      hasOwner: false,
    })
    expect(card.sent).toHaveLength(3)
    expect(new Set(card.sent.map((a) => a.join()))).toEqual(
      new Set([card.sent[0].join()]),
    )
  })

  it("is the card's refusal on a card with an owner, or past the wait", async () => {
    const owned = waiting(1)
    const err = await verifyHolder3xPin(owned.transceive, "1234", {
      cardPubkey: owned.pubkey,
      hasOwner: true,
    }).catch((e) => e)
    expect(err).toMatchObject({ sw: 0x6a98 })
    const slow = waiting(5)
    const late = await verifyHolder3xPin(slow.transceive, "1234", {
      cardPubkey: slow.pubkey,
      hasOwner: false,
      waitMs: 0,
    }).catch((e) => e)
    expect(late).toMatchObject({ sw: 0x6a98 })
  })
})

describe("a mangled C", () => {
  it("is refused at the top of the load tap: no command is sent, none that writes", async () => {
    const { isCurvePoint } = jest.requireActual("@app/utils/cashu-card")
    let x = 1
    while (isCurvePoint("02" + x.toString(16).padStart(64, "0"))) x += 1
    const card = holder3xSlotCard()
    const minted = await mintedGen3(env, {
      cardPubkey: card.pubkey,
      amount: 21,
      holder3x: {
        loadKey: card.loadKey,
        dailyLimit: 0,
        loadsLeft: 300,
      },
    })
    const record = await env.deps.store.update(minted.id, (r) => ({
      ...r,
      proofs: r.proofs!.map((proof, i) =>
        i === 1 ? { ...proof, C: "02" + x.toString(16).padStart(64, "0") } : proof,
      ),
    }))
    const err = await loadHolder3xTap(
      env.deps,
      card.transceive,
      await loadArgs(card, record),
    ).catch((e) => e)
    expect(err).toMatchObject({ reason: "curve" })
    expect(insOf(card.sent).filter((ins) => WRITES.includes(ins))).toEqual([])
    expect(card.sent).toEqual([])
    expect(await env.deps.store.get(record.id)).toMatchObject({ state: "minted" })
  })
})
