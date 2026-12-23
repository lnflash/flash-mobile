import React, {
  PropsWithChildren,
  createContext,
  useContext,
  useMemo,
  useState,
  useRef,
  useCallback,
  useEffect,
} from "react"
import { Event, Filter } from "nostr-tools"
import { useAppConfig } from "@app/hooks"
import { useStableCallback } from "@app/hooks/use-stable-callback"

import {
  Rumor,
  extraInboxRelays,
  getDmInboxRelays,
  getRumorFromWrap,
  fetchSecretFromLocalStorage,
  sendStateOf,
  withSendState,
} from "@app/utils/nostr"
import {
  loadDmCache,
  loadLegacyDecrypted,
  loadLegacyGiftwraps,
  removeLegacyDmStores,
  saveDmCache,
} from "@app/utils/nostr/dm-cache"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"
import { getSigner, clearSigner, NostrSigner } from "@app/nostr/signer"
import { hasEnteredApp, onAppEntered } from "@app/navigation/app-entered"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { loadJson, saveJson } from "@app/utils/storage"

const contactsEventCacheKey = (pubkey: string) => `contacts_event:${pubkey}`
const profileEventCacheKey = (pubkey: string) => `user_profile_event:${pubkey}`

/** The later of two versions of one key's replaceable event. */
const newerOf = (prev: Event | null | undefined, next: Event): Event =>
  prev && prev.pubkey === next.pubkey && prev.created_at >= next.created_at ? prev : next

type Identity = { publicKey: string; signer: NostrSigner }

/** How long incoming messages are gathered before one screen update. */
const INGEST_BATCH_MS = 100
/** How long after the last change the cache is written to the device. */
const PERSIST_DELAY_MS = 750

export type ReactionEntry = { emoji: string; reactor: string; pending?: boolean }
export type ReactionMap = Map<string, ReactionEntry[]>

/**
 * Adds kind-7 reaction rumors to the map. A reaction that matches one shown
 * optimistically confirms it; one already confirmed changes nothing. Returns
 * the same map when nothing changed.
 */
export const applyReactions = (current: ReactionMap, incoming: Rumor[]): ReactionMap => {
  let next: ReactionMap | null = null
  for (const rumor of incoming) {
    const originalId = rumor.tags.find((t) => t[0] === "e")?.[1]
    if (originalId) {
      const existing = (next ?? current).get(originalId) || []
      const idx = existing.findIndex(
        (r) => r.reactor === rumor.pubkey && r.emoji === rumor.content,
      )
      if (idx < 0 || existing[idx].pending) {
        const confirmed = { emoji: rumor.content, reactor: rumor.pubkey }
        const updated =
          idx < 0
            ? [...existing, confirmed]
            : existing.map((r, i) => (i === idx ? confirmed : r))
        if (!next) next = new Map(current)
        next.set(originalId, updated)
      }
    }
  }
  return next ?? current
}

/** Adds the rumors not yet in the list. Returns the same list when none is new. */
export const mergeRumors = (current: Rumor[], incoming: Rumor[]): Rumor[] => {
  const known = new Map(current.map((r, index) => [r.id, index]))
  let next = current
  const fresh: Rumor[] = []
  const seen = new Set<string>()
  incoming.forEach((r) => {
    if (seen.has(r.id)) return
    seen.add(r.id)
    const at = known.get(r.id)
    if (at === undefined) {
      fresh.push(r)
      return
    }
    // A copy from a relay proves delivery: a message of our own still marked
    // as sending or failed is replaced by it.
    if (sendStateOf(current[at])) {
      if (next === current) next = [...current]
      next[at] = r
    }
  })
  return fresh.length > 0 ? [...next, ...fresh] : next
}

/**
 * Messages as loaded from the cache. One still marked as sending was cut off
 * by the app closing, and nothing will finish it: it reads as failed, so it
 * offers a retry instead of looking sent.
 */
export const settleLoadedRumors = (rumors: Rumor[]): Rumor[] =>
  rumors.map((r) => (sendStateOf(r) === "pending" ? withSendState(r, "failed") : r))

