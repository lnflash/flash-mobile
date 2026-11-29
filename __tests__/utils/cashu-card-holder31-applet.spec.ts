/** Opt in with HOLDER31_CARDSIM_PORT. Uses /reset only on the loopback test simulator. */
import { randomBytes } from "crypto"
import { request } from "http"
import * as Keychain from "react-native-keychain"

import {
  authenticateCard,
  getHolder31Info,
  getHolder31Record,
  getPubkey,
  INS,
  selectApplet,
  setOpenCardRecord,
  toHex,
  Transceiver,
  WrongCardError,
} from "../../app/utils/cashu-card"
import { NO_LIMITS } from "../../app/utils/cashu-card-owner"
import {
  CardSetup,
  freezeSetupIntent,
  Holder31InterruptedError,
  Holder31RecoveryKeyError,
  holder31OwnerKey,
  isAwaitingHolder,
  newSetupDesign,
  newSetupProgress,
  ownerKeyStore,
  resetSeedCache,
  SEED_SERVER,
  setUpHolder31,
} from "../../app/utils/cashu-card-owner-store"
import { headerBytes, HEADER_VECTORS } from "../helpers/block-headers"

const port = process.env.HOLDER31_CARDSIM_PORT
const simulator = port ? describe : describe.skip
const mnemonic =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
const pin = "2614" // synthetic credential for this fresh simulator only
const mint = "https://mint.example.org"
const anchor = headerBytes(HEADER_VECTORS[2])
const limits = { ...NO_LIMITS, day: 2700, payment: 950, allowance: 75, rollBudget: 9 }

function post(route: string, data: object): Promise<{ hex: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: "127.0.0.1",
        port,
        path: route,
        method: "POST",
        headers: { "Content-Type": "application/json" },
      },
      (res) => {
        let body = ""
        res.setEncoding("utf8")
        res.on("data", (part) => {
          body += part
        })
        res.on("end", () => {
          if (res.statusCode === 200) resolve(JSON.parse(body))
          else reject(new Error("unexpected simulator HTTP status"))
        })
      },
    )
    req.on("error", reject)
    req.end(JSON.stringify(data))
  })
}

const send: Transceiver = async (bytes) =>
  Array.from(Buffer.from((await post("/apdu", { hex: toHex(bytes) })).hex, "hex"))
async function select() {
  const version = await selectApplet(send)
  const pub = await getPubkey(send)
  await authenticateCard(send, pub, Array.from(randomBytes(16)))
  return { version, pubkey: toHex(pub) }
}

async function args() {
  const tap = await select()
  const info = await getHolder31Info(send)
  const record = await getHolder31Record(send)
  expect(isAwaitingHolder({ ...info, record }, undefined)).toBe(true)
  const intent = freezeSetupIntent({
    cardPubkey: tap.pubkey,
    pin,
    mint,
    limits,
    design: newSetupDesign({ ...info, record }),
  })
  const records: CardSetup[] = []
  const persist = async (entry: CardSetup) => {
    records.push(JSON.parse(JSON.stringify(entry)))
  }
  return {
    tap,
    intent,
    key: await holder31OwnerKey(tap.pubkey),
    progress: newSetupProgress(),
    pin,
    anchor,
    persist,
    records,
  }
}

