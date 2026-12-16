/**
 * A PIN-only eCash Card against the real 3.2 applet in jCardSim (cashucard
 * tools/cardsim at firmware-v3.2.0 or later). Opt in with
 * HOLDER31_CARDSIM_PORT, as the 3.1 holder spec does. Uses /reset and
 * /fixture only on the loopback test simulator.
 */
import { randomBytes } from "crypto"
import { request } from "http"

import {
  authenticateCard,
  getHolder31Info,
  getHolder31Record,
  getPubkey,
  INS,
  selectApplet,
  toHex,
  Transceiver,
} from "../../app/utils/cashu-card"
import {
  CardSetup,
  freezeSetupIntent,
  isAwaitingHolder,
  newSetupDesign,
  newSetupProgress,
} from "../../app/utils/cashu-card-owner-store"
import {
  PIN_ONLY_LIMITS,
  PinOnlyCardClearedError,
  PinOnlyResetRefused,
  resetPinOnlyCard,
  setUpPinOnly,
} from "../../app/utils/cashu-card-pin-only"
import { checkHolder3xTap } from "../../app/utils/cashu-card-topup/holder3x"
import { headerBytes, HEADER_VECTORS } from "../helpers/block-headers"

const port = process.env.HOLDER31_CARDSIM_PORT
const simulator = port ? describe : describe.skip
const pin = "2614" // synthetic credential for this fresh simulator only
const mint = "https://mint.example.org"
const anchor = headerBytes(HEADER_VECTORS[2])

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
          else reject(new Error(`simulator HTTP ${res.statusCode}: ${body}`))
        })
      },
    )
    req.on("error", reject)
    req.end(JSON.stringify(data))
  })
}

const send: Transceiver = async (bytes) =>
  Array.from(Buffer.from((await post("/apdu", { hex: toHex(bytes) })).hex, "hex"))

/** A new selection: SELECT, GET_PUBKEY and AUTH, as `runCardOperation` opens a tap. */
async function select() {
  const version = await selectApplet(send)
  const pub = await getPubkey(send)
  await authenticateCard(send, pub, Array.from(randomBytes(16)))
  return { version, pubkey: toHex(pub) }
}

/** A transceiver that loses the card just before the first `ins` goes out. */
const cutBefore = (ins: number, log: number[]): Transceiver => {
  let cut = false
  return async (apdu) => {
    if (apdu[1] === ins) cut = true
    if (cut) throw new Error("tag was lost")
    log.push(apdu[1])
    return send(apdu)
  }
}

async function sequence() {
  const tap = await select()
  const info = await getHolder31Info(send)
  const record = await getHolder31Record(send)
  expect(isAwaitingHolder({ ...info, record }, undefined)).toBe(true)
  const intent = freezeSetupIntent({
    cardPubkey: tap.pubkey,
    pin,
    mint,
    limits: PIN_ONLY_LIMITS,
    design: newSetupDesign({ ...info, record }),
    pinOnly: true,
  })
  const records: CardSetup[] = []
  const persist = async (entry: CardSetup) => {
    records.push(JSON.parse(JSON.stringify(entry)))
  }
  return { tap, intent, progress: newSetupProgress(), pin, anchor, persist, records }
}

