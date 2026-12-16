/**
 * W4: a 3.x card's top-up (generation 3). Every secret is built with the
 * card's load key (`pieceKey`), never P; no piece above the day's limit, no
 * more pieces than loads left, 8 places kept free; a mangled C stops the
 * load before anything is sent.
 */
import fs from "fs"
import path from "path"

import { hashToCurve } from "@cashu/cashu-ts"

import { isCurvePoint, toHex } from "@app/utils/cashu-card"
import { buildCardP2PKSecret } from "@app/utils/cashu-card-outputs"
import {
  HOLDER3X_CHANGE_ROOM,
  TopUpError,
  capPieces,
  flagChangedLoadKey,
  isKeyChanged,
  loadPieces,
  markKeyChanged,
  mintTopUp,
  payTopUp,
  pieceKey,
  prepareTopUp,
  proofStatesForLoad,
  reclaimVerdicts,
} from "@app/utils/cashu-card-topup/engine"

import { verifyMintQuoteSignature } from "@app/utils/cashu-card-topup/nut20"

import { holder3xCard } from "../helpers/holder3x-card"
import { Gen3Env, gen3Env, mintedGen3 } from "../helpers/holder3x-slots"

const card = holder3xCard()
const P = card.pubkey
const LOAD_KEY = card.loadKey
const ROOM = { loadKey: LOAD_KEY, dailyLimit: 0, loadsLeft: 300 }
const yOf = (nonce: string, key: string) =>
  toHex(
    hashToCurve(new TextEncoder().encode(buildCardP2PKSecret(nonce, key))).toBytes(true),
  )

let env: Gen3Env
beforeEach(async () => {
  env = await gen3Env()
})

const prepare = (amount: number, over: Partial<typeof ROOM> = {}, empty = 128) =>
  prepareTopUp(env.deps, {
    cardPubkey: P,
    unit: "sat",
    amount,
    walletId: "w",
    card: { empty, hasOwner: false, major: 3 },
    holder3x: { ...ROOM, ...over },
  })

const reasonOf = async (run: Promise<unknown>) => {
  const err = await run.catch((e) => e)
  expect(err).toBeInstanceOf(TopUpError)
  return (err as TopUpError).reason
}

describe("pieceKey", () => {
  it("is P for a 2.x record and the load key for a generation-3 one", () => {
    expect(pieceKey({ cardPubkey: P })).toBe(P)
    expect(pieceKey({ cardPubkey: P, generation: 3, loadKey: LOAD_KEY })).toBe(LOAD_KEY)
  })

  it("refuses a generation-3 record without a whole load key, or with P as it", () => {
    expect(() => pieceKey({ cardPubkey: P, generation: 3 })).toThrow(TopUpError)
    expect(() => pieceKey({ cardPubkey: P, generation: 3, loadKey: P })).toThrow(
      TopUpError,
    )
    expect(() => pieceKey({ cardPubkey: P, generation: 3, loadKey: "02ab" })).toThrow(
      TopUpError,
    )
    expect(() => pieceKey({ cardPubkey: P, loadKey: LOAD_KEY })).toThrow(TopUpError)
  })
})

describe("a generation-3 record's secrets use the load key at every site", () => {
  it("outputs, the mint's proof check, the slot rebuild, Y and the reclaim", async () => {
    const record = await mintedGen3(env, { cardPubkey: P, amount: 100, holder3x: ROOM })
    expect(record).toMatchObject({ generation: 3, loadKey: LOAD_KEY, state: "minted" })
    // The outputs: locked to the load key, never to P.
    for (const output of record.outputs) {
      expect(output.secret).toContain(LOAD_KEY)
      expect(output.secret).not.toContain(P)
    }
    // Minted (DLEQ required, each proof rebuilt under the load key).
    expect(record.proofs).toHaveLength(record.outputs.length)
    // Y of each proof, for a resumed load.
    await env.deps.store.update(record.id, (r) => ({ ...r, loadStarted: true }))
    const proofStates = jest.spyOn(env.mint, "proofStates")
    await proofStatesForLoad(env.deps, record.id)
    expect(proofStates).toHaveBeenLastCalledWith(
      record.proofs!.map((proof) => yOf(proof.nonce, LOAD_KEY)),
    )
    // The reclaim's checks of the card's spent places.
    const spent = record.proofs!.map((proof, slot) => ({
      ...proof,
      slot,
      status: "spent" as const,
      keysetId: proof.keysetId.slice(0, 16),
      date: 0,
    }))
    await reclaimVerdicts(env.deps, P, spent, record)
    expect(proofStates).toHaveBeenLastCalledWith(
      spent.map((slot) => yOf(slot.nonce, LOAD_KEY)),
    )
  })

  it("the engine builds no secret from the card key directly", () => {
    const source = fs.readFileSync(
      path.join(__dirname, "../../app/utils/cashu-card-topup/engine.ts"),
      "utf8",
    )
    const sites = [
      ...source.matchAll(
        /(makeCanonicalCardOutput|cardSlotFromProof|proofY|buildCardP2PKSecret)\(([^)]*\)?)/g,
      ),
    ]
    expect(sites.length).toBeGreaterThanOrEqual(5)
    for (const [site, , args] of sites) {
      expect({ site, usesP: /cardPubkey/.test(args) }).toEqual({ site, usesP: false })
    }
  })

  it("a 2.x record is still locked to P", async () => {
    const record = await prepareTopUp(env.deps, {
      cardPubkey: P,
      unit: "sat",
      amount: 5,
      walletId: "w",
      card: { empty: 32, hasOwner: true, major: 2 },
    })
    expect(record.generation).toBeUndefined()
    expect(record.loadKey).toBeUndefined()
    record.outputs.forEach((output) => expect(output.secret).toContain(P))
  })
})