simulator("Flash holder setup against the shipped 3.1 Java applet", () => {
  jest.setTimeout(65000)
  beforeEach(async () => {
    await post("/reset", {})
    await Keychain.resetInternetCredentials({ server: "flashcard-v2-owner" })
    await Keychain.setInternetCredentials(SEED_SERVER, SEED_SERVER, mnemonic)
    resetSeedCache()
  })

  for (const design of [null, "F03"]) {
    it(`sets up a neutral factory card and preserves its design (${design})`, async () => {
      await select()
      await setOpenCardRecord(send, { mint: "-", design })
      const input = await args()
      const commands: [number, number][] = []
      const call: Transceiver = async (apdu) => {
        commands.push([apdu[1], apdu[2]])
        return send(apdu)
      }
      const result = await setUpHolder31(call, input)
      expect(result).toMatchObject({
        ownerCCount: 1,
        held: { mint, unit: 0, design: design ?? "FL2", owner: true, ...limits },
      })
      expect(commands.filter(([ins]) => ins === INS.SET_PIN)).toEqual([[INS.SET_PIN, 1]])
      expect(commands.filter(([ins]) => ins === INS.VERIFY_PIN)).toEqual([])
      expect(commands.filter(([ins]) => ins === INS.SET_OWNER)).toEqual([
        [INS.SET_OWNER, 1],
        [INS.SET_OWNER, 0],
      ])
      await select() // separate reader, no prior wallet grant
      const info = await getHolder31Info(send)
      expect(info).toMatchObject({
        hasOwner: true,
        pinState: "set",
        unspent: 0,
        dailyLimit: limits.day,
      })
      expect((await getHolder31Record(send)).design).toBe(design ?? "FL2")
      expect(input.records[input.records.length - 1]?.verification).toEqual(result)
    })
  }

  it("recovers a claim whose reply was lost and derives the original key after wallet restore", async () => {
    const input = await args()
    const cut: Transceiver = async (apdu) => {
      const answer = await send(apdu)
      if (apdu[1] === INS.SET_OWNER && apdu[2] === 0) throw new Error("tap ended")
      return answer
    }
    await expect(setUpHolder31(cut, input)).rejects.toThrow("tap ended")
    const saved = input.records[input.records.length - 1]
    expect(saved.progress.ownerSent).toBe(true)
    await Keychain.resetInternetCredentials({ server: "flashcard-v2-owner" })
    resetSeedCache()
    const tap = await select()
    const key = await holder31OwnerKey(tap.pubkey)
    expect(key.saved).toBe(false)
    const writes: number[] = []
    const resume: Transceiver = async (apdu) => {
      writes.push(apdu[1])
      return send(apdu)
    }
    const result = await setUpHolder31(resume, {
      ...input,
      intent: saved.intent,
      progress: saved.progress,
      tap,
      key,
      pin: undefined,
      anchor: undefined,
    })
    expect(result.ownerCCount).toBe(1)
    expect(
      writes.filter((ins) =>
        [INS.SET_PIN, INS.VERIFY_PIN, INS.SET_OWNER, INS.SET_CARD].some((i) => i === ins),
      ),
    ).toEqual([])
    expect(writes.filter((ins) => ins === INS.SET_LIMIT)).toHaveLength(1)
    expect(await ownerKeyStore.get(tap.pubkey)).toMatchObject({
      privateKey: key.privateKey,
    })
  })

  it("stops a new tap after first PIN, with no PIN attempt or other mutation", async () => {
    const input = await args()
    const cut: Transceiver = async (apdu) => {
      const answer = await send(apdu)
      if (apdu[1] === INS.SET_PIN) throw new Error("tap ended")
      return answer
    }
    await expect(setUpHolder31(cut, input)).rejects.toThrow("tap ended")
    const tap = await select()
    const reads: number[] = []
    const retry: Transceiver = async (apdu) => {
      reads.push(apdu[1])
      return send(apdu)
    }
    await expect(
      setUpHolder31(retry, {
        ...input,
        tap,
        progress: input.records[input.records.length - 1].progress,
      }),
    ).rejects.toThrow(Holder31InterruptedError)
    expect(reads).toEqual([INS.GET_INFO, INS.GET_CARD])
  })

  it("reuses a staged key and frozen intent when the first write never reached the card", async () => {
    const input = await args()
    const cut: Transceiver = async (apdu) => {
      if (apdu[1] === INS.SET_PIN) throw new Error("no transmission")
      return send(apdu)
    }
    await expect(setUpHolder31(cut, input)).rejects.toThrow("no transmission")
    const staged = await holder31OwnerKey(input.tap.pubkey)
    expect(staged).toMatchObject({ saved: true, privateKey: input.key.privateKey })
    await expect(
      setUpHolder31(send, {
        ...input,
        key: staged,
        tap: await select(),
        progress: input.records[input.records.length - 1].progress,
      }),
    ).resolves.toMatchObject({ ownerCCount: 1 })
  })

  it("refuses a wrong card, absent or invalid clock anchor, and changed wallet before any write", async () => {
    const input = await args()
    const observed: number[] = []
    const track: Transceiver = async (apdu) => {
      observed.push(apdu[1])
      return send(apdu)
    }
    await expect(
      setUpHolder31(track, {
        ...input,
        tap: { ...input.tap, pubkey: "03" + "01".repeat(32) },
      }),
    ).rejects.toThrow(WrongCardError)
    expect(observed).toEqual([])
    await expect(setUpHolder31(track, { ...input, anchor: undefined })).rejects.toThrow(
      /header/,
    )
    await expect(
      setUpHolder31(track, { ...input, anchor: Array(80).fill(0) }),
    ).rejects.toThrow(/header/)
    await Keychain.resetInternetCredentials({ server: SEED_SERVER })
    await expect(setUpHolder31(track, input)).rejects.toThrow(Holder31RecoveryKeyError)
    expect(observed.every((ins) => ins === INS.GET_INFO || ins === INS.GET_CARD)).toBe(
      true,
    )
    expect(input.records).toHaveLength(0)
  })
})
