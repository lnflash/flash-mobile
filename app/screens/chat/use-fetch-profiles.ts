import { useEffect, useMemo } from "react"
import { Event } from "nostr-tools"

import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"

import { useChatContext, useProfileArrivals } from "./chatContext"

/** Profiles are asked for this many people at a time. */
const PROFILE_BATCH = 150

/**
 * Fetches the profiles of everyone in the list into the chat context's
 * `profileMap`, for as long as the caller shows them: one request for all of
 * them, instead of one for each row. Redraws the caller as they arrive; the
 * number returned changes each time, for lists that need telling.
 */
export const useFetchProfiles = (pubkeys: string[]): number => {
  const { profileMap, addEventToProfiles } = useChatContext()
  const wanted = useMemo(() => Array.from(new Set(pubkeys)).sort().join(","), [pubkeys])

  useEffect(() => {
    if (!wanted) return undefined
    const people = wanted.split(",")
    // What another screen already fetched never reaches the callback.
    people.forEach((pubkey) => {
      const known = nostrRuntime.getEvent(`0:${pubkey}`)
      if (known && !profileMap.get(pubkey)) addEventToProfiles(known)
    })
    const keys: string[] = []
    for (let i = 0; i < people.length; i += PROFILE_BATCH) {
      const authors = people.slice(i, i + PROFILE_BATCH)
      const key = `inboxProfiles:${authors.join(",")}`
      keys.push(key)
      nostrRuntime.ensureSubscription(key, { kinds: [0], authors }, (event: Event) =>
        addEventToProfiles(event),
      )
    }
    return () => keys.forEach((key) => nostrRuntime.releaseSubscription(key))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])

  return useProfileArrivals()
}
