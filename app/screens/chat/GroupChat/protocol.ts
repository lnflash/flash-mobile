import type { Event, Filter } from "nostr-tools"

import type { GroupServer } from "./constants"

// What our group chat server says and what it means to the app: its refusals,
// its room details, and the requests the app makes. Nothing here connects or
// renders.

const CHAT_KIND = 9
const REMOVAL_KIND = 9005
const BAN_KIND = 9001
const DETAILS_KIND = 39000
const STAFF_KIND = 39001

/** Messages loaded when the room opens, and with each step further back. */
export const PAGE_SIZE = 30
/** The most the server returns for one request. */
export const MAX_PAGE = 200
/**
 * The server takes messages dated up to 10 minutes back and 2 minutes ahead,
 * so one that arrived later can be dated earlier. Every request for "what is
 * new" reaches this far behind the newest date already seen.
 */
const CATCH_UP_SECONDS = 12 * 60

// ----- Refusals -----

export type RefusalCode =
  // The app keeps trying by itself.
  | "busy"
  | "slowDown"
  // Signing in.
  | "clock"
  | "notLinked"
  | "notActive"
  | "banned"
  | "keyChanges"
  | "tooManyDevices"
  | "signInFailed"
  // One message or one staff action.
  | "staffOnly"
  | "newAccount"
  | "repeat"
  | "tooLarge"
  | "alreadyDone"
  | "gone"
  | "notAllowed"
  | "other"

export type Refusal = {
  code: RefusalCode
  /** The same request may be repeated after a wait. Nothing else may be. */
  transient: boolean
}

// Matched on both words, never on the first alone: "error: busy" passes by
// itself and "error: failed to authenticate" does not.
const REFUSALS: Record<string, RefusalCode> = {
  "auth-required: sign-in": "busy",
  "error: busy": "busy",
  "rate-limited: slow-down": "slowDown",
  "rate-limited: room-busy": "slowDown",
  "rate-limited: too-many-subscriptions": "slowDown",
  "invalid: clock": "clock",
  "restricted: not-linked": "notLinked",
  "restricted: account-not-active": "notActive",
  "blocked: banned": "banned",
  "restricted: key-changes": "keyChanges",
  "restricted: too-many-sessions": "tooManyDevices",
  "error: failed to authenticate": "signInFailed",
  "restricted: staff-only": "staffOnly",
  "restricted: new-account": "newAccount",
  "blocked: repeat": "repeat",
  "invalid: too-large": "tooLarge",
  "duplicate: already-done": "alreadyDone",
  "blocked: deleted": "gone",
  "invalid: delete-target": "gone",
  "restricted: not-staff": "notAllowed",
  "restricted: admin-only": "notAllowed",
  "restricted: staff-target": "notAllowed",
  "restricted: admin-message": "notAllowed",
  "restricted: not-yours": "notAllowed",
}
const TRANSIENT: readonly RefusalCode[] = ["busy", "slowDown"]

const refusalOf = (code: RefusalCode): Refusal => ({
  code,
  transient: TRANSIENT.includes(code),
})

/** The server could not be reached, or did not answer. */
export const UNREACHABLE = refusalOf("busy")
/** This phone could not sign with the user's chat key. */
export const CANNOT_SIGN = refusalOf("signInFailed")

/** What a refusal's text means. One the app does not know is not transient. */
export const parseRefusal = (reason: unknown): Refusal => {
  if (typeof reason !== "string") return refusalOf("other")
  // The one refusal about the clock the server writes in other words.
  if (/^error: failed to authenticate: .*too much in the (past|future)/.test(reason)) {
    return refusalOf("clock")
  }
  const [prefix, name] = reason.split(": ")
  return refusalOf(REFUSALS[`${prefix}: ${name}`] ?? "other")
}

/** What a request to the group server fails with. */
export class GroupChatError extends Error {
  constructor(readonly refusal: Refusal) {
    super(`group chat: ${refusal.code}`)
    this.name = "GroupChatError"
  }
}

// ----- The room -----

export type StaffRole = "admin" | "moderator"

export type RoomDetails = {
  name?: string
  about?: string
  picture?: string
  /** Everyone may post. Until the server says so, only staff may. */
  postingOpen: boolean
}

export type RoomMessage = {
  id: string
  authorId: string
  /** Unix seconds. */
  createdAt: number
  text: string
  replyToId?: string
}

const tagValue = (event: Event, name: string) =>
  event.tags.find((tag) => tag[0] === name)?.[1]

const isRole = (value: string | undefined): value is StaffRole =>
  value === "admin" || value === "moderator"

