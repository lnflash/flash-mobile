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
  Relay,
  SimplePool,
  Filter,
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
  "wss//nos.lol",
]

const KEYCHAIN_NOSTRCREDS_KEY = "nostr_creds_key"

const now = () => Math.round(Date.now() / 1000)
export type Rumor = UnsignedEvent & { id: string }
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

export const getRumorFromWrap = async (
  wrapEvent: Event,
  signer: NostrSigner,
): Promise<Rumor> => {
  const sealString = await signer.nip44.decrypt(wrapEvent.pubkey, wrapEvent.content)
  const seal = JSON.parse(sealString) as Event
  const rumorString = await signer.nip44.decrypt(seal.pubkey, seal.content)
  return JSON.parse(rumorString)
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

export const fetchContactList = async (
  userPubkey: string,
  onEvent: (event: Event) => void,
) => {
  let filter = {
    kinds: [3],
    authors: [userPubkey],
  }
  pool.subscribeMany(
    ["wss://relay.damus.io", "wss://relay.prmal.net", "wss://nos.lol"],
    filter,
    {
      onevent: onEvent,
      onclose: () => {},
      oneose: () => {},
    },
  )
}

export const setPreferredRelay = async (signer: NostrSigner) => {
  const pubKey = await signer.getPublicKey()
  const relayEvent: UnsignedEvent = {
    pubkey: pubKey,
    tags: [
      ["relay", "wss://relay.flashapp.me"],
      ["relay", "wss://relay.damus.io"],
      ["relay", "wss://relay.primal.net"],
    ],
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
 * Adds pubkeys to the user's contact list. Returns the list once it is
 * confirmed to hold all of them (newly signed, or already complete), and
 * undefined when nothing could safely be done; the caller may then try the
 * same pubkeys again later.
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
export const addToContactList = async ({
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

  let base = contactsEvent
  if (onRelays && (!base || onRelays.created_at > base.created_at)) {
    base = onRelays
  }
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
  await Promise.allSettled(pool.publish(CONTACT_LIST_RELAYS, finalNewEvent))
  return finalNewEvent
}

export async function sendNip17Message(
  recipients: string[],
  message: string,
  preferredRelaysMap: Map<string, string[]>,
  signer: NostrSigner,
  onSent?: (rumor: Rumor) => void,
  replyToId?: string,
): Promise<{ outputs: { acceptedRelays: string[]; rejectedRelays: string[] }[]; rumor: Rumor; relayDetails: RelayDeliveryResult[] }> {
  let p_tags = recipients.map((recipientId: string) => ["p", recipientId])
  if (replyToId) {
    p_tags = [...p_tags, ["e", replyToId, "", "reply"]]
  }
  let rumor = await createRumor({ content: message, kind: 14, tags: p_tags }, signer)
  let outputs: { acceptedRelays: string[]; rejectedRelays: string[] }[] = []
  const allRelayResults = new Map<string, RelayDeliveryResult>()
  await Promise.allSettled(
    recipients.map(async (recipientId: string) => {
      let recipientAcceptedRelays: string[] = []
      let recipientRelays = preferredRelaysMap.get(recipientId)
      recipientRelays = [
        ...(recipientRelays || [
          "wss://relay.flashapp.me",
          "wss://relay.damus.io",
          "wss://nostr.oxtr.dev",
        ]),
      ]
      let seal = await createSeal(rumor, signer, recipientId)
      let wrap = createWrap(seal, recipientId)
      const settled = await Promise.allSettled(
        customPublish(
          recipientRelays,
          wrap,
          (url: string) => {
            onSent?.(rumor)
            recipientAcceptedRelays.push(url)
          },
        ),
      )

      settled.forEach((result, i) => {
        const url = normalizeURL(recipientRelays![i] ?? "")
        if (!url) return
        // customPublish immediately rejects duplicates — skip them
        if (result.status === "rejected" && String(result.reason) === "duplicate url") return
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
      const recipientRelays = preferredRelaysMap.get(recipientId) || [
        "wss://relay.flashapp.me",
        "wss://relay.damus.io",
        "wss://nostr.oxtr.dev",
      ]
      const seal = await createSeal(rumor, signer, recipientId)
      const wrap = createWrap(seal, recipientId)
      await Promise.allSettled(customPublish(recipientRelays, wrap))
    }),
  )
}

export const ensureRelay = async (url: string): Promise<AbstractRelay> => {
  url = normalizeURL(url)

  let relay = new Relay(url)
  await relay.connect()

  return relay
}

export const customPublish = (
  relays: string[],
  event: Event,
  onAcceptedRelays?: (url: string) => void,
  onRejectedRelays?: (url: string) => void,
): Promise<string>[] => {
  const timeoutPromise = (url: string): Promise<string> =>
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Publish to ${url} timed out`)), 5000)
    })

  return relays.map(normalizeURL).map(async (url, i, arr) => {
    if (arr.indexOf(url) !== i) {
      return Promise.reject("duplicate url")
    }
    return Promise.race([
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

export const loadGiftwrapsFromStorage = async () => {
  try {
    const savedGiftwraps = await AsyncStorage.getItem("giftwraps")
    return savedGiftwraps ? (JSON.parse(savedGiftwraps) as Event[]) : []
  } catch (e) {
    console.error("Error loading giftwraps from storage:", e)
    return []
  }
}

export const saveGiftwrapsToStorage = async (giftwraps: Event[]) => {
  try {
    await AsyncStorage.setItem("giftwraps", JSON.stringify(giftwraps))
  } catch (e) {
    console.error("Error saving giftwraps to storage:", e)
  }
}

export const loadRumorsFromStorage = async (): Promise<Rumor[]> => {
  try {
    const saved = await AsyncStorage.getItem("rumors_cache")
    return saved ? (JSON.parse(saved) as Rumor[]) : []
  } catch (e) {
    console.error("Error loading rumors from storage:", e)
    return []
  }
}

export const saveRumorsToStorage = async (rumors: Rumor[]) => {
  try {
    await AsyncStorage.setItem("rumors_cache", JSON.stringify(rumors))
  } catch (e) {
    console.error("Error saving rumors to storage:", e)
  }
}

export const loadReactionsFromStorage = async (): Promise<
  Record<string, { emoji: string; reactor: string }[]>
> => {
  try {
    const saved = await AsyncStorage.getItem("reactions_cache")
    return saved ? JSON.parse(saved) : {}
  } catch (e) {
    console.error("Error loading reactions from storage:", e)
    return {}
  }
}

export const saveReactionsToStorage = async (
  reactions: Map<string, { emoji: string; reactor: string }[]>,
) => {
  try {
    const obj = Object.fromEntries(reactions)
    await AsyncStorage.setItem("reactions_cache", JSON.stringify(obj))
  } catch (e) {
    console.error("Error saving reactions to storage:", e)
  }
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
