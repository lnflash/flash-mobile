/**
 * Sign-in handover: moving a signed-in account's wallet keys to a new phone
 * without putting them in the QR code.
 *
 * The old phone (the one already signed in) shows a QR code holding only a
 * one-time public key, a random session secret and an expiry. Nothing in it
 * unlocks anything on its own.
 *
 *   1. The new phone scans it, makes its own one-time key, and sends a
 *      `request` (NIP-44 encrypted to the old phone's one-time key, carrying
 *      the session secret) over Nostr relays as an ephemeral event.
 *   2. The old phone checks the secret and shows "Sign in on a new phone?"
 *      with a match code derived from both one-time keys and the secret. The
 *      new phone shows the same code. A different code means someone else
 *      answered first (for instance from a photo of the QR).
 *   3. Only after the user taps Approve does the old phone send `keys`
 *      (phone number, Bitcoin wallet phrase, chat key), encrypted to the new
 *      phone's one-time key. Deny sends `denied`.
 *
 * A second request on one session ends the session: two phones answering the
 * same code means the code was seen by someone else. Sessions last
 * `SESSION_TTL_SECONDS`. The SMS code step on the new phone is unchanged, so
 * the custodial account still needs the phone number's owner.
 *
 * This file is pure (no network, no storage) so it can be tested directly.
 */
import {
  Event,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip44,
  verifyEvent,
} from "nostr-tools"
import { bytesToHex, equalBytes, hexToBytes } from "@noble/curves/abstract/utils"
// @noble/hashes comes in through @noble/curves, as cashu-card-owner.ts takes it.
// eslint-disable-next-line import/no-extraneous-dependencies
import { sha256 } from "@noble/hashes/sha256"
// eslint-disable-next-line import/no-extraneous-dependencies
import { randomBytes, utf8ToBytes } from "@noble/hashes/utils"

/** Ephemeral range (20000-29999): relays forward these and don't store them. */
export const HANDOVER_KIND = 21737
export const SESSION_TTL_SECONDS = 120
export const QR_PREFIX = "flash:signin?"
const PROTOCOL_VERSION = "1"
/** How far an event's clock may be from ours, for phones with a skewed clock. */
export const CLOCK_SKEW_SECONDS = 300
/**
 * How long after the code expires an answered request can still be approved.
 * The code bounds when a phone may answer, not how long the user may take to
 * compare the match codes. The new phone waits the same time.
 */
export const APPROVAL_GRACE_SECONDS = 60

/** The device kinds a request may name. Free text would let the asker write the prompt. */
export type DeviceKind = "ios" | "android"

export type HandoverSession = {
  secretKey: Uint8Array
  publicKey: string
  /** 32 random bytes as hex; proves a request came from someone who saw the QR. */
  secret: string
  expiresAt: number
}

export type ScannedHandover = {
  publicKey: string
  secret: string
  expiresAt: number
}

export type HandoverKeys = {
  phone: string
  mnemonicKey?: string
  nsec?: string
}

type RequestMessage = { type: "request"; secret: string; device?: DeviceKind }
type KeysMessage = { type: "keys"; secret: string } & HandoverKeys
type DeniedMessage = { type: "denied"; secret: string }
type Message = RequestMessage | KeysMessage | DeniedMessage

const HEX_64 = /^[0-9a-f]{64}$/

export const nowSeconds = () => Math.floor(Date.now() / 1000)

const randomHex = (bytes: number): string => bytesToHex(randomBytes(bytes))

export const createSession = (now: number = nowSeconds()): HandoverSession => {
  const secretKey = generateSecretKey()
  return {
    secretKey,
    publicKey: getPublicKey(secretKey),
    secret: randomHex(32),
    expiresAt: now + SESSION_TTL_SECONDS,
  }
}

/** Whether an answered request can still be approved (see APPROVAL_GRACE_SECONDS). */
export const canStillApprove = (
  s: { expiresAt: number },
  now: number = nowSeconds(),
): boolean => now < s.expiresAt + APPROVAL_GRACE_SECONDS

export const isExpired = (
  s: { expiresAt: number },
  now: number = nowSeconds(),
): boolean => now >= s.expiresAt

export const encodeSessionQR = (session: HandoverSession): string =>
  `${QR_PREFIX}v=${PROTOCOL_VERSION}&pk=${session.publicKey}&s=${session.secret}&exp=${session.expiresAt}`

/** The handover in a scanned QR, or `null` when it is not a handover code. */
export const parseSessionQR = (data: string): ScannedHandover | null => {
  if (!data.startsWith(QR_PREFIX)) return null
  const params = new Map<string, string>()
  for (const part of data.slice(QR_PREFIX.length).split("&")) {
    const eq = part.indexOf("=")
    if (eq > 0) params.set(part.slice(0, eq), part.slice(eq + 1))
  }
  const publicKey = params.get("pk") ?? ""
  const secret = params.get("s") ?? ""
  const expiresAt = Number(params.get("exp"))
  if (params.get("v") !== PROTOCOL_VERSION) return null
  if (!HEX_64.test(publicKey) || !HEX_64.test(secret)) return null
  if (!Number.isInteger(expiresAt) || expiresAt <= 0) return null
  return { publicKey, secret, expiresAt }
}

