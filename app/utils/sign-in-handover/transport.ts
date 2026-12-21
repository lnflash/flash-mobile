import { Event, SimplePool } from "nostr-tools"
import {
  CLOCK_SKEW_SECONDS,
  HANDOVER_KIND,
  nowSeconds,
  SESSION_TTL_SECONDS,
} from "./protocol"

/**
 * Relays the handover runs over. Both phones use the same fixed list, so the
 * QR code doesn't need to name any. Messages are ephemeral events: relays pass
 * them to whoever is listening and don't keep them. They are NIP-44
 * encrypted to one-time keys, so a relay sees only ciphertext between two keys
 * that are used once and never again.
 */
export const HANDOVER_RELAYS = [
  "wss://relay.flashapp.me",
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.primal.net",
]

const PUBLISH_TIMEOUT_MS = 8000

// A pool of its own, so a handover never shares sockets or subscriptions with
// chat, and closing it can't drop a chat subscription.
let pool: SimplePool | null = null
const getPool = () => {
  if (!pool) pool = new SimplePool({ enablePing: true })
  return pool
}

/** Listens for handover events addressed to `publicKey`. Returns a closer. */
export const listenForHandover = (
  publicKey: string,
  onEvent: (event: Event) => void,
): (() => void) => {
  const sub = getPool().subscribeMany(
    HANDOVER_RELAYS,
    {
      "kinds": [HANDOVER_KIND],
      "#p": [publicKey],
      // Wide enough for a sender whose clock is behind ours; `open()` in
      // protocol.ts checks each event's age itself.
      "since": nowSeconds() - CLOCK_SKEW_SECONDS - SESSION_TTL_SECONDS,
    },
    { onevent: onEvent },
  )
  return () => sub.close()
}

/** Publishes to every relay; resolves `true` once at least one accepted. */
export const publishHandover = (event: Event): Promise<boolean> =>
  new Promise((resolve) => {
    const attempts = getPool().publish(HANDOVER_RELAYS, event)
    let pending = attempts.length
    let done = false
    const timer = setTimeout(() => finish(false), PUBLISH_TIMEOUT_MS)
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(ok)
    }
    if (pending === 0) finish(false)
    const failed = () => {
      pending -= 1
      if (pending === 0) finish(false)
    }
    attempts.forEach((p) =>
      p.then(
        // nostr-tools resolves, not rejects, when it can't connect to a relay.
        (reason) =>
          typeof reason === "string" && reason.startsWith("connection failure")
            ? failed()
            : finish(true),
        failed,
      ),
    )
  })
