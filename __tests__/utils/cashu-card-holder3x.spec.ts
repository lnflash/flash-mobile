/* eslint-disable no-bitwise -- byte-level test vectors, as in cashu-card.spec.ts */
/**
 * The 3.x top-up card layer, byte for byte against spec/APDU.md at 3.2
 * (cashucard PR 281): the SELECT gate, GROUP_KEYS, GET_INFO P1=4, the keyset
 * table, KEYSET_KEYS, LOAD_PROOF with keys per load, and the curve check D255
 * moved from the card to the loader. Bytes are spelled out on purpose.
 */
import { secp256k1 } from "@noble/curves/secp256k1"

import {
  AppletNotSelectedError,
  CardError,
  CardProtocolError,
  CASHU_AID,
  CASHU_APPLET_AID,
  LoadKeyError,
  buildSelectApdu,
  getKeysetTable,
  getLoadKey,
  getLoadRoom,
  holder3xRefusal,
  isCurvePoint,
  isHolder3xVersion,
  keysetEntryFor,
  keysetTail,
  loadProof,
  selectApplet,
  teachKeyset,
  toHex,
  tweakedKey,
} from "@app/utils/cashu-card"

import { HOLDER3X_TWEAK, holder3xCard } from "../helpers/holder3x-card"

const ok = (data: number[]) => [...data, 0x90, 0x00]
const bytes = (hex: string) => Array.from(Buffer.from(hex, "hex"))
const pointOf = (k: number) => toHex(secp256k1.getPublicKey(BigInt(k), true))

const scripted = (answers: Array<[number[], number[]]>) => {
  const sent: number[][] = []
  const transceive = async (apdu: number[]) => {
    sent.push(apdu)
    const next = answers.shift()
    if (!next || toHex(next[0]) !== toHex(apdu))
      throw new Error(`unexpected ${toHex(apdu)}`)
    return next[1]
  }
  return { sent, transceive }
}

const CARD_P = bytes(holder3xCard().pubkey)
const SELECT_APPLET = buildSelectApdu(CASHU_APPLET_AID)
const SELECT_PACKAGE = buildSelectApdu(CASHU_AID)

describe("SELECT on protocol 3.x", () => {
  for (const [major, minor] of [
    [3, 1],
    [3, 2],
  ]) {
    it(`takes ${major}.${minor} under the applet AID`, async () => {
      const card = scripted([[SELECT_APPLET, ok([major, minor])]])
      await expect(selectApplet(card.transceive)).resolves.toEqual([major, minor])
      expect(isHolder3xVersion([major, minor])).toBe(true)
    })
  }

  for (const [major, minor] of [
    [3, 0],
    [3, 3],
    [3, 0xff],
    [4, 0],
  ]) {
    it(`refuses ${major}.${minor} as newer, with nothing else sent`, async () => {
      const card = scripted([[SELECT_APPLET, ok([major, minor])]])
      await expect(selectApplet(card.transceive)).rejects.toMatchObject({
        name: "CardNeedsUpdateError",
        found: "newer",
      })
      expect(card.sent).toEqual([SELECT_APPLET])
      expect(isHolder3xVersion([major, minor])).toBe(false)
    })
  }

  it("takes 3.2 under the package AID after 6A82", async () => {
    const card = scripted([
      [SELECT_APPLET, [0x6a, 0x82]],
      [SELECT_PACKAGE, ok([3, 2])],
    ])
    await expect(selectApplet(card.transceive)).resolves.toEqual([3, 2])
  })

  it("does not take 3.3 under the package AID", async () => {
    const card = scripted([
      [SELECT_APPLET, [0x6a, 0x82]],
      [SELECT_PACKAGE, ok([3, 3])],
      [buildSelectApdu([0xd2, 0x76, 0x00, 0x00, 0x85, 0x01, 0x02]), [0x6a, 0x82]],
      [
        buildSelectApdu([0xf0, 0x46, 0x4f, 0x58, 0x59, 0x43, 0x41, 0x52, 0x44]),
        [0x6a, 0x82],
      ],
    ])
    await expect(selectApplet(card.transceive)).rejects.toBeInstanceOf(
      AppletNotSelectedError,
    )
  })
})