describe("prepareTopUp for generation 3", () => {
  it("splits so that no piece is above the day's limit", async () => {
    expect(capPieces(1000, 100)).toEqual([...Array(15).fill(64), 32, 8])
    const record = await prepare(1000, { dailyLimit: 100 })
    const amounts = record.outputs.map((o) => o.amount)
    expect(Math.max(...amounts)).toBeLessThanOrEqual(100)
    expect(amounts.reduce((a, b) => a + b, 0)).toBe(1000)
  })

  it("takes no more pieces than the card loads today", async () => {
    expect(await reasonOf(prepare(1000, { dailyLimit: 100, loadsLeft: 16 }))).toBe(
      "limit",
    )
    const record = await prepare(1000, { loadsLeft: 6 })
    expect(record.outputs.length).toBeLessThanOrEqual(6)
  })

  it("keeps 8 places free for change", async () => {
    // 7 pieces at the fewest: 7 + 8 places.
    expect(await reasonOf(prepare(127, {}, 7 + HOLDER3X_CHANGE_ROOM - 1))).toBe("slots")
    const record = await prepare(127, {}, 7 + HOLDER3X_CHANGE_ROOM)
    expect(record.outputs).toHaveLength(7)
  })

  it("is sat only, and needs no owner", async () => {
    expect(
      await reasonOf(
        prepareTopUp(env.deps, {
          cardPubkey: P,
          unit: "usd",
          amount: 5,
          walletId: "w",
          card: { empty: 128, hasOwner: true, major: 3 },
          holder3x: ROOM,
        }),
      ),
    ).toBe("unit")
    await expect(prepare(5)).resolves.toMatchObject({ generation: 3 })
  })
})

describe("loadPieces with keys per load", () => {
  it("refuses a mangled C with nothing sent", async () => {
    const record = await mintedGen3(env, { cardPubkey: P, amount: 3, holder3x: ROOM })
    let x = 1
    while (isCurvePoint("02" + x.toString(16).padStart(64, "0"))) x += 1
    const mangled = "02" + x.toString(16).padStart(64, "0")
    const transceive = jest.fn(async () => [0x90, 0x00])
    const proofs = record.proofs!.map((proof, i) =>
      i === 0 ? { ...proof, C: mangled } : proof,
    )
    const err = await loadPieces(transceive, proofs, {
      loadStarted: false,
      onStart: async () => undefined,
      maxSlots: 128,
      keysPerLoad: true,
    }).catch((e) => e)
    expect(err).toMatchObject({ reason: "curve" })
    expect(transceive).not.toHaveBeenCalled()
  })
})

describe("the card's protocol decides the lock", () => {
  it("a 3.x card without its check tap is refused, nothing quoted or paid", async () => {
    const quote = jest.spyOn(env.mint, "createQuote")
    const err = await prepareTopUp(env.deps, {
      cardPubkey: P,
      unit: "sat",
      amount: 5,
      walletId: "w",
      card: { empty: 128, hasOwner: true, major: 3 },
    }).catch((e) => e)
    expect(err).toMatchObject({ reason: "state" })
    expect(quote).not.toHaveBeenCalled()
    expect(env.deps.pay).not.toHaveBeenCalled()
    expect(await env.deps.store.list()).toEqual([])
  })

  it("a 2.x card given a 3.x check is refused, nothing quoted", async () => {
    const quote = jest.spyOn(env.mint, "createQuote")
    const err = await prepareTopUp(env.deps, {
      cardPubkey: P,
      unit: "sat",
      amount: 5,
      walletId: "w",
      card: { empty: 128, hasOwner: true, major: 2 },
      holder3x: ROOM,
    }).catch((e) => e)
    expect(err).toMatchObject({ reason: "state" })
    expect(quote).not.toHaveBeenCalled()
    expect(await env.deps.store.list()).toEqual([])
  })
})

