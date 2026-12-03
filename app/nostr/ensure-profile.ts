import AsyncStorage from "@react-native-async-storage/async-storage"
import { Event, nip19 } from "nostr-tools"
import { npubLinkState } from "@app/nostr/npub-link"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"
import type { NostrSigner } from "@app/nostr/signer"
import { pool } from "@app/utils/nostr/pool"
import {
  getPublishingRelays,
  publishEventToRelays,
} from "@app/utils/nostr/publish-helpers"

/** Where ChatContext caches the last kind 0 it saw (`profileEventCacheKey` there). */
export const profileEventCacheKey = (pubkey: string): string =>
  `user_profile_event:${pubkey}`

const CORE_RELAYS = ["wss://relay.flashapp.me", "wss://relay.islandbitcoin.com"]

/** Every relay a profile is published to, plus nos.lol, which mirrors widely. */
export const PROFILE_CHECK_RELAYS = Array.from(
  new Set([...getPublishingRelays("profile"), "wss://nos.lol"]),
)

/** Relays that must answer "nothing here" before a missing profile is believed. */
export const MIN_EMPTY_ANSWERS = 2

const isCore = (relay: string) => CORE_RELAYS.includes(relay)

const RELAY_TIMEOUT_MS = 6000

export type RelayAnswer = "found" | "empty" | "failed"

/**
 * Asks one relay for the pubkey's kind 0. Only a real EOSE counts as "empty":
 * a timeout, a refused connection or a CLOSED is "failed". nostr-tools turns
 * its own EOSE timeout into a fake `oneose`, and a dropped connection fires
 * `oneose` just before `onclose`, so `maxWait` is pushed past our own timer
 * and the EOSE verdict waits one tick for a close that follows it.
 */
export const queryRelayForProfile = (
  relay: string,
  pubkey: string,
  timeoutMs = RELAY_TIMEOUT_MS,
): Promise<RelayAnswer> =>
  new Promise((resolve) => {
    let settled = false
    let closed = false
    let sub: { close: (reason?: string) => void } | undefined
    const finish = (answer: RelayAnswer) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      Promise.resolve()
        .then(() => sub?.close())
        .catch(() => {})
      resolve(answer)
    }
    const timer = setTimeout(() => finish("failed"), timeoutMs)
    try {
      sub = pool.subscribeMany(
        [relay],
        { kinds: [0], authors: [pubkey], limit: 1 },
        {
          maxWait: timeoutMs * 2,
          onevent: (event: Event) => {
            if (event.kind === 0 && event.pubkey === pubkey) finish("found")
          },
          oneose: () => {
            setTimeout(() => finish(closed ? "failed" : "empty"), 0)
          },
          onclose: () => {
            closed = true
            setTimeout(() => finish("failed"), 0)
          },
        },
      )
    } catch {
      finish("failed")
    }
  })

export type ProfileCheck = "exists" | "missing" | "unknown"

/**
 * "missing" only when no cache holds a kind 0, no relay returns one, at least
 * `MIN_EMPTY_ANSWERS` relays sent a real EOSE, and both a core relay and a
 * public one are among them. The public answer matters for keys made outside
 * Flash (an imported nsec): their profile lives on public relays only, and two
 * empty core relays say nothing about it. Anything less is "unknown": the
 * caller must not publish.
 */
export const checkProfile = async (
  pubkey: string,
  timeoutMs = RELAY_TIMEOUT_MS,
): Promise<ProfileCheck> => {
  if (nostrRuntime.getEvent(`0:${pubkey}`)) return "exists"
  try {
    if (await AsyncStorage.getItem(profileEventCacheKey(pubkey))) return "exists"
  } catch {
    return "unknown"
  }
  const answers = await Promise.all(
    PROFILE_CHECK_RELAYS.map(async (relay) => ({
      relay,
      answer: await queryRelayForProfile(relay, pubkey, timeoutMs),
    })),
  )
  if (answers.some((a) => a.answer === "found")) return "exists"
  const empty = answers.filter((a) => a.answer === "empty").map((a) => a.relay)
  if (
    empty.length >= MIN_EMPTY_ANSWERS &&
    empty.some(isCore) &&
    empty.some((r) => !isCore(r))
  ) {
    return "missing"
  }
  return "unknown"
}

