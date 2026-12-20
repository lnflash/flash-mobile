import { getContactsFromEvent } from "@app/screens/chat/utils"
import AsyncStorage from "@react-native-async-storage/async-storage"
import {
  UnsignedEvent,
  finalizeEvent,
  generateSecretKey,
  getEventHash,
  Event,
  nip19,
  nip44,
  Filter,
  SimplePool,
} from "nostr-tools"
import { SubCloser } from "nostr-tools/abstract-pool"
import { AbstractRelay } from "nostr-tools/abstract-relay"

import * as Keychain from "react-native-keychain"
import { pool } from "./nostr/pool"
import type { NostrSigner } from "@app/nostr/signer/types"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"

export type RelayDeliveryResult = {
  url: string
  status: "accepted" | "relay_error" | "timeout" | "connection_error"
  error?: string
}

export const publicRelays = [
  "wss://relay.damus.io",
  "wss://relay.primal.net",
  "wss://relay.snort.social",
  "wss://nos.lol",
]

/** Where a direct message goes when the recipient has published no inbox relays. */
export const DEFAULT_DM_RELAYS = [
  "wss://relay.flashapp.me",
  "wss://relay.damus.io",
  "wss://nostr.oxtr.dev",
]

/** Relays the inbox read before it had a list of its own; still listened on. */
const EARLIER_INBOX_RELAYS = [
  "wss://relay.damus.io",
  "wss://relay.primal.net",
  "wss://relay.snort.social",
]

/** The inbox relays this app advertises for its users (kind 10050). */
const ADVERTISED_DM_RELAYS = [
  "wss://relay.flashapp.me",
  "wss://relay.damus.io",
  "wss://relay.primal.net",
]

/**
 * Every relay a direct message for this user can land on: the ones we
 * advertise, the ones Flash sends to by default, and the environment's own
 * relay. The inbox has to listen on all of them, or messages go missing.
 */
export const getDmInboxRelays = (instanceRelayUrl?: string) =>
  Array.from(
    new Set(
      [
        instanceRelayUrl,
        ...ADVERTISED_DM_RELAYS,
        ...DEFAULT_DM_RELAYS,
        ...EARLIER_INBOX_RELAYS,
      ].filter((url): url is string => Boolean(url)),
    ),
  )

/** At most this many of a user's own inbox relays are added to the fixed set. */
const MAX_OWN_INBOX_RELAYS = 5

/**
 * The relays a user's own kind-10050 event names that `known` does not cover.
 * Other apps deliver to those, so a key brought in from elsewhere needs them.
 */
export const extraInboxRelays = (relayListEvent: Event, known: string[]): string[] => {
  const covered = new Set(known.map((url) => safeNormalizeURL(url)))
  const extra: string[] = []
  relayListEvent.tags.forEach((tag) => {
    if (tag[0] !== "relay" || typeof tag[1] !== "string") return
    if (!tag[1].startsWith("wss://")) return
    const url = safeNormalizeURL(tag[1])
    if (!url || covered.has(url)) return
    covered.add(url)
    extra.push(url)
  })
  return extra.slice(0, MAX_OWN_INBOX_RELAYS)
}

const safeNormalizeURL = (url: string) => {
  try {
    return normalizeURL(url)
  } catch {
    return ""
  }
}

const KEYCHAIN_NOSTRCREDS_KEY = "nostr_creds_key"

const now = () => Math.round(Date.now() / 1000)
export type Rumor = UnsignedEvent & { id: string }

/**
 * How a message of the user's own stands with the relays, kept on the message
 * itself so it survives in the cache: "pending" while it is being sent,
 * "failed" when no relay took it. A delivered message carries no mark.
 */
export type SendState = "pending" | "failed"
type MarkedRumor = Rumor & { metadata?: { pending?: boolean; errors?: boolean } }

export const sendStateOf = (rumor: Rumor): SendState | undefined => {
  const metadata = (rumor as MarkedRumor).metadata
  if (metadata?.errors) return "failed"
  if (metadata?.pending) return "pending"
  return undefined
}

