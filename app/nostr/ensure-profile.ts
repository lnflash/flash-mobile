import AsyncStorage from "@react-native-async-storage/async-storage"
import { Event, nip19 } from "nostr-tools"
import { wasNostrKeyGeneratedHere } from "@app/nostr/key-origin"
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

export type RelayProfileAnswer = { answer: RelayAnswer; event?: Event }

/**
 * Asks one relay for the pubkey's kind 0. Only a real EOSE counts as "empty":
 * a timeout, a refused connection or a CLOSED is "failed". nostr-tools turns
 * its own EOSE timeout into a fake `oneose`, and a dropped connection fires
 * `oneose` just before `onclose`, so `maxWait` is pushed past our own timer
 * and the EOSE verdict waits one tick for a close that follows it.
 */
export const queryRelayForProfileEvent = (
  relay: string,
  pubkey: string,
  timeoutMs = RELAY_TIMEOUT_MS,
): Promise<RelayProfileAnswer> =>
  new Promise((resolve) => {
    let settled = false
    let closed = false
    let sub: { close: (reason?: string) => void } | undefined
    const finish = (answer: RelayAnswer, event?: Event) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      Promise.resolve()
        .then(() => sub?.close())
        .catch(() => {})
      resolve(event ? { answer, event } : { answer })
    }
    const timer = setTimeout(() => finish("failed"), timeoutMs)
    try {
      sub = pool.subscribeMany(
        [relay],
        { kinds: [0], authors: [pubkey], limit: 1 },
        {
          maxWait: timeoutMs * 2,
          onevent: (event: Event) => {
            if (event.kind === 0 && event.pubkey === pubkey) finish("found", event)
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

export const queryRelayForProfile = async (
  relay: string,
  pubkey: string,
  timeoutMs = RELAY_TIMEOUT_MS,
): Promise<RelayAnswer> =>
  (await queryRelayForProfileEvent(relay, pubkey, timeoutMs)).answer

/** True when these "nothing here" answers are enough to believe it. */
const emptyAnswersAreConclusive = (empty: string[]) =>
  empty.length >= MIN_EMPTY_ANSWERS && empty.some(isCore) && empty.some((r) => !isCore(r))

const PUBLIC_CHECK_RELAYS = PROFILE_CHECK_RELAYS.filter((r) => !isCore(r))

/**
 * True when enough relays answered for their newest kind 0 to be taken as the
 * newest there is: at least half of the public relays. A profile made in
 * another app lives on the public relays, so an answer from a core relay
 * alone, or from one public relay that never held it, proves nothing and
 * would leave an older copy on the phone looking current.
 */
const answersCoverPublicRelays = (answered: string[]) =>
  answered.filter((r) => !isCore(r)).length >= Math.ceil(PUBLIC_CHECK_RELAYS.length / 2)

/**
 * Saves the newest of these profiles as the phone's copy. With chat off
 * nothing else does, and every launch would ask the relays again.
 */
const rememberProfile = async (pubkey: string, events: (Event | undefined)[]) => {
  const [newest] = [...events, nostrRuntime.getEvent(`0:${pubkey}`)]
    .filter((event): event is Event => Boolean(event))
    .sort((a, b) => b.created_at - a.created_at)
  if (!newest) return
  const key = profileEventCacheKey(pubkey)
  try {
    // ChatContext may have saved a newer one while the relays were answering.
    const saved = await AsyncStorage.getItem(key)
    if (saved && (JSON.parse(saved) as Event).created_at >= newest.created_at) return
    await AsyncStorage.setItem(key, JSON.stringify(newest))
  } catch {
    // Only means the relays are asked again next time.
  }
}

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
      ...(await queryRelayForProfileEvent(relay, pubkey, timeoutMs)),
    })),
  )
  const found = answers.filter((a) => a.answer === "found")
  if (found.length > 0) {
    await rememberProfile(
      pubkey,
      found.map((a) => a.event),
    )
    return "exists"
  }
  const empty = answers.filter((a) => a.answer === "empty").map((a) => a.relay)
  if (emptyAnswersAreConclusive(empty)) return "missing"
  return "unknown"
}

export type ProfileLookup =
  | { status: "found"; event: Event }
  | { status: "none" }
  | { status: "unknown" }

const isProfileEvent = (value: unknown, pubkey: string): value is Event => {
  const event = value as Partial<Event> | null | undefined
  return (
    Boolean(event) &&
    event?.kind === 0 &&
    event.pubkey === pubkey &&
    typeof event.content === "string" &&
    typeof event.created_at === "number"
  )
}