export const isDetails = (event: Event) => event.kind === DETAILS_KIND
export const isStaffList = (event: Event) => event.kind === STAFF_KIND
export const isRemoval = (event: Event) => event.kind === REMOVAL_KIND

export const parseDetails = (event: Event): RoomDetails => ({
  name: tagValue(event, "name")?.trim() || undefined,
  about: tagValue(event, "about")?.trim() || undefined,
  picture: tagValue(event, "picture") || undefined,
  postingOpen: tagValue(event, "posting") === "open",
})

/** The room's staff and what each may do. A role the app does not know is none. */
export const parseStaff = (event: Event): Map<string, StaffRole> => {
  const staff = new Map<string, StaffRole>()
  for (const [name, pubkey, role] of event.tags) {
    if (name === "p" && pubkey && isRole(role)) staff.set(pubkey, role)
  }
  return staff
}

export const parseMessage = (event: Event): RoomMessage => ({
  id: event.id,
  authorId: event.pubkey,
  createdAt: event.created_at,
  text: event.content,
  replyToId: event.tags.find((tag) => tag[0] === "e" && tag[3] === "reply")?.[1],
})

/**
 * Every message a removal names. One removal can name several, and the server
 * only passes on removals it has checked, so who signed it does not matter.
 */
export const removedIds = (event: Event): string[] =>
  event.tags.filter((tag) => tag[0] === "e" && tag[1]).map((tag) => tag[1])

/**
 * Whether someone may remove a message: their own, or as staff anyone's,
 * except that a moderator cannot remove an admin's.
 */
export const canRemoveMessage = (
  message: RoomMessage,
  me: string,
  staff: ReadonlyMap<string, StaffRole>,
): boolean => {
  if (message.authorId === me) return true
  const role = staff.get(me)
  if (role === "admin") return true
  return role === "moderator" && staff.get(message.authorId) !== "admin"
}

/** Whether someone may ban a message's author. Staff cannot be banned. */
export const canBanAuthor = (
  message: RoomMessage,
  me: string,
  staff: ReadonlyMap<string, StaffRole>,
): boolean => staff.has(me) && message.authorId !== me && !staff.has(message.authorId)

// ----- Requests -----

const now = () => Math.floor(Date.now() / 1000)

export type StandingRequest = "details" | "removals" | "messages"

/**
 * The three requests that stay open while connected. `newestSeen` is the
 * newest date of anything loaded so far: with it they ask for what came since,
 * without it for the room's last page.
 */
export const standingFilters = (
  { roomId, relayPubkeys }: GroupServer,
  newestSeen: number | undefined,
): Record<StandingRequest, Filter> => ({
  details: {
    "kinds": [DETAILS_KIND, STAFF_KIND],
    "authors": [...relayPubkeys],
    "#d": [roomId],
  },
  // A message that was removed before is never sent, so without messages there
  // is nothing to catch up on. The overlap covers one removed while the page
  // was on its way.
  removals: {
    "kinds": [REMOVAL_KIND],
    "#h": [roomId],
    "since": (newestSeen ?? now()) - CATCH_UP_SECONDS,
    "limit": MAX_PAGE,
  },
  messages:
    newestSeen === undefined
      ? { "kinds": [CHAT_KIND], "#h": [roomId], "limit": PAGE_SIZE }
      : {
          "kinds": [CHAT_KIND],
          "#h": [roomId],
          "since": newestSeen - CATCH_UP_SECONDS,
          "limit": MAX_PAGE,
        },
})

/** The page of messages that ends at `until`, which is included. */
export const olderFilter = (
  { roomId }: GroupServer,
  until: number,
  limit: number,
): Filter => ({ "kinds": [CHAT_KIND], "#h": [roomId], until, limit })

type Draft = { kind: number; created_at: number; tags: string[][]; content: string }

const draft = (kind: number, content: string, tags: string[][]): Draft => ({
  kind,
  // eslint-disable-next-line camelcase
  created_at: now(),
  content,
  tags,
})

export const draftMessage = (roomId: string, text: string, replyToId?: string): Draft =>
  draft(CHAT_KIND, text, [
    ["h", roomId],
    ...(replyToId ? [["e", replyToId, "", "reply"]] : []),
  ])

export const draftRemoval = (roomId: string, messageId: string): Draft =>
  draft(REMOVAL_KIND, "", [
    ["h", roomId],
    ["e", messageId],
  ])

export const draftBan = (roomId: string, pubkey: string): Draft =>
  draft(BAN_KIND, "", [
    ["h", roomId],
    ["p", pubkey],
  ])
