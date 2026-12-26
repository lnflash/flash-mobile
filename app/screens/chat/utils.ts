import { SUPPORT_CHAT_PUBKEY } from "@app/config/appinfo"
import { Rumor } from "@app/utils/nostr"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { Event } from "nostr-tools"

type LastSeenListener = () => void
const lastSeenListeners = new Set<LastSeenListener>()

/** Calls back whenever a conversation is marked as read. Returns the unsubscribe. */
export const subscribeToLastSeen = (listener: LastSeenListener) => {
  lastSeenListeners.add(listener)
  return () => {
    lastSeenListeners.delete(listener)
  }
}

export const updateLastSeen = async (groupId: string, timestamp: number) => {
  try {
    await AsyncStorage.setItem(`lastSeen_${groupId}`, timestamp.toString())
    lastSeenListeners.forEach((listener) => listener())
  } catch (error) {
    console.error("Error saving last seen timestamp:", error)
  }
}

export const getLastSeen = async (groupId: string) => {
  try {
    const lastSeen = await AsyncStorage.getItem(`lastSeen_${groupId}`)
    return lastSeen ? parseInt(lastSeen) : 0
  } catch (error) {
    console.error("Error getting last seen timestamp:", error)
    return 0
  }
}

export const getContactsFromEvent = (event: Event) => {
  return event.tags
    .filter((t) => t[0] === "p")
    .map((t) => {
      return { pubkey: t[1] }
    })
}

export const getAllLastSeen = async () => {
  try {
    const keys = await AsyncStorage.getAllKeys()
    const lastSeenKeys = keys.filter((key) => key.startsWith("lastSeen_"))
    const lastSeenPairs = await AsyncStorage.multiGet(lastSeenKeys)
    return Object.fromEntries(
      lastSeenPairs.map(([key, value]) => [
        key.replace("lastSeen_", ""),
        parseInt(value || "0"),
      ]),
    )
  } catch (error) {
    console.error("Error getting last seen timestamps:", error)
    return {}
  }
}

export const getUnreadChatsCount = async (groups: Map<string, Rumor[]>) => {
  const lastSeenMap = await getAllLastSeen()
  let unreadCount = 0

  groups.forEach((messages, groupId) => {
    // Not a sort: that would reorder the caller's array in place.
    const newest = messages.reduce((max, m) => Math.max(max, m.created_at), 0)
    const lastSeen = lastSeenMap[groupId] || 0
    if (newest > lastSeen) {
      unreadCount++
    }
  })

  return unreadCount
}

/** Who is looking at the chat list: the user's key and kind-3 contact list. */
export type ChatViewer = {
  userPublicKey: string | null | undefined
  contactsEvent: Event | null | undefined
}

export type SplitGroupIds = {
  conversations: string[]
  requests: string[]
}

/**
 * Splits NIP-17 conversation group ids (comma-joined participant pubkeys, as
 * built by convertRumorsToGroups) into conversations and message requests,
 * keeping the input order in each.
 *
 * A group is a request when the user has never sent a kind-14 message in it
 * and none of the other participants is in the user's contact list (the
 * p-tags of the kind-3 contacts event). A note to self is never a request,
 * and neither is the private conversation with Flash Support, whoever wrote
 * first. A missing contacts event counts as an empty contact list. Without the
 * user's public key nothing is a request, so nothing is hidden while the keys
 * load. Replying in a request makes it a conversation, with no other state.
 */
export const splitConversationsAndRequests = (
  groupIds: string[],
  groups: Map<string, Rumor[]>,
  { userPublicKey, contactsEvent }: ChatViewer,
): SplitGroupIds => {
  if (!userPublicKey) return { conversations: [...groupIds], requests: [] }

  const contacts = new Set(
    contactsEvent ? getContactsFromEvent(contactsEvent).map((c) => c.pubkey) : [],
  )
  const conversations: string[] = []
  const requests: string[] = []

  groupIds.forEach((groupId) => {
    const others = groupId.split(",").filter((p) => p && p !== userPublicKey)
    const userSent = (groups.get(groupId) || []).some(
      (rumor) => rumor.kind === 14 && rumor.pubkey === userPublicKey,
    )
    const withSupport = others.length === 1 && others[0] === SUPPORT_CHAT_PUBKEY
    const isRequest =
      others.length > 0 &&
      !userSent &&
      !withSupport &&
      !others.some((p) => contacts.has(p))
    if (isRequest) requests.push(groupId)
    else conversations.push(groupId)
  })

  return { conversations, requests }
}

/**
 * The chat badge's count: unread conversations only. Message requests are left
 * out, by the same rule the chat list uses.
 */
export const getUnreadConversationsCount = async (
  groups: Map<string, Rumor[]>,
  viewer: ChatViewer,
) => {
  const { conversations } = splitConversationsAndRequests(
    Array.from(groups.keys()),
    groups,
    viewer,
  )
  const conversationGroups = new Map<string, Rumor[]>()
  conversations.forEach((groupId) => {
    conversationGroups.set(groupId, groups.get(groupId) || [])
  })
  return getUnreadChatsCount(conversationGroups)
}
