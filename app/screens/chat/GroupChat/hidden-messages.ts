import { useEffect, useMemo, useState } from "react"

import { loadJson, saveJson } from "@app/utils/storage"

import type { RoomMessage } from "./protocol"

/**
 * What a user has chosen not to see in group chat: single messages, and
 * everything from some people. Kept on this phone, for each chat key, and
 * known to nobody else.
 */
export type Hidden = { messages: readonly string[]; people: readonly string[] }

const NOTHING_HIDDEN: Hidden = { messages: [], people: [] }
/** The server keeps messages for 90 days, so the oldest ones can be let go. */
const MAX_HIDDEN_MESSAGES = 1000

const storageKey = (userPublicKey: string) => `groupChatHidden:${userPublicKey}`

// The latest list of the key in use, shared by every screen that shows the room.
let current: { userPublicKey: string; hidden: Hidden } | undefined
const listeners = new Set<() => void>()

const textsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((each) => typeof each === "string") : []

const load = async (userPublicKey: string) => {
  const saved = await loadJson(storageKey(userPublicKey))
  // Something was hidden while this was loading: that list is the newer one.
  if (current?.userPublicKey === userPublicKey) return
  current = {
    userPublicKey,
    hidden: { messages: textsOf(saved?.messages), people: textsOf(saved?.people) },
  }
  listeners.forEach((listener) => listener())
}

const change = async (userPublicKey: string, next: (hidden: Hidden) => Hidden) => {
  await load(userPublicKey)
  const hidden = next(current?.hidden ?? NOTHING_HIDDEN)
  current = { userPublicKey, hidden }
  listeners.forEach((listener) => listener())
  await saveJson(storageKey(userPublicKey), hidden)
}

const withOne = (list: readonly string[], added: string) => [
  ...list.filter((each) => each !== added),
  added,
]

export const hideMessage = (userPublicKey: string, id: string) =>
  change(userPublicKey, (hidden) => ({
    ...hidden,
    messages: withOne(hidden.messages, id).slice(-MAX_HIDDEN_MESSAGES),
  }))

export const hidePerson = (userPublicKey: string, pubkey: string) =>
  change(userPublicKey, (hidden) => ({
    ...hidden,
    people: withOne(hidden.people, pubkey),
  }))

export const showEverything = (userPublicKey: string) =>
  change(userPublicKey, () => NOTHING_HIDDEN)

/** The user's hidden list, or undefined until it has been read from the phone. */
export const useHidden = (userPublicKey: string | null): Hidden | undefined => {
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!userPublicKey) return undefined
    const listener = () => redraw((n) => n + 1)
    listeners.add(listener)
    load(userPublicKey)
    return () => {
      listeners.delete(listener)
    }
  }, [userPublicKey])
  return current && current.userPublicKey === userPublicKey ? current.hidden : undefined
}

/** The messages without the hidden ones. None until the hidden list is known. */
export const useVisibleMessages = <Message extends RoomMessage>(
  messages: readonly Message[],
  hidden: Hidden | undefined,
): Message[] =>
  useMemo(() => {
    if (!hidden) return []
    const ids = new Set(hidden.messages)
    const people = new Set(hidden.people)
    return messages.filter(({ id, authorId }) => !ids.has(id) && !people.has(authorId))
  }, [messages, hidden])
