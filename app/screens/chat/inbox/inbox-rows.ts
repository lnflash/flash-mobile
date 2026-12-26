import { Event, verifyEvent } from "nostr-tools"

import { Rumor } from "@app/utils/nostr"

import { splitConversationsAndRequests } from "../utils"

export type InboxFilter = "all" | "groups" | "requests"

export type InboxGroup = {
  groupId: string
  name?: string
  about?: string
  picture?: string
  isAdmin?: boolean
}

export type InboxRow =
  | { kind: "support"; key: string; groupId: string | undefined }
  | { kind: "group"; key: string; group: InboxGroup }
  | { kind: "conversation"; key: string; groupId: string }
  | { kind: "request"; key: string; groupId: string }

export type InboxInput = {
  /** Direct messages by conversation id, from convertRumorsToGroups. */
  conversations: Map<string, Rumor[]>
  /**
   * The id of the user's private conversation with Flash Support, the pinned
   * row. Undefined until the user's key is known.
   */
  supportConversationId: string | undefined
  /** The groups the user created or joined. None while group chat is unavailable. */
  groups: InboxGroup[]
  userPublicKey: string | null | undefined
  contactsEvent: Event | null | undefined
}

export type Inbox = {
  rows: InboxRow[]
  /** How many message requests there are, whatever the filter. */
  requestCount: number
}

const newestFirst = (conversations: Map<string, Rumor[]>) => {
  const newest = (groupId: string) =>
    (conversations.get(groupId) || []).reduce(
      (max, rumor) => Math.max(max, rumor.created_at),
      0,
    )
  return Array.from(conversations.keys()).sort((a, b) => newest(b) - newest(a))
}

/**
 * The one list the Chat tab shows.
 *
 * - "all": Support pinned first, then the user's groups, then direct messages,
 *   newest first. Message requests are left out; they have their own filter.
 * - "groups": the user's groups.
 * - "requests": direct messages from people the user has neither added nor
 *   answered (the rule is splitConversationsAndRequests).
 *
 * The conversation with Support is the pinned row and nothing else: it is
 * never repeated among the conversations, and never a request.
 */
export const buildInbox = (input: InboxInput, filter: InboxFilter): Inbox => {
  const { conversations, supportConversationId, groups, userPublicKey, contactsEvent } =
    input
  const split = splitConversationsAndRequests(newestFirst(conversations), conversations, {
    userPublicKey,
    contactsEvent,
  })
  const notSupport = (groupId: string) => groupId !== supportConversationId

  const supportRow: InboxRow = {
    kind: "support",
    key: "support",
    groupId: supportConversationId,
  }
  const groupRows: InboxRow[] = groups.map((group) => ({
    kind: "group",
    key: `group:${group.groupId}`,
    group,
  }))
  const conversationRows: InboxRow[] = split.conversations
    .filter(notSupport)
    .map((groupId) => ({ kind: "conversation", key: `dm:${groupId}`, groupId }))
  const requestRows: InboxRow[] = split.requests
    .filter(notSupport)
    .map((groupId) => ({ kind: "request", key: `request:${groupId}`, groupId }))

  const rowsFor: Record<InboxFilter, InboxRow[]> = {
    all: [supportRow, ...groupRows, ...conversationRows],
    groups: groupRows,
    requests: requestRows,
  }
  return { rows: rowsFor[filter], requestCount: requestRows.length }
}

/** Everyone in the given conversations except the user, without repeats. */
export const participantsOf = (
  groupIds: string[],
  userPublicKey: string | null | undefined,
): string[] => {
  const seen = new Set<string>()
  groupIds.forEach((groupId) =>
    groupId.split(",").forEach((pubkey) => {
      if (isHexPubkey(pubkey) && pubkey !== userPublicKey) seen.add(pubkey)
    }),
  )
  return Array.from(seen).sort()
}

/**
 * The name to show for a profile: the name its owner chose, then their
 * display name, then their username. Empty when the profile has none, so
 * the caller can fall back to the key. The nip05 address is not used: it is
 * only a claim until it has been checked against its domain.
 */
export const profileNameOf = (profile: unknown): string => {
  const fields = (profile ?? {}) as Record<string, unknown>
  return (
    textOf(fields.name).trim() ||
    textOf(fields.display_name).trim() ||
    textOf(fields.username).trim()
  )
}

/** Up to two letters to stand in for a missing picture. */
export const initialsOf = (name: unknown): string => {
  // A bare key is not a name: "NP" for every npub says nothing about anyone.
  if (/^(npub1|nprofile1)/.test(textOf(name).trim())) return ""
  const words = textOf(name)
    .replace(/@.*$/, "")
    .split(/[\s._-]+/)
    .filter(Boolean)
  if (words.length === 0) return ""
  const letters =
    words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]
  return letters.toUpperCase()
}

/**
 * A profile is whatever JSON its owner published, so a field typed as text
 * may be a number or an object. Anything that is not text reads as empty.
 */
export const textOf = (value: unknown): string => (typeof value === "string" ? value : "")

/** A contact list can hold npubs or cut-off keys written by other apps. */
export const isHexPubkey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value)

/**
 * The post a repost (kind 6) carries in its content, or undefined when there
 * is none to trust. The content is the reposter's own text, so the post
 * inside must carry its author's valid signature, and be by the person the
 * repost names, before it is shown under that person's name.
 */
export const repostedEventOf = (repost: {
  kind: number
  content: string
  tags: string[][]
}): Event | undefined => {
  if (repost.kind !== 6 || !repost.content) return undefined
  try {
    const inner = JSON.parse(repost.content)
    const isPost =
      inner !== null &&
      typeof inner === "object" &&
      typeof inner.id === "string" &&
      typeof inner.sig === "string" &&
      isHexPubkey(inner.pubkey) &&
      typeof inner.kind === "number" &&
      typeof inner.created_at === "number" &&
      typeof inner.content === "string" &&
      inner.content !== "" &&
      Array.isArray(inner.tags)
    if (!isPost) return undefined
    const named = repost.tags.find((tag) => tag[0] === "p")?.[1]
    if (named !== inner.pubkey) return undefined
    return verifyEvent(inner as Event) ? (inner as Event) : undefined
  } catch {
    return undefined
  }
}

/** name@domain and nothing else: no spaces, no scheme, no second "@". */
export const isLightningAddress = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/.test(value)

/**
 * The lightning address a profile can be paid at, without the spaces some
 * apps leave around it. Empty when the field is not a name@domain address.
 */
export const lightningAddressOf = (value: unknown): string => {
  const address = textOf(value).trim()
  return isLightningAddress(address) ? address : ""
}