describe("GROUP_KEYS: the load key for the date 0", () => {
  it("is (k + t)·G for the card key k·G", () => {
    const k = BigInt(7)
    const t = "00".repeat(31) + "05"
    expect(tweakedKey(pointOf(7), t)).toBe(pointOf(Number(k) + 5))
  })

  it("sends B0 1D 00 00 04 00000000 62 and takes P + t·G", async () => {
    const card = holder3xCard()
    const key = await getLoadKey(card.transceive, card.pubkey)
    expect(card.sent).toEqual([[0xb0, 0x1d, 0x00, 0x00, 0x04, 0, 0, 0, 0, 0x62]])
    expect(key).toBe(tweakedKey(card.pubkey, HOLDER3X_TWEAK))
    expect(key).not.toBe(card.pubkey)
  })

  const bad: Array<[string, (good: number[]) => number[]]> = [
    ["a key that is not P + t·G", (g) => [...g.slice(0, 64), g[64] ^ 1, ...g.slice(65)]],
    ["a non-zero refund part", (g) => [...g.slice(0, 97), 1]],
    ["97 bytes", (g) => g.slice(0, 97)],
    ["a t of zero", (g) => [...Array(32).fill(0), ...g.slice(32)]],
    [
      "the card key P in place of P + t·G",
      (g) => [...g.slice(0, 32), ...CARD_P, ...g.slice(65)],
    ],
  ]
  for (const [label, mangle] of bad) {
    it(`refuses ${label}`, async () => {
      const card = holder3xCard({ groupKeys: mangle })
      await expect(getLoadKey(card.transceive, card.pubkey)).rejects.toBeInstanceOf(
        LoadKeyError,
      )
      expect(card.sent).toHaveLength(1)
    })
  }

  it("names 6982, the PIN not given in this tap", async () => {
    const card = holder3xCard({
      respond: (a) => (a[1] === 0x1d ? [0x69, 0x82] : undefined),
    })
    const error = await getLoadKey(card.transceive, card.pubkey).catch((e) => e)
    expect(error).toBeInstanceOf(CardError)
    expect(holder3xRefusal(error)).toBe("pin-needed")
  })
})

describe("GET_INFO P1=4: the room for a load", () => {
  it("reads loads left (57-58), the day's limit (12), the table (43), unmarked (49), profiles", async () => {
    const card = holder3xCard({
      info: (b) => {
        b.splice(12, 4, 0, 0, 0x13, 0x88)
        b[43] = 1
        b[49] = 2
        b.splice(55, 2, 0xf7, 0x07)
        b.splice(57, 2, 0x01, 0x2c)
      },
    })
    const room = await getLoadRoom(card.transceive)
    expect(card.sent).toEqual([[0xb0, 0x01, 0x04, 0x00, 0x00]])
    expect(room).toMatchObject({
      major: 3,
      minor: 2,
      loadsLeft: 300,
      dailyLimit: 5000,
      keysetTable: true,
      unmarkedEntries: 2,
      paidList: true,
      keysPerLoad: true,
      profiles: [0xf7, 0x07],
    })
  })

  it("reads a card without the paid list or keys per load as such", async () => {
    const card = holder3xCard({ minor: 1, info: (b) => b.splice(55, 2, 0x77, 0x01) })
    expect(await getLoadRoom(card.transceive)).toMatchObject({
      paidList: false,
      keysPerLoad: false,
    })
  })

  it("refuses more than 300 loads left", async () => {
    const card = holder3xCard({ info: (b) => b.splice(57, 2, 0x01, 0x2d) })
    await expect(getLoadRoom(card.transceive)).rejects.toBeInstanceOf(CardProtocolError)
  })

  it("refuses a 3.3 body", async () => {
    const card = holder3xCard({ minor: 3 })
    await expect(getLoadRoom(card.transceive)).rejects.toBeInstanceOf(CardProtocolError)
  })
})