export const withSendState = (rumor: Rumor, state: SendState | undefined): Rumor => {
  const { metadata: _dropped, ...bare } = rumor as MarkedRumor
  if (!state) return bare
  return {
    ...bare,
    metadata: state === "failed" ? { errors: true } : { pending: true },
  } as Rumor
}
export type Group = { subject: string; participants: string[] }

export const createRumor = async (
  event: Partial<UnsignedEvent>,
  signer: NostrSigner,
): Promise<Rumor> => {
  const rumor = {
    created_at: now(),
    content: "",
    tags: [],
    ...event,
    pubkey: await signer.getPublicKey(),
  } as any

  rumor.id = getEventHash(rumor)

  return rumor as Rumor
}

export const createSeal = async (
  rumor: Rumor,
  signer: NostrSigner,
  recipientPublicKey: string,
): Promise<Event> => {
  const ciphertext = await signer.nip44.encrypt(recipientPublicKey, JSON.stringify(rumor))
  return signer.signEvent({
    kind: 13,
    content: ciphertext,
    created_at: now(),
    tags: [],
  })
}

export const createWrap = (event: Event, recipientPublicKey: string) => {
  const randomKey = generateSecretKey()
  const conversationKey = nip44.getConversationKey(randomKey, recipientPublicKey)
  const ciphertext = nip44.encrypt(JSON.stringify(event), conversationKey)
  return finalizeEvent(
    {
      kind: 1059,
      content: ciphertext,
      created_at: now(),
      tags: [["p", recipientPublicKey]],
    },
    randomKey,
  ) as Event
}

const isStringMatrix = (value: unknown): value is string[][] =>
  Array.isArray(value) &&
  value.every((tag) => Array.isArray(tag) && tag.every((v) => typeof v === "string"))

/**
 * Opens a gift wrap (NIP-59) and returns the message inside, or throws.
 *
 * Who sent it is decided by the seal alone. The seal only decrypts under the
 * key shared between us and `seal.pubkey`, so that pubkey is proven. The rumor
 * inside is unsigned and its `pubkey` is whatever the sender typed, so it must
 * equal the seal's (NIP-17), or anyone could write a message that shows as
 * coming from someone else. The id is recomputed for the same reason: a
 * sender-chosen id could collide with, and hide, a real message.
 */
export const getRumorFromWrap = async (
  wrapEvent: Event,
  signer: NostrSigner,
): Promise<Rumor> => {
  const sealString = await signer.nip44.decrypt(wrapEvent.pubkey, wrapEvent.content)
  const seal = JSON.parse(sealString) as Event
  if (seal?.kind !== 13 || typeof seal.pubkey !== "string") {
    throw new Error("Gift wrap does not hold a seal")
  }
  const rumorString = await signer.nip44.decrypt(seal.pubkey, seal.content)
  const rumor = JSON.parse(rumorString)
  if (
    !rumor ||
    typeof rumor.kind !== "number" ||
    typeof rumor.content !== "string" ||
    typeof rumor.created_at !== "number" ||
    !isStringMatrix(rumor.tags)
  ) {
    throw new Error("Malformed rumor")
  }
  if (rumor.pubkey !== seal.pubkey) {
    throw new Error("Rumor author does not match the seal")
  }
  return { ...rumor, id: getEventHash(rumor) }
}

export const fetchSecretFromLocalStorage = async () => {
  let credentials = await Keychain.getInternetCredentials(KEYCHAIN_NOSTRCREDS_KEY)
  return credentials ? credentials.password : null
}

export const convertRumorsToGroups = (rumors: Rumor[]) => {
  let groups: Map<string, Rumor[]> = new Map()
  rumors.forEach((rumor) => {
    // Filter out kind 7 reactions — only kind 14 messages belong in conversation groups
    if (rumor.kind !== 14) return
    let participants = rumor.tags.filter((t) => t[0] === "p").map((p) => p[1])
    let id = getGroupId([...participants, rumor.pubkey])
    groups.set(id, [...(groups.get(id) || []), rumor])
  })
  return groups
}

export const getGroupId = (participantsHex: string[]) => {
  const participantsSet = new Set(participantsHex)
  let participants = Array.from(participantsSet)
  participants.sort()
  let id = participants.join(",")
  return id
}

