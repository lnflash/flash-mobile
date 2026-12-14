/**
 * W6: a paid, minted 3.x top-up that did not finish loading stays saved and
 * is finished at the next tap of the SAME card (same P, same load key read
 * under the PIN). Another card is refused before any PIN; a card whose load
 * key changed is refused and the record kept; the record is `loaded` only
 * once every piece is on the card and the read-back holds.
 */
import { WrongCardError } from "@app/utils/cashu-card"
import {
  loadHolder3xTap,
  proofStatesForLoad,
  unfinishedTopUps,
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
    verifyCardPin: jest.fn(async (t: (a: number[]) => Promise<number[]>) => {
      actual.parseResponse(await t([0xb0, 0x40, 0x01, 0x00, 0x01, 0x00]), "VERIFY_PIN")
    }),
  }
})

let env: Gen3Env
beforeEach(async () => {
  env = await gen3Env()
})

const tapOf = async (
  card: ReturnType<typeof holder3xSlotCard>,
  id: string,
  {
    transceive = card.transceive,
    pubkey = card.pubkey,
  }: { transceive?: typeof card.transceive; pubkey?: string } = {},
) => {
  const record = (await env.deps.store.get(id))!
  return loadHolder3xTap(env.deps, transceive, {
    record,
    tap: { pubkey, version: [3, 2] },
    pin: "1234",
    hasOwner: true,
    maxSlots: 128,
    keys: await env.mint.keyset(record.keysetId),
    mintStates: await proofStatesForLoad(env.deps, id),
  })
}

const minted = (card: ReturnType<typeof holder3xSlotCard>, amount = 21) =>
  mintedGen3(env, {
    cardPubkey: card.pubkey,
    amount,
    holder3x: { loadKey: card.loadKey, dailyLimit: 0, loadsLeft: 300 },
  })

it("a tear after the first LOAD_PROOF, then a resume on the same card, finishes", async () => {
  const card = holder3xSlotCard()
  const record = await minted(card)
  expect(record.outputs.length).toBeGreaterThan(2)
  let loads = 0
  // The second LOAD_PROOF lands and its answer is lost.
  const tearing = async (apdu: number[]) => {
    const answer = await card.transceive(apdu)
    if (apdu[1] === 0x30 && (loads += 1) === 2) throw new Error("Tag was lost")
    return answer
  }
  await expect(tapOf(card, record.id, { transceive: tearing })).rejects.toThrow(
    "Tag was lost",
  )
  const torn = (await env.deps.store.get(record.id))!
  expect(torn).toMatchObject({ state: "minted", loadStarted: true })
  expect(await unfinishedTopUps(env.deps, card.pubkey)).toHaveLength(1)

  // The same card, the next tap: the same P and load key, and its places as left.
  const again = holder3xSlotCard({ slots: card.slots })
  const { record: done } = await tapOf(again, record.id)
  expect(done.state).toBe("loaded")
  const nonces = card.slots.filter(Boolean).map((s) => s!.slice(13, 45).join())
  expect(nonces).toHaveLength(record.outputs.length)
  expect(new Set(nonces).size).toBe(nonces.length)
  expect(again.loads).toHaveLength(record.outputs.length - 2)
  expect(await unfinishedTopUps(env.deps, card.pubkey)).toHaveLength(0)
})

it("another card is refused before any PIN", async () => {
  const card = holder3xSlotCard()
  const record = await minted(card)
  const other = holder3xSlotCard()
  const err = await tapOf(other, record.id, {
    transceive: other.transceive,
    pubkey: "03" + "cd".repeat(32),
  }).catch((e) => e)
  expect(err).toBeInstanceOf(WrongCardError)
  expect(other.sent).toEqual([])
  expect(await env.deps.store.get(record.id)).toMatchObject({ state: "minted" })
})

it("the same P with a new load key (reset) is refused, and the record kept", async () => {
  const card = holder3xSlotCard()
  const record = await minted(card)
  const reset = holder3xSlotCard({ tweak: "2e".repeat(32) })
  expect(reset.pubkey).toBe(card.pubkey)
  const err = await tapOf(reset, record.id).catch((e) => e)
  expect(err).toMatchObject({ reason: "load-key-changed" })
  expect(insOf(reset.sent)).toEqual([0x40, 0x1d])
  const kept = await env.deps.store.get(record.id)
  expect(kept).toMatchObject({ state: "minted", loadKey: card.loadKey, generation: 3 })
})

it("a read-back that does not hold keeps the record unfinished; the next tap finishes", async () => {
  const card = holder3xSlotCard()
  const record = await minted(card, 5)
  let balanceReads = 0
  const lying = holder3xSlotCard({
    slots: card.slots,
    respond: (apdu) =>
      apdu[1] === 0x11 && (balanceReads += 1) === 1
        ? [1, 0, card.slots.filter(Boolean).length, 0, 0, 0, 1, 0x90, 0]
        : undefined,
  })
  const err = await tapOf(lying, record.id).catch((e) => e)
  expect(err).toMatchObject({ reason: "readback" })
  expect(await env.deps.store.get(record.id)).toMatchObject({
    state: "minted",
    loadStarted: true,
  })
  const again = holder3xSlotCard({ slots: card.slots })
  await expect(tapOf(again, record.id)).resolves.toMatchObject({
    record: { state: "loaded" },
  })
  expect(again.loads).toHaveLength(0)
})