/**
 * The messages, apart from the rest: they change with every one that arrives,
 * and only the chat screens and the unread badge show them.
 */
type ChatMessagesContextType = {
  rumors: Rumor[]
  setRumors: React.Dispatch<React.SetStateAction<Rumor[]>>
  reactions: ReactionMap
  addOptimisticReaction: (messageId: string, emoji: string, reactor: string) => void
}

type ChatContextType = {
  /**
   * Filled in place: a profile added to it redraws nothing by itself. A screen
   * that shows people calls `useProfileArrivals` to be redrawn for them.
   */
  profileMap: Map<string, any>
  addEventToProfiles: (event: Event) => void
  resetChat: () => Promise<void>
  initializeChat: (count?: number) => void
  /**
   * Keeps the user's own profile and contact list in step with the relays
   * until the returned function is called. Only needed while chat is off:
   * with chat on they are always followed. Use `useNostrAccountSync`.
   */
  followAccount: () => () => void
  userProfileEvent: Event | null
  userPublicKey: string | null
  refreshUserProfile: () => Promise<void>
  contactsEvent: Event | undefined
  setContactsEvent: (e: Event) => void
  getContactPubkeys: () => string[] | null
}

const ChatMessagesContext = createContext<ChatMessagesContextType>({
  rumors: [],
  setRumors: () => {},
  reactions: new Map(),
  addOptimisticReaction: () => {},
})

const ChatContext = createContext<ChatContextType>({
  profileMap: new Map(),
  addEventToProfiles: () => {},
  resetChat: async () => {},
  initializeChat: () => {},
  followAccount: () => () => {},
  userProfileEvent: null,
  userPublicKey: null,
  refreshUserProfile: async () => {},
  contactsEvent: undefined,
  setContactsEvent: () => {},
  getContactPubkeys: () => null,
})

/** The chat account: its key, profile and contacts. Not redrawn by messages. */
export const useChatContext = () => useContext(ChatContext)

const ProfileArrivalsContext = createContext(0)

/** Redraws the caller whenever a profile lands in `profileMap`, whoever asked for it. */
export const useProfileArrivals = () => useContext(ProfileArrivalsContext)

/** The messages and reactions. Redraws with every message that arrives. */
export const useChatMessages = () => useContext(ChatMessagesContext)

/**
 * For screens that show or edit the user's Nostr profile or contact list and
 * can be opened with chat turned off, when nothing else talks to the relays.
 */
export const useNostrAccountSync = (needed = true) => {
  const { followAccount } = useChatContext()
  useEffect(() => (needed ? followAccount() : undefined), [needed, followAccount])
}