/** @deprecated Use getSigner() from @app/nostr/signer instead */
export const getSecretKey = async () => {
  let secretKeyString = await fetchSecretFromLocalStorage()
  if (!secretKeyString) {
    return null
  }
  let secret = nip19.decode(secretKeyString).data as Uint8Array
  return secret
}

export const fetchNostrUsers = (
  pubKeys: string[],
  handleProfileEvent: (event: Event, closer: SubCloser) => void,
) => {
  const closer = pool.subscribeMany(
    publicRelays,
    {
      kinds: [0],
      authors: pubKeys,
    },
    {
      onevent: (event: Event) => {
        handleProfileEvent(event, closer)
      },
      onclose: () => {
        closer.close()
      },
      oneose: () => {
        closer.close()
      },
    },
  )
  return closer
}

export const fetchPreferredRelays = async (pubKeys: string[]) => {
  let filter: Filter = {
    kinds: [10050],
    authors: pubKeys,
  }
  let relayEvents = await pool.querySync(publicRelays, filter)
  let relayMap = new Map<string, string[]>()
  relayEvents.forEach((event) => {
    relayMap.set(
      event.pubkey,
      event.tags.filter((t) => t[0] === "relay").map((t) => t[1]),
    )
  })
  return relayMap
}

export const sendNIP4Message = async (_message: string, _recipient: string) => {
  // TODO: implement NIP-04 via signer.nip04
}

export const setPreferredRelay = async (signer: NostrSigner) => {
  const pubKey = await signer.getPublicKey()
  const relayEvent: UnsignedEvent = {
    pubkey: pubKey,
    tags: ADVERTISED_DM_RELAYS.map((url) => ["relay", url]),
    created_at: now(),
    kind: 10050,
    content: "",
  }
  const finalEvent = await signer.signEvent(relayEvent)
  await Promise.allSettled(pool.publish(publicRelays, finalEvent))
  setTimeout(() => {
    pool.close(publicRelays)
  }, 5000)
}

const CONTACT_LIST_RELAYS = [
  "wss://relay.flashapp.me",
  "wss://relay.damus.io",
  "wss://relay.primal.net",
  "wss://nos.lol",
]

// Asked, never written to: purplepag.es indexes profiles and contact lists
// from across the network, so it knows of lists our own relays may not hold.
const CONTACT_LIST_LOOKUP_RELAYS = [...CONTACT_LIST_RELAYS, "wss://purplepag.es"]

/** How many relays must say "no list" before we believe there is none. */
const MIN_RELAYS_TO_CONFIRM_NO_LIST = 3
const CONTACT_LIST_LOOKUP_MS = 5000

/**
 * What the relays say about a key's contact list.
 *
 * - `found`: at least one relay holds a list; `event` is the newest.
 * - `none`: enough relays answered in full and none holds a list.
 * - `unknown`: too few relays answered to tell. This is NOT "none": a list
 *   may well exist, and publishing a fresh one would replace it for good.
 */
export type ContactListLookup =
  | { status: "found"; event: Event }
  | { status: "none" }
  | { status: "unknown" }

/** One relay's answer: its lists, and whether it finished answering. */
const askRelayForContactList = async (
  url: string,
  pubkey: string,
): Promise<{ answered: boolean; events: Event[] }> => {
  const events: Event[] = []
  try {
    const relay = await pool.ensureRelay(url, {
      connectionTimeout: CONTACT_LIST_LOOKUP_MS,
    })
    const answered = await new Promise<boolean>((resolve) => {
      // Our own deadline, deliberately shorter than the subscription's: the
      // library reports end-of-stored-events when ITS timer runs out too, and
      // a relay that merely went quiet must not count as "has no list".
      const live: { sub?: { close: () => void } } = {}
      const deadline = setTimeout(() => {
        live.sub?.close()
        resolve(false)
      }, CONTACT_LIST_LOOKUP_MS)
      live.sub = relay.subscribe([{ kinds: [3], authors: [pubkey] }], {
        eoseTimeout: CONTACT_LIST_LOOKUP_MS * 3,
        onevent: (event: Event) => {
          if (event.kind === 3 && event.pubkey === pubkey) events.push(event)
        },
        oneose: () => {
          clearTimeout(deadline)
          resolve(true)
          live.sub?.close()
        },
        onclose: () => {
          clearTimeout(deadline)
          resolve(false)
        },
      })
    })
    return { answered, events }
  } catch {
    return { answered: false, events }
  }
}