/** Equal-time compare of two hex secrets, so one can't be found byte by byte. */
const sameSecret = (a: string, b: string): boolean =>
  HEX_64.test(a) && HEX_64.test(b) && equalBytes(hexToBytes(a), hexToBytes(b))

/**
 * The 4-digit code both phones show. Bound to both one-time keys and the
 * session secret, so a phone that answered with a different key shows a
 * different code.
 */
export const matchCode = (oldPk: string, newPk: string, secret: string): string => {
  const digest = sha256(utf8ToBytes(`flash-signin:${oldPk}:${newPk}:${secret}`))
  const n = digest[0] * 2 ** 24 + digest[1] * 2 ** 16 + digest[2] * 2 ** 8 + digest[3]
  return String(n % 10000).padStart(4, "0")
}

const seal = (
  message: Message,
  { senderSk, recipientPk }: { senderSk: Uint8Array; recipientPk: string },
  now: number,
): Event =>
  finalizeEvent(
    {
      kind: HANDOVER_KIND,
      // eslint-disable-next-line camelcase
      created_at: now,
      tags: [["p", recipientPk]],
      content: nip44.encrypt(
        JSON.stringify(message),
        nip44.getConversationKey(senderSk, recipientPk),
      ),
    },
    senderSk,
  )

const open = (event: Event, recipientSk: Uint8Array, now: number): Message | null => {
  try {
    if (event.kind !== HANDOVER_KIND) return null
    if (!verifyEvent(event)) return null
    if (Math.abs(event.created_at - now) > CLOCK_SKEW_SECONDS + SESSION_TTL_SECONDS) {
      return null
    }
    const recipientPk = getPublicKey(recipientSk)
    if (!event.tags.some((t) => t[0] === "p" && t[1] === recipientPk)) return null
    const plain = nip44.decrypt(
      event.content,
      nip44.getConversationKey(recipientSk, event.pubkey),
    )
    const message = JSON.parse(plain)
    if (
      !message ||
      typeof message.type !== "string" ||
      typeof message.secret !== "string"
    ) {
      return null
    }
    return message as Message
  } catch {
    return null
  }
}

// ---- New phone ------------------------------------------------------------

export type Requester = {
  secretKey: Uint8Array
  publicKey: string
  scanned: ScannedHandover
}

export const createRequester = (scanned: ScannedHandover): Requester => {
  const secretKey = generateSecretKey()
  return { secretKey, publicKey: getPublicKey(secretKey), scanned }
}

export const buildRequest = (
  requester: Requester,
  device: DeviceKind | undefined,
  now: number = nowSeconds(),
): Event =>
  seal(
    { type: "request", secret: requester.scanned.secret, device },
    { senderSk: requester.secretKey, recipientPk: requester.scanned.publicKey },
    now,
  )

export type ReplyResult = { type: "keys"; keys: HandoverKeys } | { type: "denied" } | null

/** The old phone's answer, or `null` for anything that isn't one. */
export const openReply = (
  event: Event,
  requester: Requester,
  now: number = nowSeconds(),
): ReplyResult => {
  if (event.pubkey !== requester.scanned.publicKey) return null
  const message = open(event, requester.secretKey, now)
  if (!message || !sameSecret(message.secret, requester.scanned.secret)) return null
  if (message.type === "denied") return { type: "denied" }
  if (message.type !== "keys" || typeof message.phone !== "string" || !message.phone) {
    return null
  }
  return {
    type: "keys",
    keys: {
      phone: message.phone,
      mnemonicKey:
        typeof message.mnemonicKey === "string" ? message.mnemonicKey : undefined,
      nsec: typeof message.nsec === "string" ? message.nsec : undefined,
    },
  }
}

// ---- Old phone ------------------------------------------------------------

export type IncomingRequest = {
  requesterPk: string
  device?: DeviceKind
  code: string
}

/** A new phone's request on this session, or `null` for anything that isn't one. */
export const openRequest = (
  event: Event,
  session: HandoverSession,
  now: number = nowSeconds(),
): IncomingRequest | null => {
  if (isExpired(session, now)) return null
  const message = open(event, session.secretKey, now)
  if (!message || message.type !== "request") return null
  if (!sameSecret(message.secret, session.secret)) return null
  return {
    requesterPk: event.pubkey,
    device:
      message.device === "ios" || message.device === "android"
        ? message.device
        : undefined,
    code: matchCode(session.publicKey, event.pubkey, session.secret),
  }
}

export const buildKeys = (
  session: HandoverSession,
  { requesterPk, keys }: { requesterPk: string; keys: HandoverKeys },
  now: number = nowSeconds(),
): Event =>
  seal(
    {
      type: "keys",
      secret: session.secret,
      phone: keys.phone,
      mnemonicKey: keys.mnemonicKey || undefined,
      nsec: keys.nsec || undefined,
    },
    { senderSk: session.secretKey, recipientPk: requesterPk },
    now,
  )

export const buildDenied = (
  session: HandoverSession,
  requesterPk: string,
  now: number = nowSeconds(),
): Event =>
  seal(
    { type: "denied", secret: session.secret },
    { senderSk: session.secretKey, recipientPk: requesterPk },
    now,
  )
