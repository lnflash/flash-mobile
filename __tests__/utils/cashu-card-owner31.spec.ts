import { mnemonicToSeedSync } from "bip39"
import { INS, toHex, Transceiver } from "../../app/utils/cashu-card"
import { ownerSigner, TEST_OWNER_PRIVATE_KEY } from "../../app/utils/cashu-card-owner"
import {
  claimHolder31,
  deriveHolderSecret,
  grantHolder31,
  sealHolderSecret,
} from "../../app/utils/cashu-card-owner31"
import { headerBytes, HEADER_VECTORS } from "../helpers/block-headers"

// Public interoperability vectors from the shipped applet's spec/vectors/owner-c.json.
const hex = (s: string) => Uint8Array.from(Buffer.from(s, "hex"))
const pubkey = "02fa05ed0a3649886270bacec5ddc1a3643009a759bee996f9a6ac060c9992a82e"
const pinKey = Array.from(
  hex("02cf9bfbdca0c087fdea7097d5482d3a7b30b5fa1cb52b621f89c0a61619b782d4"),
)
const signature = hex(
  "7fb4580ccd7149a9ea7a362e270cd4c7a466c77b01ecc952633a8071c9962f50d8e17bd0dd9883e9630ddf4dbc14e026bada6202833b06e17b866151019fd348",
)
const words =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
const s = hex("a36e3b67fce644fa43254871d2739aec25cd466696651b86c96959d1331f09e2")
const claim = {
  pubkey,
  ownerKey: TEST_OWNER_PRIVATE_KEY,
  anchor: headerBytes(HEADER_VECTORS[2]),
  s,
}

describe("the 3.1 owner wire", () => {
  it("derives and seals the owner's recovery value exactly as the applet vector", () => {
    expect(
      toHex(deriveHolderSecret(Uint8Array.from(mnemonicToSeedSync(words)), pubkey)),
    ).toBe(toHex(s))
    const secret = hex("a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90")
    expect(toHex(sealHolderSecret(s, pinKey, secret))).toBe(
      "04555a14d855d2bb43117e50a9783bdc573c23a3e6999029ddae7347490dbed3b2268f9a17a047458e7703b48db713e713993a40e5e3319d10872514672916f692dde9c131154a3287bc970564d6e79a75532e911e9c6ea9e31b3aa8e411ec7badc4d68c61be393be59fff30be4f6633b8",
    )
  })

  function claimTransport(responses: number[][], badSignature = false) {
    const sent: number[][] = []
    const transceive: Transceiver = async (apdu) => {
      sent.push(apdu)
      if (apdu[1] === INS.GET_NONCE) {
        return [
          ...Array(16).fill(0),
          ...pinKey,
          ...(badSignature ? Array(64).fill(0) : signature),
          0x90,
          0,
        ]
      }
      if (apdu[2] === 1) return [0x90, 0]
      const result = responses.shift()
      if (!result) throw new Error("unexpected replay")
      return result
    }
    return { sent, transceive }
  }

  it("stages once and repeats only the exact claim on a previously reset card", async () => {
    const { transceive, sent } = claimTransport([
      [0x6a, 0x98],
      [0x6a, 0x98],
      [0x6a, 0x98],
      [0x90, 0],
    ])
    await claimHolder31(transceive, claim)
    expect(sent.map((a) => a.slice(1, 3))).toEqual([
      [INS.GET_NONCE, 1],
      [INS.SET_OWNER, 1],
      ...Array(4).fill([INS.SET_OWNER, 0]),
    ])
    expect(sent.slice(2).every((a) => toHex(a) === toHex(sent[2]))).toBe(true)
    expect(toHex(sent[2].slice(-16))).toBe("6dc67a743528c1e31b74ced659a7cf24")
  })

  it("takes a 3.2 card's fifth asking after four keep-holding answers", async () => {
    const { transceive, sent } = claimTransport([
      ...Array(4).fill([0x6a, 0x98]),
      [0x90, 0],
    ])
    await claimHolder31(transceive, claim)
    const askings = sent.filter((a) => a[1] === INS.SET_OWNER && a[2] === 0)
    expect(askings).toHaveLength(5)
    expect(askings.every((a) => toHex(a) === toHex(askings[0]))).toBe(true)
  })

  const refusals: Array<[string, number[][], number]> = [
    ["a refusal", [[0x69, 0x85]], 1],
    ["a malformed keep-holding", [[42, 0x6a, 0x98]], 1],
    ["a sixth asking", Array(5).fill([0x6a, 0x98]), 5],
  ]
  for (const [label, replies, expected] of refusals) {
    it(`stops without replay on ${label}`, async () => {
      const { transceive, sent } = claimTransport(replies.map((r) => [...r]))
      await expect(claimHolder31(transceive, claim)).rejects.toThrow()
      expect(sent.filter((a) => a[1] === INS.SET_OWNER && a[2] === 0)).toHaveLength(
        expected,
      )
    })
  }

  it("refuses an unsigned PIN key before staging the owner recovery", async () => {
    const { transceive, sent } = claimTransport([], true)
    await expect(claimHolder31(transceive, claim)).rejects.toThrow(/not signed/)
    expect(sent.map((a) => a[1])).toEqual([INS.GET_NONCE])
  })

  for (const sw of [
    [0x90, 0],
    [0, 0x62, 0],
    [0x6a, 0x91],
  ]) {
    it(`refuses a non-grant owner answer ${toHex(sw)}`, async () => {
      const transceive: Transceiver = async (apdu) =>
        apdu[1] === INS.GET_NONCE ? [...Array(16).fill(0), 0x90, 0] : sw
      await expect(
        grantHolder31(transceive, ownerSigner(TEST_OWNER_PRIVATE_KEY)),
      ).rejects.toThrow()
    })
  }
})