/**
 * Looks for a key's contact list on the relays. Never reports `none` on a
 * failed, partial or timed-out lookup; see ContactListLookup.
 */
export const lookupContactList = async (pubkey: string): Promise<ContactListLookup> => {
  const answers = await Promise.all(
    CONTACT_LIST_LOOKUP_RELAYS.map((url) => askRelayForContactList(url, pubkey)),
  )
  const newest = answers
    .flatMap((answer) => answer.events)
    .reduce<Event | undefined>(
      (latest, event) =>
        !latest || event.created_at > latest.created_at ? event : latest,
      undefined,
    )
  if (newest) return { status: "found", event: newest }

  const answeredCount = answers.filter((answer) => answer.answered).length
  return answeredCount >= MIN_RELAYS_TO_CONFIRM_NO_LIST
    ? { status: "none" }
    : { status: "unknown" }
}

/**
 * True when at least one relay took the event. nostr-tools resolves, not
 * rejects, with a "connection failure: ..." string for a relay it could not
 * reach, so a fulfilled promise alone proves nothing.
 */
const acceptedByAnyRelay = async (relays: string[], event: Event): Promise<boolean> => {
  const results = await Promise.allSettled(pool.publish(relays, event))
  return results.some(
    (result) =>
      result.status === "fulfilled" &&
      !String(result.value ?? "").startsWith("connection failure"),
  )
}

// Contact-list writes run one at a time: each reads the list, waits on the
// relays, then publishes the whole list, so two at once would each publish a
// list without the other's change.
let contactListWrites: Promise<unknown> = Promise.resolve()
const inContactListQueue = <T>(write: () => Promise<T>): Promise<T> => {
  const run = contactListWrites.then(write, write)
  contactListWrites = run.catch(() => undefined)
  return run
}
// The last list this app published per key. Relays may not echo it back
// before the next write starts, and that write must not start from less.
const lastWrittenContactList = new Map<string, Event>()

/** Test hook: forget the lists this process has written. */
export const resetContactListWrites = () => {
  lastWrittenContactList.clear()
  contactListWrites = Promise.resolve()
}

/** The newest of the caller's list, the relays' list and our last write. */
const newestContactList = (
  userPubkey: string,
  candidates: (Event | undefined)[],
): Event | undefined =>
  [...candidates, lastWrittenContactList.get(userPubkey)]
    .filter((event): event is Event => Boolean(event) && event?.pubkey === userPubkey)
    .reduce<Event | undefined>(
      (newest, event) =>
        !newest || event.created_at > newest.created_at ? event : newest,
      undefined,
    )

/**
 * Adds pubkeys to the user's contact list. Returns the list once it is
 * confirmed to hold all of them (accepted by a relay, or already complete),
 * and undefined when nothing could safely be done or no relay took the new
 * list; the caller may then try the same pubkeys again later.
 *
 * A contact list is replaced whole on every update, so publishing one that
 * lacks the user's existing contacts destroys them. The rules that follow
 * from that:
 *
 * - Nothing is published unless the relays answered clearly. An unreachable
 *   or silent relay set (lookupContactList `unknown`) publishes nothing,
 *   even when a list is loaded on this device: that copy may be out of date.
 * - The new list is always the newest known list plus the new contacts.
 *   "Newest known" is the later of the list this device has loaded and the
 *   one the relays hold, so contacts added from another app are kept.
 * - A list is never created from nothing unless the caller passes
 *   `createIfNone`, which only a deliberate user action should (never a
 *   background step such as a payment), and even then only after the relays
 *   have positively answered that none exists.
 *
 * The caller should put the returned event into its own state and cache: the
 * relays echo it back only if they accepted it.
 */
export const addToContactList = (args: {
  signer: NostrSigner
  hexPubKeysToAdd: readonly string[]
  contactsEvent?: Event
  createIfNone?: boolean
}): Promise<Event | undefined> => inContactListQueue(() => addToContactListNow(args))