export const ChatContextProvider: React.FC<PropsWithChildren> = ({ children }) => {
  const [rumors, setRumorsState] = useState<Rumor[]>([])
  const [reactions, setReactionsState] = useState<ReactionMap>(new Map())
  const [userProfileEvent, setUserProfileEvent] = useState<Event | null>(null)
  const [userPublicKey, setUserPublicKey] = useState<string | null>(null)
  const [contactsEvent, setContactsEvent] = useState<Event>()
  const profileMap = useRef<Map<string, any>>(new Map())

  // The refs hold the truth and the state mirrors it for rendering, so the
  // cache writer and the gift wrap handler never read a stale render's copy.
  const rumorsRef = useRef<Rumor[]>([])
  const reactionsRef = useRef<ReactionMap>(new Map())
  // Gift wraps already opened, or found unreadable, with the active key.
  const wrapIds = useRef<Set<string>>(new Set())
  // The key whose cache is loaded; null until it is, and during a reset.
  const activePubkey = useRef<string | null>(null)
  const cacheLoad = useRef<{ pubkey: string; done: Promise<void> } | null>(null)
  // Gift wraps being opened right now.
  const opening = useRef<Set<string>>(new Set())
  const incoming = useRef<Rumor[]>([])
  const ingestTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const {
    appConfig: {
      galoyInstance: { relayUrl },
    },
  } = useAppConfig()

  // Relay connections follow the Enable Chat setting. The key itself is read
  // either way: Support, the map and Settings need to know there is one.
  const chatEnabled = Boolean(usePersistentStateContext().persistentState.chatEnabled)
  const chatOn = useRef(chatEnabled)
  chatOn.current = chatEnabled
  const identity = useRef<Identity | null>(null)
  const accountFollowers = useRef(0)
  // The subscriptions this provider holds, so each is opened once and can be
  // closed when it is no longer wanted.
  const inboxKeys = useRef<Set<string>>(new Set())
  const accountKeys = useRef<Set<string>>(new Set())

  const persistNow = async () => {
    // First, so a gift wrap is never saved as handled without its message.
    flushIncoming()
    if (persistTimer.current) clearTimeout(persistTimer.current)
    persistTimer.current = null
    const pubkey = activePubkey.current
    if (!pubkey) return
    const confirmedReactions: Record<string, ReactionEntry[]> = {}
    reactionsRef.current.forEach((entries, messageId) => {
      const confirmed = entries.filter((r) => !r.pending)
      if (confirmed.length > 0) confirmedReactions[messageId] = confirmed
    })
    await saveDmCache(pubkey, {
      wrapIds: Array.from(wrapIds.current),
      rumors: rumorsRef.current,
      reactions: confirmedReactions,
    })
  }

  // One write after things settle, instead of the whole history per message.
  const schedulePersist = () => {
    if (persistTimer.current) clearTimeout(persistTimer.current)
    persistTimer.current = setTimeout(persistNow, PERSIST_DELAY_MS)
  }

  const setRumors: React.Dispatch<React.SetStateAction<Rumor[]>> = (action) => {
    const next = typeof action === "function" ? action(rumorsRef.current) : action
    if (next === rumorsRef.current) return
    rumorsRef.current = next
    setRumorsState(next)
    schedulePersist()
  }

  const setReactions = (next: ReactionMap, persist = true) => {
    if (next === reactionsRef.current) return
    reactionsRef.current = next
    setReactionsState(next)
    if (persist) schedulePersist()
  }

  const flushIncoming = () => {
    if (ingestTimer.current) clearTimeout(ingestTimer.current)
    ingestTimer.current = null
    const batch = incoming.current
    incoming.current = []
    if (batch.length === 0) return
    // NIP-25 reactions go on their message; everything else is a message.
    setRumors((prev) =>
      mergeRumors(
        prev,
        batch.filter((r) => r.kind !== 7),
      ),
    )
    setReactions(
      applyReactions(
        reactionsRef.current,
        batch.filter((r) => r.kind === 7),
      ),
    )
  }

  // ------------------------
  // Helper: open one gift wrap with the given key
  // ------------------------
  const openGiftWrap = async (event: Event, signer: NostrSigner, pubkey: string) => {
    if (activePubkey.current !== pubkey) return
    if (wrapIds.current.has(event.id) || opening.current.has(event.id)) return
    opening.current.add(event.id)
    let rumor: Rumor | null = null
    try {
      rumor = await getRumorFromWrap(event, signer)
    } catch {
      // Not for this key, or it failed the sender check.
    }
    opening.current.delete(event.id)
    if (activePubkey.current !== pubkey) return
    // Only now is it handled: together with its message, or as unreadable so
    // it is not tried again on every launch.
    wrapIds.current.add(event.id)
    if (!rumor) {
      schedulePersist()
      return
    }
    incoming.current.push(rumor)
    if (!ingestTimer.current) {
      ingestTimer.current = setTimeout(flushIncoming, INGEST_BATCH_MS)
    }
  }

  // ------------------------
  // Helper: bring a key's cached messages into memory
  // ------------------------
  const loadCacheFor = async (publicKey: string, signer: NostrSigner) => {
    const cache = await loadDmCache(publicKey)
    if (cacheLoad.current?.pubkey !== publicKey) return // reset meanwhile
    activePubkey.current = publicKey
    wrapIds.current = new Set(cache.wrapIds)
    rumorsRef.current = settleLoadedRumors(cache.rumors)
    setRumorsState(rumorsRef.current)
    setReactions(new Map(Object.entries(cache.reactions)), false)

    // One time after updating: re-open the gift wraps the old shared store
    // holds, under the sender check, then drop that store.
    const legacyWraps = await loadLegacyGiftwraps<Event>()
    if (legacyWraps) {
      await Promise.all(legacyWraps.map((wrap) => openGiftWrap(wrap, signer, publicKey)))
    } else {
      // The old gift wrap row is unreadable. Keep the history by taking the
      // messages the old stores had already decrypted.
      const legacy = await loadLegacyDecrypted()
      if (cacheLoad.current?.pubkey !== publicKey) return
      setRumors((prev) => mergeRumors(prev, legacy.rumors))
      setReactions(
        new Map([...Object.entries(legacy.reactions), ...reactionsRef.current]),
      )
    }
    if (cacheLoad.current?.pubkey !== publicKey) return
    // The old stores go only once their contents are safely in the new one.
    await persistNow()
    await removeLegacyDmStores()
  }

  // ------------------------
  // Relay subscriptions
  // ------------------------
  const subscribe = (
    held: Set<string>,
    key: string,
    {
      filter,
      onEvent,
      relays,
    }: { filter: Filter; onEvent: (event: Event) => void; relays?: string[] },
  ) => {
    if (held.has(key)) return
    held.add(key)
    nostrRuntime.ensureSubscription(key, filter, onEvent, undefined, relays)
  }

  const unsubscribeAll = (held: Set<string>) => {
    const keys = Array.from(held)
    held.clear()
    keys.forEach((key) => nostrRuntime.releaseSubscription(key))
  }

  const isCurrentKey = (publicKey: string) => identity.current?.publicKey === publicKey

  const rememberProfileContent = (event: Event) => {
    try {
      profileMap.current.set(event.pubkey, JSON.parse(event.content))
    } catch {
      // Not readable as a profile: the last readable one stays.
    }
  }

  // An older copy, from the phone or a slower relay, never replaces a newer one.
  const adoptContacts = (event: Event, { save }: { save: boolean }) => {
    if (!isCurrentKey(event.pubkey)) return
    setContactsEvent((prev) => {
      const newest = newerOf(prev, event)
      if (save && newest === event) saveJson(contactsEventCacheKey(event.pubkey), event)
      return newest
    })
  }

  const adoptProfile = (event: Event, { save }: { save: boolean }) => {
    if (!isCurrentKey(event.pubkey)) return
    setUserProfileEvent((prev) => {
      const newest = newerOf(prev, event)
      if (newest === event) {
        rememberProfileContent(event)
        if (save) saveJson(profileEventCacheKey(event.pubkey), event)
      }
      return newest
    })
  }

  // The user's own profile and contact list.
  const openAccount = ({ publicKey }: Identity) => {
    subscribe(accountKeys.current, `contacts:${publicKey}`, {
      filter: { kinds: [3], authors: [publicKey] },
      onEvent: (event) => adoptContacts(event, { save: true }),
    })
    subscribe(accountKeys.current, `profile:${publicKey}`, {
      filter: { kinds: [0], authors: [publicKey] },
      onEvent: (event) => adoptProfile(event, { save: true }),
    })
    // The runtime hands each event over once. One that a screen's own
    // subscription already brought in is in its store and will not come again.
    const contacts = nostrRuntime.getEvent(`3:${publicKey}`)
    const profile = nostrRuntime.getEvent(`0:${publicKey}`)
    if (contacts) adoptContacts(contacts, { save: true })
    if (profile) adoptProfile(profile, { save: true })
  }

  // Direct messages: the saved history first, then the relays.
  const openInbox = async ({ publicKey, signer }: Identity) => {
    // One load per key, shared by every caller: a second call must not
    // reload the cache, because the copy on the device can be older than what
    // is in memory by then.
    if (cacheLoad.current?.pubkey !== publicKey) {
      cacheLoad.current = { pubkey: publicKey, done: loadCacheFor(publicKey, signer) }
    }
    await cacheLoad.current.done
    // Turned off, or another key, while the history loaded.
    if (!chatOn.current || !isCurrentKey(publicKey)) return

    const onGiftWrap = (event: Event) => openGiftWrap(event, signer, publicKey)
    const giftWraps: Filter = { "kinds": [1059], "#p": [publicKey], "limit": 150 }
    subscribe(inboxKeys.current, `giftwraps:${publicKey}`, {
      filter: giftWraps,
      onEvent: onGiftWrap,
      // Not the runtime's default relays: direct messages are delivered to
      // the inbox relays, and those are a different set.
      relays: getDmInboxRelays(relayUrl),
    })

    // A key brought in from another app may name inbox relays of its own
    // (kind 10050). Listen on the ones the fixed set does not cover.
    const onRelayList = (relayList: Event) => {
      if (relayList.kind !== 10050 || relayList.pubkey !== publicKey) return
      if (!chatOn.current || !isCurrentKey(publicKey)) return
      const extra = extraInboxRelays(relayList, getDmInboxRelays(relayUrl))
      if (extra.length === 0) return
      subscribe(
        inboxKeys.current,
        `giftwraps:${publicKey}:${[...extra].sort().join(",")}`,
        { filter: giftWraps, onEvent: onGiftWrap, relays: extra },
      )
    }
    subscribe(inboxKeys.current, `dmRelays:${publicKey}`, {
      filter: { kinds: [10050], authors: [publicKey] },
      onEvent: onRelayList,
    })
    // As in openAccount: a list seen before chat was last turned off is
    // already in the runtime's store and will not be handed over again.
    const relayList = nostrRuntime.getEvent(`10050:${publicKey}`)
    if (relayList) onRelayList(relayList)
  }

  // Opens what is wanted now and closes the rest.
  const updateConnections = async () => {
    // Nothing before the lock screen is passed. The effect below comes back.
    const current = hasEnteredApp() ? identity.current : null
    if (current && (chatOn.current || accountFollowers.current > 0)) openAccount(current)
    else unsubscribeAll(accountKeys.current)
    if (current && chatOn.current) await openInbox(current)
    else unsubscribeAll(inboxKeys.current)
  }
  const updateConnectionsRef = useRef(updateConnections)
  updateConnectionsRef.current = updateConnections

  const followAccount = useCallback(() => {
    accountFollowers.current += 1
    updateConnectionsRef.current()
    let following = true
    return () => {
      if (!following) return
      following = false
      accountFollowers.current -= 1
      updateConnectionsRef.current()
    }
  }, [])

  // ------------------------
  // Initialize chat (fetch signer, set pubkey)
  // ------------------------
  const initializeChat = async (count = 0) => {
    const secretKeyString = await fetchSecretFromLocalStorage()
    if (!secretKeyString) {
      if (count >= 3) return
      setTimeout(() => initializeChat(count + 1), 500)
      return
    }

    let signer: NostrSigner
    try {
      signer = await getSigner()
    } catch {
      if (count >= 3) return
      setTimeout(() => initializeChat(count + 1), 500)
      return
    }

    const publicKey = await signer.getPublicKey()
    setUserPublicKey(publicKey)
    identity.current = { publicKey, signer }

    // The copies saved on the phone, so the contact list and the settings
    // screen have something to show at once, and with chat off at all.
    const [cachedContacts, cachedProfile] = await Promise.all([
      loadJson(contactsEventCacheKey(publicKey)),
      loadJson(profileEventCacheKey(publicKey)),
    ])
    if (cachedContacts) adoptContacts(cachedContacts as Event, { save: false })
    if (cachedProfile) adoptProfile(cachedProfile as Event, { save: false })

    await updateConnections()
  }

  // ------------------------
  // Refresh user profile (re-fetch from runtime)
  // ------------------------
  const refreshUserProfile = async () => {
    if (!userPublicKey) return
    return new Promise<void>((resolve) => {
      const canonicalKey = `profile:${userPublicKey}`
      const latest = nostrRuntime.getEventStore().getLatest(canonicalKey)
      if (latest) {
        setUserProfileEvent(latest)
        try {
          profileMap.current.set(latest.pubkey, JSON.parse(latest.content))
        } catch {}
      }
      resolve()
    })
  }

  const addOptimisticReaction = (messageId: string, emoji: string, reactor: string) => {
    const prev = reactionsRef.current
    const existing = prev.get(messageId) || []
    if (existing.some((r) => r.reactor === reactor && r.emoji === emoji)) return
    const next = new Map(prev)
    next.set(messageId, [...existing, { emoji, reactor, pending: true }])
    // Pending reactions are never written to the device.
    setReactions(next, false)
  }

  const getContactPubkeys = () => {
    if (!contactsEvent) return null
    return contactsEvent.tags.filter((t) => t[0] === "p").map((t) => t[1])
  }

  // ------------------------
  // Reset chat (clear signer, events & resubscribe)
  // ------------------------
  const resetChat = async () => {
    // Write the outgoing key's messages before letting go of it. Each key has
    // its own cache, so switching back later brings its history back.
    flushIncoming()
    await persistNow()
    activePubkey.current = null
    cacheLoad.current = null
    identity.current = null
    unsubscribeAll(inboxKeys.current)
    unsubscribeAll(accountKeys.current)
    clearSigner()
    incoming.current = []
    opening.current = new Set()
    wrapIds.current = new Set()
    rumorsRef.current = []
    reactionsRef.current = new Map()
    setRumorsState([])
    setReactionsState(new Map())
    setContactsEvent(undefined)
    setUserProfileEvent(null)
    setUserPublicKey(null)
    nostrRuntime.getEventStore().clear()
    await initializeChat()
  }

  // Initialize on mount
  useEffect(() => {
    initializeChat()
  }, [])

  useEffect(() => onAppEntered(() => updateConnectionsRef.current()), [])

  // Turning chat on connects at once; turning it off disconnects.
  useEffect(() => {
    updateConnectionsRef.current()
  }, [chatEnabled])

  const [profileArrivals, setProfileArrivals] = useState(0)
  const addEventToProfiles = (event: Event) => {
    try {
      profileMap.current.set(event.pubkey, JSON.parse(event.content))
      setProfileArrivals((n) => n + 1)
    } catch {
      // Not readable as a profile: the last readable one stays.
    }
  }

  const actions = {
    addEventToProfiles: useStableCallback(addEventToProfiles),
    resetChat: useStableCallback(resetChat),
    initializeChat: useStableCallback(initializeChat),
    refreshUserProfile: useStableCallback(refreshUserProfile),
    getContactPubkeys: useStableCallback(getContactPubkeys),
    followAccount,
  }
  // The actions never change, so the account's own state is all there is to
  // redraw for.
  const account = useMemo(
    () => ({
      ...actions,
      profileMap: profileMap.current,
      userProfileEvent,
      userPublicKey,
      contactsEvent,
      setContactsEvent,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userProfileEvent, userPublicKey, contactsEvent],
  )

  const stableSetRumors = useStableCallback(setRumors)
  const stableAddReaction = useStableCallback(addOptimisticReaction)
  const messages = useMemo(
    () => ({
      rumors,
      setRumors: stableSetRumors,
      reactions,
      addOptimisticReaction: stableAddReaction,
    }),
    [rumors, reactions, stableSetRumors, stableAddReaction],
  )

  return (
    <ChatContext.Provider value={account}>
      <ProfileArrivalsContext.Provider value={profileArrivals}>
        <ChatMessagesContext.Provider value={messages}>
          {children}
        </ChatMessagesContext.Provider>
      </ProfileArrivalsContext.Provider>
    </ChatContext.Provider>
  )
}
