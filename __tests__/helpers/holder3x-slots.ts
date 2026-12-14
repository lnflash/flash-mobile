/* eslint-disable no-bitwise -- card bytes */
/**
 * A 3.x card for top-up taps (`holder3xCard`) that also keeps its places:
 * GET_SLOT_STATUS, GET_PROOF, GET_BALANCE and LOAD_PROOF (P2 = 03, the unit
 * byte first) act on `slots`, and GET_INFO P1=4 counts them. A nonce already
 * in a place answers 6A94. VERIFY_PIN answers 9000 unless `respond` says else.
 */
import * as Keychain from "react-native-keychain"

import { readU32, u32 } from "@app/utils/cashu-card"
import {
  PayArgs,
  PayOutcome,
  TopUpDeps,
  TopUpRecord,
  createTopUpStore,
  mintTopUp,
  payTopUp,
  prepareTopUp,
} from "@app/utils/cashu-card-topup"
import type { Holder3xRoom } from "@app/utils/cashu-card-topup/engine"

import { FakeMint, createFakeMint } from "./fake-cashu"
import { Holder3xCardOptions, holder3xCard } from "./holder3x-card"

const OK = [0x90, 0x00]

export type SlotCardOptions = Omit<Holder3xCardOptions, "info"> & {
  dailyLimit?: number
  loadsLeft?: number
  /** Shared between cards that are "the same card" across taps. */
  slots?: (number[] | undefined)[]
}

export function holder3xSlotCard(options: SlotCardOptions = {}) {
  const slots = options.slots ?? Array<number[] | undefined>(128).fill(undefined)
  const loads: number[][] = []
  const unspent = () => slots.filter((s): s is number[] => Array.isArray(s) && s[0] === 1)
  const card = holder3xCard({
    ...options,
    info: (body) => {
      const u = unspent().length
      const spent = slots.filter((s) => s && s[0] === 2).length
      body[3] = u
      body[4] = spent
      body[5] = 128 - u - spent
      body[10] = 0
      body.splice(12, 4, ...u32(options.dailyLimit ?? 0, "limit"))
      const left = options.loadsLeft ?? 300
      body[57] = left >> 8
      body[58] = left & 0xff
      body[43] = 1
      body[49] = 0
      body[55] |= 0x80
      body[56] |= 0x02
    },
    respond: async (apdu) => {
      const scripted = await options.respond?.(apdu)
      if (scripted) return scripted
      const [, ins, p1, p2] = apdu
      if (ins === 0x40) return OK
      if (ins === 0x14) return [...slots.map((s) => (s ? s[0] : 0)), ...OK]
      if (ins === 0x13) {
        const s = slots[p1]
        return s ? [...s, ...OK] : [0x6a, 0x88]
      }
      if (ins === 0x11 && p1 === 1) {
        const u = unspent()
        if (!u.length) return [0, ...OK]
        const sum = u.reduce((t, s) => t + readU32(s.slice(1), 8), 0)
        return [1, 0, u.length, ...u32(sum, "sum"), ...OK]
      }
      if (ins === 0x30) {
        const data = apdu.slice(5, 5 + apdu[4])
        const piece = p2 & 1 ? data.slice(1, 82) : data.slice(0, 81)
        const nonce = piece.slice(12, 44).join()
        if (slots.some((s) => s && s.slice(13, 45).join() === nonce)) return [0x6a, 0x94]
        const at = slots.findIndex((s) => !s)
        slots[at] = [1, ...piece]
        loads.push(apdu)
        return [at, ...(p1 === 1 ? [1] : []), ...OK]
      }
      return undefined
    },
  })
  return { ...card, slots, loads }
}

/** The instructions sent, by INS. */
export const insOf = (sent: number[][]) => sent.map((apdu) => apdu[1])

export type Gen3Env = { deps: TopUpDeps; mint: FakeMint; clock: { now: number } }

export async function gen3Env(): Promise<Gen3Env> {
  await Keychain.resetInternetCredentials({ server: "flashcard-v2-topups" })
  const clock = { now: 1_000 }
  const mint = createFakeMint({ now: () => clock.now })
  let ids = 0
  const pay = jest.fn(async ({ paymentRequest }: PayArgs): Promise<PayOutcome> => {
    const [id] =
      [...mint.quotes.entries()].find(([, q]) => q.request === paymentRequest) ?? []
    if (id) mint.settle(id)
    return { kind: "paid" }
  })
  const deps: TopUpDeps = {
    mint,
    store: createTopUpStore(() => clock.now),
    pay,
    now: () => clock.now,
    newId: () => `id-${(ids += 1)}`,
  }
  return { deps, mint, clock }
}

/** A generation-3 top-up through payment and minting, ready to load. */
export async function mintedGen3(
  env: Gen3Env,
  {
    cardPubkey,
    amount,
    holder3x,
  }: { cardPubkey: string; amount: number; holder3x: Holder3xRoom },
): Promise<TopUpRecord> {
  const record = await prepareTopUp(env.deps, {
    cardPubkey,
    unit: "sat",
    amount,
    walletId: "btc-wallet-id",
    card: { empty: 128, hasOwner: true, major: 3 },
    holder3x,
  })
  await payTopUp(env.deps, record.id)
  return (await mintTopUp(env.deps, record.id)).record
}