describe("GET_CARD P1=2: the keyset table", () => {
  const sat = "0059534ce0bfa19a"
  const usd = "00aabbccddeeff00"

  it("sends B0 16 02 00 00 and reads each entry's unit and taught keys", async () => {
    const card = holder3xCard({ table: [2, ...bytes(sat), 0x42, ...bytes(usd), 0x41] })
    const table = await getKeysetTable(card.transceive)
    expect(card.sent).toEqual([[0xb0, 0x16, 0x02, 0x00, 0x00]])
    expect(table).toEqual([
      { keyset: sat, state: 0x42, unit: "sat", keysKnown: true },
      { keyset: usd, state: 0x41, unit: "usd", keysKnown: false },
    ])
    expect(keysetEntryFor(table, "01" + "00".repeat(32))).toBeUndefined()
    expect(keysetEntryFor(table, sat.toUpperCase())?.unit).toBe("sat")
  })

  it("reads 00 as no table", async () => {
    expect(await getKeysetTable(holder3xCard().transceive)).toEqual([])
  })

  const badTables: Array<[string, number[]]> = [
    ["a short entry", [1, ...bytes(sat)]],
    ["seven entries", [7, ...Array(63).fill(0x42)]],
    ["an entry not in use", [1, ...bytes(sat), 0x02]],
  ]
  for (const [label, table] of badTables) {
    it(`refuses ${label}`, async () => {
      await expect(
        getKeysetTable(holder3xCard({ table }).transceive),
      ).rejects.toBeInstanceOf(CardProtocolError)
    })
  }
})

describe("KEYSET_KEYS: teach a keyset", () => {
  const keys = Object.fromEntries(
    [64, 1, 2, 4, 8, 16, 32].map((amount, i) => [String(amount), pointOf(i + 2)]),
  )

  it("begins with the 8 bytes, sends the keys six at a time by amount, and checks the id", async () => {
    const id = "0059534ce0bfa19a"
    const card = holder3xCard()
    await teachKeyset(card.transceive, { id, unit: "sat", keys })
    expect(card.taught.map((a) => a.slice(0, 5))).toEqual([
      [0xb0, 0x38, 0x00, 0x00, 0x08],
      [0xb0, 0x38, 0x01, 0x00, 6 * 41],
      [0xb0, 0x38, 0x01, 0x00, 41],
      [0xb0, 0x38, 0x02, 0x00, 0x00],
    ])
    expect(card.taught[0].slice(5)).toEqual(bytes(id))
    expect(card.taught[1].slice(5, 5 + 41)).toEqual([
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      1,
      ...bytes(keys["1"]),
    ])
    expect(card.taught[2].slice(5)).toEqual([
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      64,
      ...bytes(keys["64"]),
    ])
    expect(card.taught[3]).toHaveLength(5)
  })

  it("puts the |unit:sat tail after a version 01 id, as NUT-02 hashes it", async () => {
    const id = "01" + "ab".repeat(32)
    const card = holder3xCard({ taughtId: id })
    await teachKeyset(card.transceive, { id, unit: "sat", keys })
    const tail = Array.from("|unit:sat", (c) => c.charCodeAt(0))
    expect(card.taught[0]).toEqual([
      0xb0,
      0x38,
      0,
      0,
      8 + tail.length,
      ...bytes(id).slice(0, 8),
      ...tail,
    ])
    expect(keysetTail({ id, unit: "sat", keys, inputFeePpk: 100, finalExpiry: 9 })).toBe(
      "|unit:sat|input_fee_ppk:100|final_expiry:9",
    )
  })

  it("refuses a finish that names another id", async () => {
    const card = holder3xCard({ taughtId: "00ffffffffffffff" })
    await expect(
      teachKeyset(card.transceive, { id: "0059534ce0bfa19a", unit: "sat", keys }),
    ).rejects.toThrow(/another keyset id/)
  })

  it("sends nothing for a key that is not a point", async () => {
    const card = holder3xCard()
    await expect(
      teachKeyset(card.transceive, {
        id: "0059534ce0bfa19a",
        unit: "sat",
        keys: { ...keys, "128": "02" + "00".repeat(32) },
      }),
    ).rejects.toBeInstanceOf(CardProtocolError)
    expect(card.sent).toEqual([])
  })
})