simulator("a PIN-only eCash Card against the 3.2 applet", () => {
  jest.setTimeout(65000)
  beforeEach(async () => {
    await post("/reset", {})
  })

  it("sets a card up with its PIN alone, and it loads under that PIN with no owner", async () => {
    const input = await sequence()
    const ins: number[] = []
    const result = await setUpPinOnly(async (apdu) => {
      ins.push(apdu[1])
      return send(apdu)
    }, input)
    expect(result.held).toMatchObject({ mint, unit: 0, owner: false, ...PIN_ONLY_LIMITS })
    // In the profile's order, and never an owner's claim.
    const writes = ins.filter((i) =>
      [
        INS.SET_PIN,
        INS.SET_LIMIT_PIN,
        INS.SET_CARD,
        INS.SET_HEADER,
        INS.SET_OWNER,
      ].includes(i as never),
    )
    expect(writes).toEqual([INS.SET_PIN, INS.SET_LIMIT_PIN, INS.SET_CARD, INS.SET_HEADER])
    expect(input.records.at(-1)).toMatchObject({
      status: "set-up",
      progress: { verified: true },
    })

    // Another tap, as a top-up's check tap: the PIN, the load key, the room.
    const again = await select()
    const info = await getHolder31Info(send)
    expect(info).toMatchObject({ hasOwner: false, pinState: "set", dailyLimit: 50_000 })
    const record = await getHolder31Record(send)
    expect(record).toMatchObject({ recordSet: true, mint, unit: 0, rollBudget: 30 })
    const check = await checkHolder3xTap(send, {
      pin,
      pubkey: again.pubkey,
      hasOwner: false,
      keysetId: "00ad268c4d1f5826",
    })
    expect(check.dailyLimit).toBe(50_000)
    expect(check.loadKey).toMatch(/^0[23][0-9a-f]{64}$/)
  })

  it("a tap cut after the PIN is cleared by the next tap's reset, and nothing is left half set up", async () => {
    const input = await sequence()
    const first: number[] = []
    await expect(setUpPinOnly(cutBefore(INS.SET_CARD, first), input)).rejects.toThrow(
      "tag was lost",
    )
    expect(first).toContain(INS.SET_PIN)
    expect(input.progress).toMatchObject({
      pinSent: true,
      limitsSent: true,
      recordSent: true,
    })
    const cut = await select()
    expect(cut.pubkey).toBe(input.tap.pubkey)
    expect(await getHolder31Info(send)).toMatchObject({
      pinState: "set",
      hasOwner: false,
    })

    // The second tap: the PIN, the held tap and the reset by the PIN.
    const second: number[] = []
    let outcome: unknown
    try {
      outcome = await setUpPinOnly(
        async (apdu) => {
          second.push(apdu[1])
          return send(apdu)
        },
        { ...input, tap: cut },
      )
    } catch (err) {
      outcome = err
    }
    expect(second).toContain(INS.RESET_CARD)
    expect(second).toContain(INS.GET_LOG)
    expect(input.progress.resetSent).toBe(true)
    const after = await select()
    if (outcome instanceof PinOnlyCardClearedError) {
      // No sealed certificate: the card made a new key, and is a new card.
      expect(after.pubkey).not.toBe(input.tap.pubkey)
      expect(outcome.pubkey).toBe(after.pubkey)
      const info = await getHolder31Info(send)
      const record = await getHolder31Record(send)
      expect(isAwaitingHolder({ ...info, record }, undefined)).toBe(true)
      // And it sets up from the start.
      const fresh = await sequence()
      await setUpPinOnly(send, fresh)
      expect(await getHolder31Info(send)).toMatchObject({
        pinState: "set",
        hasOwner: false,
      })
    } else {
      // Kept its key: set up in the same tap.
      expect(outcome).toMatchObject({ held: { mint, owner: false } })
      expect(after.pubkey).toBe(input.tap.pubkey)
      expect(await getHolder31Record(send)).toMatchObject({ recordSet: true, mint })
    }
  })

  it("a tap cut after the record is finished by the next with the clock and the read-back alone", async () => {
    const input = await sequence()
    await expect(setUpPinOnly(cutBefore(INS.SET_HEADER, []), input)).rejects.toThrow(
      "tag was lost",
    )
    const tap = await select()
    const second: number[] = []
    const result = await setUpPinOnly(
      async (apdu) => {
        second.push(apdu[1])
        return send(apdu)
      },
      { ...input, tap },
    )
    expect(result.held).toMatchObject({ mint, owner: false })
    expect(second).not.toContain(INS.SET_PIN)
    expect(second).not.toContain(INS.RESET_CARD)
    expect(second).toContain(INS.VERIFY_PIN)
    expect(second).toContain(INS.SET_HEADER)
  })

  it("resets an empty PIN-only card by its PIN, and refuses one that holds money", async () => {
    await setUpPinOnly(send, await sequence())
    // A piece on the card under its PIN, as a top-up leaves one.
    await post("/fixture", {
      pin,
      proofs: [
        {
          keysetId: "00ad268c4d1f5826",
          amount: 64,
          nonce: "11".repeat(32),
          C: "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
        },
      ],
    })
    const funded = await select()
    const sent: number[] = []
    await expect(
      resetPinOnlyCard(
        async (apdu) => {
          sent.push(apdu[1])
          return send(apdu)
        },
        { tap: funded, pin },
      ),
    ).rejects.toEqual(new PinOnlyResetRefused("funded"))
    // Refused before the PIN went out.
    expect(sent).not.toContain(INS.VERIFY_PIN)
    expect(sent).not.toContain(INS.RESET_CARD)

    await post("/reset", {})
    await setUpPinOnly(send, await sequence())
    const empty = await select()
    const { keyKept } = await resetPinOnlyCard(send, { tap: empty, pin })
    const after = await select()
    expect(keyKept).toBe(after.pubkey === empty.pubkey)
    const info = await getHolder31Info(send)
    const record = await getHolder31Record(send)
    expect(info).toMatchObject({ pinState: "unset", hasOwner: false, dailyLimit: 0 })
    expect(isAwaitingHolder({ ...info, record }, undefined)).toBe(true)
  })
})
