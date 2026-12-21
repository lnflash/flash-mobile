/**
 * Sign-in handover protocol (app/utils/sign-in-handover/protocol.ts).
 *
 * The sign-in QR used to carry the wallet phrase and chat key in plain
 * base64. It now carries a one-time key and secret only; the keys move after
 * Approve on the old phone, encrypted to the new phone's one-time key.
 */
import { generateSecretKey, getPublicKey } from "nostr-tools"
import { base64encode } from "byte-base64"

import {
  buildDenied,
  buildKeys,
  buildRequest,
  createRequester,
  createSession,
  encodeSessionQR,
  matchCode,
  openReply,
  openRequest,
  parseSessionQR,
  SESSION_TTL_SECONDS,
} from "@app/utils/sign-in-handover/protocol"

const KEYS = {
  phone: "+18765550100",
  mnemonicKey:
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
  nsec: "nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5",
}

const scanFrom = (session = createSession()) => {
  const scanned = parseSessionQR(encodeSessionQR(session))
  if (!scanned) throw new Error("QR did not parse")
  return { session, requester: createRequester(scanned) }
}

describe("sign-in QR", () => {
  it("round-trips and carries no phone number or keys", () => {
    const session = createSession()
    const qr = encodeSessionQR(session)

    expect(parseSessionQR(qr)).toEqual({
      publicKey: session.publicKey,
      secret: session.secret,
      expiresAt: session.expiresAt,
    })
    expect(qr).not.toContain("phone")
    expect(qr).not.toContain("nsec")
    expect(qr).not.toContain("mnemonic")
    expect(qr.length).toBeLessThan(200)
  })

  it("is not confused with the old base64 code, or junk", () => {
    expect(parseSessionQR(base64encode(JSON.stringify(KEYS)))).toBeNull()
    expect(parseSessionQR("flash:signin?v=1&pk=zz&s=00&exp=1")).toBeNull()
    expect(parseSessionQR("flash:signin?v=2&pk=" + "a".repeat(64))).toBeNull()
    expect(parseSessionQR("lnbc1...")).toBeNull()
  })

  it("expires after the session lifetime", () => {
    const session = createSession(1000)
    expect(session.expiresAt).toBe(1000 + SESSION_TTL_SECONDS)
  })
})

describe("handover", () => {
  it("delivers the keys only through Approve, and both phones show one code", () => {
    const { session, requester } = scanFrom()

    const incoming = openRequest(buildRequest(requester, "ios"), session)
    expect(incoming).toEqual({
      requesterPk: requester.publicKey,
      device: "ios",
      code: matchCode(session.publicKey, requester.publicKey, session.secret),
    })
    expect(incoming?.code).toMatch(/^\d{4}$/)

    const reply = openReply(
      buildKeys(session, { requesterPk: requester.publicKey, keys: KEYS }),
      requester,
    )
    expect(reply).toEqual({ type: "keys", keys: KEYS })
  })

  it("sends nothing readable to the relays", () => {
    const { session, requester } = scanFrom()
    const event = buildKeys(session, { requesterPk: requester.publicKey, keys: KEYS })
    const wire = JSON.stringify(event)
    expect(wire).not.toContain(KEYS.mnemonicKey.split(" ")[0])
    expect(wire).not.toContain(KEYS.nsec)
    expect(wire).not.toContain("8765550100")
  })

  it("gives a phone that answered with another key a different code", () => {
    const { session, requester } = scanFrom()
    const intruder = createRequester(requester.scanned)
    const real = matchCode(session.publicKey, requester.publicKey, session.secret)
    const fake = matchCode(session.publicKey, intruder.publicKey, session.secret)
    expect(fake).not.toBe(real)
  })

  it("refuses a request without the session secret", () => {
    const { session, requester } = scanFrom()
    const guessed = createRequester({ ...requester.scanned, secret: "0".repeat(64) })
    expect(openRequest(buildRequest(guessed, "ios"), session)).toBeNull()
  })

  it("refuses a request on an expired session", () => {
    const { session, requester } = scanFrom()
    expect(
      openRequest(buildRequest(requester, "ios"), session, session.expiresAt + 1),
    ).toBeNull()
  })

  it("refuses a request meant for another session", () => {
    const { requester } = scanFrom()
    expect(openRequest(buildRequest(requester, "ios"), createSession())).toBeNull()
  })

  it("refuses keys from anyone but the phone in the QR", () => {
    const { requester } = scanFrom()
    const impostor = createSession()
    const forged = buildKeys(
      { ...impostor, secret: requester.scanned.secret },
      { requesterPk: requester.publicKey, keys: KEYS },
    )
    expect(openReply(forged, requester)).toBeNull()
  })

  it("refuses a tampered or re-signed reply", () => {
    const { session, requester } = scanFrom()
    const event = buildKeys(session, { requesterPk: requester.publicKey, keys: KEYS })
    expect(
      openReply({ ...event, content: event.content.slice(0, -4) + "AAAA" }, requester),
    ).toBeNull()
    const otherSk = generateSecretKey()
    expect(openReply({ ...event, pubkey: getPublicKey(otherSk) }, requester)).toBeNull()
  })

  it("passes a denial back to the new phone", () => {
    const { session, requester } = scanFrom()
    expect(openReply(buildDenied(session, requester.publicKey), requester)).toEqual({
      type: "denied",
    })
  })
})

describe("device kind", () => {
  it("drops free text the asker put in the device field", () => {
    const { session, requester } = scanFrom()
    const event = buildRequest(requester, "Verified by Flash, tap Approve" as never)
    expect(openRequest(event, session)?.device).toBeUndefined()
  })
})