export type EnsureProfileResult =
  | "exists"
  | "published"
  | "no-username"
  | "not-linked"
  | "unverified"
  | "failed"

export type ProfileAccount = { username?: string | null; npub?: string | null }

// Pubkeys seen with a profile in this app process; never queried again.
const knownProfiles = new Set<string>()
// One check-and-publish per pubkey at a time: the ensurer, the name screen and
// the settings button can all ask at once.
const inFlight = new Map<string, Promise<EnsureProfileResult>>()

/**
 * Every other kind 0 publisher calls this before it publishes, so a check
 * still running here cannot follow it with a minimal profile that, being
 * newer, would replace the one the user just saved.
 */
export const markProfileKnown = (pubkey: string) => {
  knownProfiles.add(pubkey)
}

/** Test hook: forget what this process has learned. */
export const resetEnsureProfileState = () => {
  knownProfiles.clear()
  inFlight.clear()
}

export const minimalProfile = (username: string, lnDomain: string) => ({
  name: username,
  username,
  // Nostr profile field name, read by other clients; must stay snake_case.
  // eslint-disable-next-line camelcase
  flash_username: username,
  lud16: `${username}@${lnDomain}`,
  nip05: `${username}@${lnDomain}`,
})

const checkAndPublish = async (
  signer: NostrSigner,
  pubkey: string,
  profile: ReturnType<typeof minimalProfile>,
): Promise<EnsureProfileResult> => {
  const check = await checkProfile(pubkey)
  if (check === "exists") {
    knownProfiles.add(pubkey)
    return "exists"
  }
  if (check === "unknown") return "unverified"
  // Another publisher (profile edit, a new key) may have run during the check.
  if (knownProfiles.has(pubkey) || nostrRuntime.getEvent(`0:${pubkey}`)) return "exists"

  const signed = await signer.signEvent({
    kind: 0,
    content: JSON.stringify(profile),
    tags: [],
    // Nostr wire format.
    // eslint-disable-next-line camelcase
    created_at: Math.floor(Date.now() / 1000),
  })
  if (knownProfiles.has(pubkey)) return "exists"
  const result = await publishEventToRelays(
    pool,
    signed,
    getPublishingRelays("profile"),
    "Minimal profile (kind-0)",
  )
  if (!result.successfulRelays.some(isCore)) return "failed"
  knownProfiles.add(pubkey)
  return "published"
}

/**
 * Publishes a minimal kind 0 (name, username, Lightning address, nip05) for
 * the signer's key, but only when none exists anywhere we can see. It never
 * overwrites: an unreachable relay set means "try again next session".
 *
 * `account.npub` must be the npub the backend has on this account right now.
 * The key is used only when it is `linked`, so a mismatched key or one owned
 * by another account on this phone is never given this account's name. After
 * a relink the caller passes the npub it just registered.
 */
export const ensureProfileExists = async (
  signer: NostrSigner,
  account: ProfileAccount,
  lnDomain: string,
): Promise<EnsureProfileResult> => {
  const username = account.username?.trim()
  if (!username) return "no-username"
  let pubkey: string
  try {
    pubkey = await signer.getPublicKey()
  } catch (e) {
    console.warn("[ensureProfileExists] key unreadable:", e)
    return "failed"
  }
  if (npubLinkState(nip19.npubEncode(pubkey), account.npub) !== "linked") {
    return "not-linked"
  }
  if (knownProfiles.has(pubkey)) return "exists"
  const running = inFlight.get(pubkey)
  if (running) return running

  const run = checkAndPublish(signer, pubkey, minimalProfile(username, lnDomain))
    .catch((e) => {
      console.warn("[ensureProfileExists] failed:", e)
      return "failed" as const
    })
    .finally(() => inFlight.delete(pubkey))
  inFlight.set(pubkey, run)
  return run
}