describe("a top-up whose card was reset before it was minted (another phone's reset)", () => {
  // The load key a reset elsewhere gave the card: not the one the pieces lock to.
  const NEW_KEY = `02${"ab".repeat(32)}`
  const paid = async (amount = 100) => {
    const record = await prepare(amount)
    await payTopUp(env.deps, record.id)
    const after = await env.deps.store.get(record.id)
    expect(after?.state).toBe("paid")
    return after!
  }
  const bsOf = (outputs: { B_: string }[]) => outputs.map((output) => output.B_)

  it("a key-changed record whose quote is still paid is minted to the phone's own wallet", async () => {
    const record = await paid(100)
    expect(await flagChangedLoadKey(env.deps, P, NEW_KEY)).toBe(1)
    const pubkey = env.mint.quotes.get(record.quote.id)!.pubkey!
    expect(await reasonOf(mintTopUp(env.deps, record.id))).toBe("load-key-changed")

    expect(env.mint.mint).toHaveBeenCalledTimes(1)
    const asked = (env.mint.mint as jest.Mock).mock.calls[0][0]
    // Not the card's outputs: fresh ones, signed with the record's NUT-20 key.
    const sent = bsOf(asked.outputs)
    expect(sent.some((b) => bsOf(record.outputs).includes(b))).toBe(false)
    expect(
      verifyMintQuoteSignature({
        pubkey,
        quoteId: record.quote.id,
        outputs: asked.outputs,
        signature: asked.signature,
      }),
    ).toBe(true)
    const after = (await env.deps.store.get(record.id))!
    expect(after.state).toBe("held")
    expect(isKeyChanged(after)).toBe(true)
    expect(after.proofs).toBeUndefined()
    expect(after.lockKey).toBeUndefined()
    expect(after.heldProofs!.reduce((sum, proof) => sum + proof.amount, 0)).toBe(100)
    // No card lock in them: this phone spends them alone.
    for (const proof of after.heldProofs!) expect(proof.secret).not.toContain(LOAD_KEY)
    // Asked again: nothing more is minted.
    expect(await reasonOf(mintTopUp(env.deps, record.id))).toBe("load-key-changed")
    expect(env.mint.mint).toHaveBeenCalledTimes(1)
  })

  it("a key-changed record whose quote was issued stays flagged; nothing is minted", async () => {
    const record = await mintedGen3(env, { cardPubkey: P, amount: 100, holder3x: ROOM })
    // Already minted to the card's old key: a tap does not flag it, its load tap does.
    expect(await flagChangedLoadKey(env.deps, P, NEW_KEY)).toBe(0)
    await markKeyChanged(env.deps, record.id)
    ;(env.mint.mint as jest.Mock).mockClear()
    ;(env.mint.restore as jest.Mock).mockClear()
    const { record: after } = await mintTopUp(env.deps, record.id)
    expect(env.mint.mint).not.toHaveBeenCalled()
    expect(env.mint.restore).not.toHaveBeenCalled()
    expect(isKeyChanged(after)).toBe(true)
    expect(after.state).toBe("minted")
    expect(after.heldProofs).toBeUndefined()
    expect(after.proofs).toEqual(record.proofs)
  })

  it("a cut after the mint and before the store asks for the same outputs again, never new ones", async () => {
    const record = await paid(100)
    await flagChangedLoadKey(env.deps, P, NEW_KEY)
    const store = env.deps.store
    const realUpdate = store.update.bind(store)
    let cut = false
    jest.spyOn(store, "update").mockImplementation(async (id, change) => {
      const current = await store.get(id)
      if (!cut && current && change(current).state === "held") {
        cut = true
        throw new Error("the phone was cut off")
      }
      return realUpdate(id, change)
    })
    await expect(mintTopUp(env.deps, record.id)).rejects.toThrow("the phone was cut off")
    const between = (await store.get(record.id))!
    expect(between.state).toBe("paid")
    expect(await env.mint.quoteState(record.quote.id)).toBe("ISSUED")
    const firstAsked = bsOf((env.mint.mint as jest.Mock).mock.calls[0][0].outputs)
    expect(bsOf(between.phoneOutputs!)).toEqual(firstAsked)

    expect(await reasonOf(mintTopUp(env.deps, record.id))).toBe("load-key-changed")
    // Restored through NUT-09 under the same outputs; never a second mint.
    expect(env.mint.mint).toHaveBeenCalledTimes(1)
    expect(bsOf((env.mint.restore as jest.Mock).mock.calls.at(-1)[0])).toEqual(firstAsked)
    const after = (await store.get(record.id))!
    expect(after.state).toBe("held")
    expect(bsOf(after.phoneOutputs!)).toEqual(firstAsked)
    expect(after.heldProofs!.reduce((sum, proof) => sum + proof.amount, 0)).toBe(100)
  })

  it("a record whose key did not change still loads to the card as before", async () => {
    const record = await paid(100)
    expect(await flagChangedLoadKey(env.deps, P, LOAD_KEY)).toBe(0)
    const { record: after, status } = await mintTopUp(env.deps, record.id)
    expect(status).toBe("minted")
    expect(bsOf((env.mint.mint as jest.Mock).mock.calls[0][0].outputs)).toEqual(
      bsOf(record.outputs),
    )
    expect(after.state).toBe("minted")
    expect(after.phoneOutputs).toBeUndefined()
    expect(isKeyChanged(after)).toBe(false)
    expect(after.proofs).toHaveLength(record.outputs.length)
    for (const output of after.outputs) expect(output.secret).toContain(LOAD_KEY)
  })
})
