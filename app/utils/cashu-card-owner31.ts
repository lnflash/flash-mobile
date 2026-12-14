import { secp256k1 } from "@noble/curves/secp256k1"
// eslint-disable-next-line import/no-extraneous-dependencies
import { hmac } from "@noble/hashes/hmac"
// eslint-disable-next-line import/no-extraneous-dependencies
import { sha256 } from "@noble/hashes/sha256"
// eslint-disable-next-line import/no-extraneous-dependencies
import { concatBytes } from "@noble/hashes/utils"
import { equalBytes } from "@noble/curves/utils"

import {
  buildApdu,
  CardError,
  CardProtocolError,
  getCardPinKey,
  getOwnerNonce,
  INS,
  OWNER_LABEL,
  ownerData,
  OwnerSigner,
  parseResponse,
  sendCommand,
  sendOwnerCommand,
  statusWordOf,
  Transceiver,
} from "./cashu-card"
import { CardLimits, limitValue, ownerPublicKey } from "./cashu-card-owner"

const C_LABEL = new Uint8Array(Array.from("CashuCard/c", (c) => c.charCodeAt(0)))
const SEAL_LABEL = new Uint8Array(Array.from("CashuCard/seal", (c) => c.charCodeAt(0)))
const hash = (...parts: Uint8Array[]) => sha256(concatBytes(...parts))
// eslint-disable-next-line no-bitwise -- XOR of the protocol keystream and message
const xor = (a: Uint8Array, b: Uint8Array) => a.map((v, i) => v ^ b[i])

/** The 3.1 applet's domain-separated owner recovery material. */
export function deriveHolderSecret(seed: Uint8Array, pubkey: string): Uint8Array {
  if (seed.length !== 64 || !/^0[23][0-9a-f]{64}$/.test(pubkey)) {
    throw new CardProtocolError("invalid holder key material")
  }
  const card = secp256k1.ProjectivePoint.fromHex(pubkey).toRawBytes(true)
  return hmac(sha256, seed, concatBytes(C_LABEL, Uint8Array.of(0), card))
}

function oneTimeAgreement(pinKey: number[], secret: Uint8Array) {
  return {
    pub: secp256k1.getPublicKey(secret, false),
    x: secp256k1.getSharedSecret(secret, Uint8Array.from(pinKey), true).slice(1),
  }
}

/** An owner-recovery envelope is independent of the nonce. It uses its own fresh E. */
export function sealHolderSecret(
  s: Uint8Array,
  pinKey: number[],
  secret = secp256k1.utils.randomPrivateKey(),
) {
  if (s.length !== 32) throw new CardProtocolError("invalid owner secret")
  const { pub, x } = oneTimeAgreement(pinKey, secret)
  const encrypted = xor(s, hash(C_LABEL, Uint8Array.of(1), x, pub))
  const tag = hash(C_LABEL, Uint8Array.of(0), x, pub, encrypted).slice(0, 16)
  return Array.from(concatBytes(pub, encrypted, tag))
}

/** The most askings of one owner claim: five on 3.2, four on 3.1. */
const CLAIM_ASKINGS = 5

export async function claimHolder31(
  transceive: Transceiver,
  {
    pubkey,
    ownerKey,
    anchor,
    s,
  }: { pubkey: string; ownerKey: string; anchor: number[]; s: Uint8Array },
) {
  const { pinKey } = await getCardPinKey(transceive, pubkey)
  const data = [...ownerPublicKey(ownerKey), ...anchor, ...hash(C_LABEL, s).slice(0, 16)]
  const claim = buildApdu(INS.SET_OWNER, { data })
  const staged = await sendCommand(transceive, INS.SET_OWNER, {
    p1: 1,
    data: sealHolderSecret(s, pinKey),
    context: "stage owner recovery",
  })
  if (staged.length)
    throw new CardProtocolError("unexpected owner recovery staging answer")
  // A new card takes one request. After a reset 3.1 asks four times and 3.2
  // five (spec/APDU.md SET_OWNER, D258): each before the last answers 6A98.
  // Only an explicit, empty keep-holding status permits the same command again.
  let answer = await transceive(claim)
  for (
    let count = 1;
    count < CLAIM_ASKINGS && answer.length === 2 && statusWordOf(answer) === 0x6a98;
    count += 1
  ) {
    answer = await transceive(claim)
  }
  if (parseResponse(answer, "claim owner").length !== 0) {
    throw new CardProtocolError("unexpected owner claim answer")
  }
}

export async function grantHolder31(transceive: Transceiver, sign: OwnerSigner) {
  const nonce = await getOwnerNonce(transceive)
  const proof = await sign(OWNER_LABEL.LOAD, nonce, [])
  const result = await transceive(
    buildApdu(INS.ALLOW_LOAD, { data: ownerData(proof, []) }),
  )
  if (result.length === 2 && statusWordOf(result) === 0x6200) return
  if (result.length < 2 || [0x9000, 0x6200].includes(statusWordOf(result))) {
    throw new CardProtocolError("unexpected 3.1 owner grant answer")
  }
  throw new CardError(statusWordOf(result), "3.1 owner grant")
}

/** Flash uses undated pieces and no refund key. Read c with the grant and a fresh E. */
export async function confirmHolderSecret(
  transceive: Transceiver,
  pubkey: string,
  s: Uint8Array,
): Promise<number> {
  const { nonce, pinKey } = await getCardPinKey(transceive, pubkey)
  const { x, pub } = oneTimeAgreement(pinKey, secp256k1.utils.randomPrivateKey())
  const result = await sendCommand(transceive, INS.GET_CARD, {
    p1: 3,
    data: Array.from(pub),
    le: 0,
    context: "verify owner recovery",
  })
  if (result.length !== 32) throw new CardProtocolError("invalid holder recovery answer")
  const mask = hash(
    SEAL_LABEL,
    Uint8Array.of(1),
    x,
    pub,
    Uint8Array.from(nonce),
    Uint8Array.of(INS.GET_CARD),
  )
  const actual = xor(Uint8Array.from(result), mask)
  // Same search window as cardctl. n survives a reset. Only its public value is persisted.
  const counter = new Uint8Array(4)
  const view = new DataView(counter.buffer)
  for (let n = 1; n <= 65536; n += 1) {
    view.setUint32(0, n)
    if (equalBytes(actual, hash(C_LABEL, s, counter))) return n
  }
  throw new CardProtocolError("the card did not confirm the wallet recovery material")
}

export async function setHolderLimits31(
  transceive: Transceiver,
  sign: OwnerSigner,
  limits: CardLimits,
) {
  await sendOwnerCommand(transceive, INS.SET_LIMIT, {
    label: OWNER_LABEL.SET_LIMIT,
    sign,
    context: "3.1 holder limits",
    value: [...limitValue(limits), 0, 0, 0, 0, 0], // zero exchange rate, 24-hour no-PIN window
  })
}