const addToContactListNow = async ({
  signer,
  hexPubKeysToAdd,
  contactsEvent,
  createIfNone = false,
}: {
  signer: NostrSigner
  hexPubKeysToAdd: readonly string[]
  contactsEvent?: Event
  createIfNone?: boolean
}): Promise<Event | undefined> => {
  const userPubkey = await signer.getPublicKey()

  const lookup = await lookupContactList(userPubkey).catch(
    (): ContactListLookup => ({ status: "unknown" }),
  )
  if (lookup.status === "unknown") return undefined
  const onRelays = lookup.status === "found" ? lookup.event : undefined

  const base = newestContactList(userPubkey, [contactsEvent, onRelays])
  if (!base && !createIfNone) return undefined

  const existing = new Set(
    (base ? getContactsFromEvent(base) : []).map((p: NostrProfile) => p.pubkey),
  )
  const missing = [...new Set(hexPubKeysToAdd)].filter((pubkey) => !existing.has(pubkey))
  if (missing.length === 0) return base

  const newEvent: UnsignedEvent = {
    kind: 3,
    pubkey: userPubkey,
    content: base?.content || "",
    // eslint-disable-next-line camelcase
    created_at: Math.max(Math.floor(Date.now() / 1000), (base?.created_at ?? 0) + 1),
    // A copy: `base` may be the event held in React state.
    tags: [...(base?.tags ?? []), ...missing.map((pubkey) => ["p", pubkey])],
  }

  const finalNewEvent = await signer.signEvent(newEvent)
  // A list no relay took is not the user's list: the caller may try again.
  if (!(await acceptedByAnyRelay(CONTACT_LIST_RELAYS, finalNewEvent))) return undefined
  lastWrittenContactList.set(userPubkey, finalNewEvent)
  return finalNewEvent
}

/**
 * Removes pubkeys from the user's contact list, under the same rules as
 * addToContactList: nothing is published unless the relays answered clearly,
 * and the new list is the newest known list (this device's or the relays')
 * minus those contacts. Every other entry is kept exactly as it was, with
 * its relay hint and petname, in its place. Returns the list once it no
 * longer holds them, and undefined when nothing could safely be done or no
 * relay accepted the change.
 */
export const removeFromContactList = (args: {
  signer: NostrSigner
  hexPubKeysToRemove: readonly string[]
  contactsEvent?: Event
}): Promise<Event | undefined> => inContactListQueue(() => removeFromContactListNow(args))

const removeFromContactListNow = async ({
  signer,
  hexPubKeysToRemove,
  contactsEvent,
}: {
  signer: NostrSigner
  hexPubKeysToRemove: readonly string[]
  contactsEvent?: Event
}): Promise<Event | undefined> => {
  const userPubkey = await signer.getPublicKey()

  const lookup = await lookupContactList(userPubkey).catch(
    (): ContactListLookup => ({ status: "unknown" }),
  )
  if (lookup.status === "unknown") return undefined
  const onRelays = lookup.status === "found" ? lookup.event : undefined

  const base = newestContactList(userPubkey, [contactsEvent, onRelays])
  // No list anywhere: there is nothing to remove, and none is created.
  if (!base) return undefined

  const removing = new Set(hexPubKeysToRemove)
  const tags = base.tags.filter((tag) => !(tag[0] === "p" && removing.has(tag[1])))
  if (tags.length === base.tags.length) return base

  const newEvent: UnsignedEvent = {
    kind: 3,
    pubkey: userPubkey,
    content: base.content,
    // eslint-disable-next-line camelcase
    created_at: Math.max(Math.floor(Date.now() / 1000), base.created_at + 1),
    tags,
  }
  const finalNewEvent = await signer.signEvent(newEvent)
  if (!(await acceptedByAnyRelay(CONTACT_LIST_RELAYS, finalNewEvent))) return undefined
  lastWrittenContactList.set(userPubkey, finalNewEvent)
  return finalNewEvent
}