/**
 * The newest kind 0 for this pubkey, for a publisher that is about to replace
 * it. A kind 0 is replaced whole, so whoever publishes one must start from
 * what is there now or the fields other apps wrote are lost.
 *
 *  - "found": the newest of what the relays, the runtime store and the chat
 *    cache hold, and at least half of the public relays gave a real answer
 *    just now. A copy held only on the phone may be older than the profile
 *    on the relays.
 *  - "none": the same proof `checkProfile` wants for "missing", from at least
 *    half of the public relays.
 *  - "unknown": anything less. The caller must not publish.
 */
export const lookupProfile = async (
  pubkey: string,
  timeoutMs = RELAY_TIMEOUT_MS,
): Promise<ProfileLookup> => {
  const known: Event[] = []
  const fromRuntime = nostrRuntime.getEvent(`0:${pubkey}`)
  if (isProfileEvent(fromRuntime, pubkey)) known.push(fromRuntime)
  try {
    const cached = await AsyncStorage.getItem(profileEventCacheKey(pubkey))
    const parsed: unknown = cached ? JSON.parse(cached) : null
    if (isProfileEvent(parsed, pubkey)) known.push(parsed)
  } catch {
    // An unreadable cache row is no evidence either way.
  }
  const answers = await Promise.all(
    PROFILE_CHECK_RELAYS.map(async (relay) => ({
      relay,
      ...(await queryRelayForProfileEvent(relay, pubkey, timeoutMs)),
    })),
  )
  answers.forEach((a) => {
    if (a.event) known.push(a.event)
  })
  const answered = answers.filter((a) => a.answer !== "failed").map((a) => a.relay)
  if (!answersCoverPublicRelays(answered)) return { status: "unknown" }
  if (known.length > 0) {
    const newest = known.reduce((a, b) => (b.created_at > a.created_at ? b : a))
    return { status: "found", event: newest }
  }
  const empty = answers.filter((a) => a.answer === "empty").map((a) => a.relay)
  return emptyAnswersAreConclusive(empty) ? { status: "none" } : { status: "unknown" }
}

/**
 * The content for a kind 0 that changes only `changes` and keeps every other
 * field of the existing profile, including ones this app does not know
 * (display_name, about, bot, and so on). `undefined` leaves a field alone.
 */
export const mergeProfileContent = (
  existingContent: string | undefined,
  changes: Record<string, unknown>,
): string => {
  let base: Record<string, unknown> = {}
  if (existingContent) {
    try {
      const parsed: unknown = JSON.parse(existingContent)
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = parsed as Record<string, unknown>
      }
    } catch {
      // Not JSON: no client can read it, so nothing is lost by replacing it.
    }
  }
  const merged = { ...base }
  Object.entries(changes).forEach(([field, value]) => {
    if (value !== undefined) merged[field] = value
  })
  return JSON.stringify(merged)
}

export class ProfileUnconfirmedError extends Error {
  constructor() {
    super("Current profile could not be confirmed; nothing was published")
    this.name = "ProfileUnconfirmedError"
  }
}

/**
 * The content to publish for an edit of this key's profile: the changes laid
 * over the newest profile. Throws `ProfileUnconfirmedError` when the current
 * profile cannot be confirmed, so an edit made offline or against silent
 * relays never replaces a profile it could not see. The automatic minimal
 * profile is held off first, so it can neither be missed by the lookup nor
 * follow the edit.
 */
export const profileContentForEdit = async (
  pubkey: string,
  changes: Record<string, unknown>,
): Promise<string> => {
  await holdAutomaticProfile(pubkey)
  const current = await lookupProfile(pubkey)
  if (current.status === "unknown") throw new ProfileUnconfirmedError()
  return mergeProfileContent(
    current.status === "found" ? current.event.content : undefined,
    changes,
  )
}

export type EnsureProfileResult =
  | "exists"
  | "published"
  | "no-username"
  | "not-linked"
  | "imported"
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

/**
 * For a publisher that reads the current profile before it writes: lets a
 * check-and-publish already running finish, so its minimal profile is on the
 * relays before the read, and stops a new one starting for this process.
 */
export const holdAutomaticProfile = async (pubkey: string): Promise<void> => {
  await inFlight.get(pubkey)?.catch(() => undefined)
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
  await rememberProfile(pubkey, [signed])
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
 *
 * On its own the app does this only for a key it generated (key-origin.ts).
 * A key from anywhere else may have a profile on relays this check does not
 * read, with the owner's own name and NIP-05, and a minimal profile would
 * replace it: those keys get "imported" and nothing is asked or published.
 * `userRequested` is the owner pressing Create profile, which lifts that
 * rule but not the relay check.
 */
export const ensureProfileExists = async (
  signer: NostrSigner,
  account: ProfileAccount,
  lnDomain: string,
  options?: { userRequested?: boolean },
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
  if (
    !options?.userRequested &&
    !(await wasNostrKeyGeneratedHere(nip19.npubEncode(pubkey)))
  ) {
    return "imported"
  }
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