// The secp256k1 field prime, and an x whose x³ + 7 is not a square (Euler's
// criterion, worked out here without the curve library).
const P = BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f")
const modPow = (b: bigint, e: bigint, m: bigint) => {
  let result = BigInt(1)
  let base = b % m
  let exp = e
  while (exp > BigInt(0)) {
    if (exp & BigInt(1)) result = (result * base) % m
    base = (base * base) % m
    exp >>= BigInt(1)
  }
  return result
}
const noRootX = (() => {
  for (let x = BigInt(1); ; x += BigInt(1)) {
    const rhs = (x * x * x + BigInt(7)) % P
    if (modPow(rhs, (P - BigInt(1)) / BigInt(2), P) === P - BigInt(1)) return x
  }
})()
const NO_ROOT_C = "02" + noRootX.toString(16).padStart(64, "0")

describe("isCurvePoint (D255)", () => {
  it("takes a compressed point and refuses an x with no root, x ≥ p and other forms", () => {
    expect(isCurvePoint(pointOf(3))).toBe(true)
    expect(isCurvePoint(NO_ROOT_C)).toBe(false)
    expect(isCurvePoint("02" + P.toString(16))).toBe(false)
    expect(isCurvePoint("04" + pointOf(3).slice(2))).toBe(false)
    expect(isCurvePoint(pointOf(3).slice(0, 64))).toBe(false)
  })
})

describe("LOAD_PROOF with keys per load (P2 03)", () => {
  const C = pointOf(3)
  const piece = { keysetId: "0059534ce0bfa19a", amount: 1024, nonce: "ab".repeat(32), C }
  const dleq = { e: "e1".repeat(32), s: "5a".repeat(32), r: "77".repeat(32) }
  const pieceBytes = [
    ...bytes("0059534ce0bfa19a"),
    0x00,
    0x00,
    0x04,
    0x00,
    ...Array(32).fill(0xab),
    ...bytes(C),
    0x00,
    0x00,
    0x00,
    0x00,
  ]

  it("sends B0 30 01 03 B2, the unit 00 (sat), the piece and the proof, Le 02", async () => {
    const card = holder3xCard()
    await expect(
      loadProof(card.transceive, { ...piece, dleq }, { keysPerLoad: true }),
    ).resolves.toEqual({ slot: 0, dleqKept: true })
    expect(pieceBytes).toHaveLength(81)
    expect(card.loaded).toEqual([
      [
        0xb0,
        0x30,
        0x01,
        0x03,
        178,
        0x00,
        ...pieceBytes,
        ...bytes(dleq.e + dleq.s + dleq.r),
        0x02,
      ],
    ])
  })

  it("sends B0 30 00 03 52 without the proof, Le 01", async () => {
    const card = holder3xCard()
    await loadProof(card.transceive, piece, { keysPerLoad: true })
    expect(card.loaded).toEqual([[0xb0, 0x30, 0x00, 0x03, 82, 0x00, ...pieceBytes, 0x01]])
  })

  it("refuses a C whose x has no root before anything is sent", async () => {
    const card = holder3xCard()
    await expect(
      loadProof(card.transceive, { ...piece, C: NO_ROOT_C, dleq }, { keysPerLoad: true }),
    ).rejects.toBeInstanceOf(CardProtocolError)
    expect(card.sent).toEqual([])
  })

  it("leaves the 2.x form as it was: P2 00, no unit, the card's own C check", async () => {
    const card = holder3xCard()
    await loadProof(card.transceive, { ...piece, C: NO_ROOT_C })
    expect(card.loaded[0].slice(0, 5)).toEqual([0xb0, 0x30, 0x00, 0x00, 81])
  })

  const refusals: Array<[number, string]> = [
    [0x6982, "pin-needed"],
    [0x6a84, "no-room"],
    [0x6a8f, "over-limit"],
    [0x6a86, "wire"],
    [0x6a9c, "keyset-room"],
    [0x6a9d, "keyset-unit"],
  ]
  for (const [sw, name] of refusals) {
    it(`names ${sw.toString(16).toUpperCase()} ${name}`, async () => {
      const card = holder3xCard({ respond: () => [sw >> 8, sw & 0xff] })
      const error = await loadProof(card.transceive, piece, { keysPerLoad: true }).catch(
        (e) => e,
      )
      expect(holder3xRefusal(error)).toBe(name)
    })
  }
})