export async function sendNip17Message(
  recipients: string[],
  message: string,
  preferredRelaysMap: Map<string, string[]>,
  signer: NostrSigner,
  onSent?: (rumor: Rumor) => void,
  replyToId?: string,
  /** Told the message as soon as it exists, before any relay is asked. */
  onCreated?: (rumor: Rumor) => void,
  /**
   * A message made earlier that no relay took: it is wrapped and sent again
   * under its own id, so a recipient who did get it sees it once.
   */
  existingRumor?: Rumor,
): Promise<{
  outputs: { acceptedRelays: string[]; rejectedRelays: string[] }[]
  rumor: Rumor
  relayDetails: RelayDeliveryResult[]
}> {
  let p_tags = recipients.map((recipientId: string) => ["p", recipientId])
  if (replyToId) {
    p_tags = [...p_tags, ["e", replyToId, "", "reply"]]
  }
  let rumor = existingRumor
    ? withSendState(existingRumor, undefined)
    : await createRumor({ content: message, kind: 14, tags: p_tags }, signer)
  onCreated?.(rumor)
  let outputs: { acceptedRelays: string[]; rejectedRelays: string[] }[] = []
  const allRelayResults = new Map<string, RelayDeliveryResult>()
  await Promise.allSettled(
    recipients.map(async (recipientId: string) => {
      let recipientAcceptedRelays: string[] = []
      let recipientRelays = preferredRelaysMap.get(recipientId)
      recipientRelays = [...(recipientRelays || DEFAULT_DM_RELAYS)]
      let seal = await createSeal(rumor, signer, recipientId)
      let wrap = createWrap(seal, recipientId)
      const settled = await Promise.allSettled(
        customPublish(recipientRelays, wrap, (url: string) => {
          onSent?.(rumor)
          recipientAcceptedRelays.push(url)
        }),
      )

      settled.forEach((result, i) => {
        const url = normalizeURL(recipientRelays![i] ?? "")
        if (!url) return
        // customPublish immediately rejects duplicates — skip them
        if (result.status === "rejected" && String(result.reason) === "duplicate url")
          return
        // Don't overwrite a result we already have for this URL from another recipient
        if (allRelayResults.has(url)) {
          // Upgrade to accepted if this recipient got it accepted
          if (recipientAcceptedRelays.includes(url)) {
            allRelayResults.set(url, { url, status: "accepted" })
          }
          return
        }

        if (result.status === "rejected") {
          const errMsg = String(result.reason).replace(/^Error: /, "")
          const isTimeout = errMsg.toLowerCase().includes("timed out")
          allRelayResults.set(url, {
            url,
            status: isTimeout ? "timeout" : "connection_error",
            error: errMsg,
          })
        } else if (recipientAcceptedRelays.includes(url)) {
          allRelayResults.set(url, { url, status: "accepted" })
        } else {
          const errVal = typeof result.value === "string" ? result.value : undefined
          allRelayResults.set(url, {
            url,
            status: "relay_error",
            error: errVal ?? "Rejected by relay",
          })
        }
      })

      outputs.push({ acceptedRelays: recipientAcceptedRelays, rejectedRelays: [] })
    }),
  )
  return { outputs, rumor, relayDetails: Array.from(allRelayResults.values()) }
}

export async function sendReaction(
  originalRumorId: string,
  originalAuthorPubkey: string,
  emoji: string,
  recipients: string[],
  preferredRelaysMap: Map<string, string[]>,
  signer: NostrSigner,
): Promise<void> {
  const p_tags = recipients.map((r) => ["p", r])
  const rumor = await createRumor(
    {
      kind: 7,
      content: emoji,
      tags: [...p_tags, ["e", originalRumorId], ["p", originalAuthorPubkey]],
    },
    signer,
  )
  await Promise.allSettled(
    recipients.map(async (recipientId) => {
      const recipientRelays = preferredRelaysMap.get(recipientId) || DEFAULT_DM_RELAYS
      const seal = await createSeal(rumor, signer, recipientId)
      const wrap = createWrap(seal, recipientId)
      await Promise.allSettled(customPublish(recipientRelays, wrap))
    }),
  )
}

/**
 * A connection to the relay from the shared pool. The pool keeps one socket
 * per relay and reuses it; opening a new one per publish left every socket
 * open for the life of the app.
 */
const PUBLISH_TIMEOUT_MS = 5000

// A pool of its own for direct messages: one socket per relay, reused. Not the
// shared `pool`, which other code closes relays on. Ping makes a socket that
// died without saying so (a network change) close itself, and the pool then
// opens a new one on the next send.
const dmPool = new SimplePool({ enablePing: true })

/**
 * A connection to the relay from the direct message pool. Opening a new one
 * per publish, as before, left every socket open for the life of the app.
 */
export const ensureRelay = (url: string): Promise<AbstractRelay> =>
  dmPool.ensureRelay(normalizeURL(url), { connectionTimeout: PUBLISH_TIMEOUT_MS })

export const customPublish = (
  relays: string[],
  event: Event,
  onAcceptedRelays?: (url: string) => void,
  onRejectedRelays?: (url: string) => void,
): Promise<string>[] => {
  const timeoutPromise = (url: string): Promise<string> =>
    new Promise((_, reject) => {
      setTimeout(
        () => reject(new Error(`Publish to ${url} timed out`)),
        PUBLISH_TIMEOUT_MS,
      )
    })

  return relays.map(normalizeURL).map(async (url, i, arr) => {
    if (arr.indexOf(url) !== i) {
      return Promise.reject("duplicate url")
    }
    const published = Promise.race([
      (async () => {
        let r = await ensureRelay(url)
        return r.publish(event).then(
          (value) => {
            onAcceptedRelays?.(url)
            return value
          },
          (reason: string) => {
            onRejectedRelays?.(url)
            return reason
          },
        )
      })(),
      timeoutPromise(url),
    ])
    // A relay that did not answer in time may be a dead socket still held by
    // the pool. Let go of it, so the next send opens a new one.
    published.catch(() => dmPool.close([url]))
    return published
  })
}

function normalizeURL(url: string) {
  if (url.indexOf("://") === -1) url = "wss://" + url
  let p = new URL(url)
  p.pathname = p.pathname.replace(/\/+/g, "/")
  if (p.pathname.endsWith("/")) p.pathname = p.pathname.slice(0, -1)
  if (
    (p.port === "80" && p.protocol === "ws:") ||
    (p.port === "443" && p.protocol === "wss:")
  )
    p.port = ""
  p.searchParams.sort()
  p.hash = ""
  return p.toString()
}

export const createContactListEvent = async (signer: NostrSigner) => {
  const selfPublicKey = await signer.getPublicKey()
  const event: UnsignedEvent = {
    kind: 3,
    tags: [["p", selfPublicKey]],
    content: "",
    created_at: Math.floor(Date.now() / 1000),
    pubkey: selfPublicKey,
  }
  const signedEvent = await signer.signEvent(event)
  await Promise.allSettled(
    pool.publish(
      ["wss://relay.damus.io", "wss://relay.primal.net", "wss://nos.lol"],
      signedEvent,
    ),
  )
}

/**
 * Creates a contact list with the user included only if one doesn't already exist.
 * Safe to call multiple times — will not overwrite an existing contact list.
 *
 * Check order:
 *   1. nostrRuntime in-memory cache (instant)
 *   2. live relay query (lookupContactList)
 *   3. Only if enough relays positively answer that none exists, publish a
 *      fresh kind-3 with self as the only contact. An unclear answer creates
 *      nothing.
 */
export const ensureContactListExists = async (signer: NostrSigner) => {
  const selfPublicKey = await signer.getPublicKey()
  const relays = [
    "wss://relay.flashapp.me",
    "wss://relay.damus.io",
    "wss://relay.primal.net",
    "wss://nos.lol",
  ]

  // 1. Fast path — already in the runtime's event store
  if (nostrRuntime.getEvent(`3:${selfPublicKey}`)) {
    console.log("Contact list already exists (cached), skipping creation")
    return
  }

  // 2. Ask relays. A lookup that failed or timed out is not proof that no
  // list exists, and creating one then would replace the user's real list.
  const lookup = await lookupContactList(selfPublicKey).catch(
    (): ContactListLookup => ({ status: "unknown" }),
  )
  if (lookup.status !== "none") {
    console.log(`Contact list lookup: ${lookup.status}, skipping creation`)
    return
  }

  const event: UnsignedEvent = {
    kind: 3,
    tags: [["p", selfPublicKey]],
    content: "",
    created_at: Math.floor(Date.now() / 1000),
    pubkey: selfPublicKey,
  }
  const signedEvent = await signer.signEvent(event)
  await Promise.allSettled(pool.publish(relays, signedEvent))
}
