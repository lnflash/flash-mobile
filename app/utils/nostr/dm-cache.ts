import AsyncStorage from "@react-native-async-storage/async-storage"
import type { UnsignedEvent } from "nostr-tools"

type Rumor = UnsignedEvent & { id: string }

export type CachedReaction = { emoji: string; reactor: string }

/**
 * What the device remembers of one key's direct messages (NIP-17).
 *
 * - `wrapIds`: every gift wrap already opened (or found unreadable) with this
 *   key, so it is opened once and not again on every launch.
 * - `rumors`: the messages that came out of them.
 * - `reactions`: reactions by the id of the message they are on.
 */
export type DmCache = {
  wrapIds: string[]
  rumors: Rumor[]
  reactions: Record<string, CachedReaction[]>
}

const PREFIX = "nip17_cache_v2:"

/**
 * Stores from before the cache was kept per key. They are read once to carry
 * the message history over, then deleted: they were shared by whichever key
 * was on the device, and their messages were never checked for a forged
 * sender.
 */
const LEGACY_WRAPS_KEY = "giftwraps"
const LEGACY_KEYS = [LEGACY_WRAPS_KEY, "rumors_cache", "reactions_cache"]

const cacheKey = (pubkey: string) => `${PREFIX}${pubkey}`

// A save is only honoured for a cache loaded since the last clearAllDmCaches.
// Without this, a write still queued when the user deletes their data would
// put the messages straight back.
let clearCount = 0
const loadedAt = new Map<string, number>()

export const emptyDmCache = (): DmCache => ({ wrapIds: [], rumors: [], reactions: {} })

export const loadDmCache = async (pubkey: string): Promise<DmCache> => {
  loadedAt.set(pubkey, clearCount)
  try {
    const raw = await AsyncStorage.getItem(cacheKey(pubkey))
    if (!raw) return emptyDmCache()
    const parsed = JSON.parse(raw) as Partial<DmCache>
    return {
      wrapIds: Array.isArray(parsed.wrapIds) ? parsed.wrapIds : [],
      rumors: Array.isArray(parsed.rumors) ? parsed.rumors : [],
      reactions:
        parsed.reactions && typeof parsed.reactions === "object" ? parsed.reactions : {},
    }
  } catch (e) {
    console.error("Error loading the direct message cache:", e)
    return emptyDmCache()
  }
}

export const saveDmCache = async (pubkey: string, cache: DmCache) => {
  if (loadedAt.get(pubkey) !== clearCount) return
  try {
    await AsyncStorage.setItem(cacheKey(pubkey), JSON.stringify(cache))
  } catch (e) {
    console.error("Error saving the direct message cache:", e)
  }
}

/**
 * The gift wraps the old, shared store holds, for a one-time re-open under the
 * new checks. [] when there are none (or the old stores are gone); null when
 * the row is there but cannot be read, which happens on Android once it has
 * grown past what one read can return.
 */
export const loadLegacyGiftwraps = async <T>(): Promise<T[] | null> => {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_WRAPS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * The already-decrypted messages and reactions of the old stores. Only for
 * when the gift wraps themselves cannot be read: these were stored without
 * the sender check, so they are the fallback, not the first choice.
 */
export const loadLegacyDecrypted = async (): Promise<
  Pick<DmCache, "rumors" | "reactions">
> => {
  const read = async (key: string) => {
    try {
      const raw = await AsyncStorage.getItem(key)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }
  const rumors = await read("rumors_cache")
  const reactions = await read("reactions_cache")
  return {
    rumors: Array.isArray(rumors) ? rumors : [],
    reactions: reactions && typeof reactions === "object" ? reactions : {},
  }
}

export const removeLegacyDmStores = async () => {
  try {
    await AsyncStorage.multiRemove(LEGACY_KEYS)
  } catch (e) {
    console.error("Error removing the old direct message stores:", e)
  }
}

/** Removes every key's messages from the device (account deletion, log out). */
export const clearAllDmCaches = async () => {
  clearCount += 1
  try {
    const keys = await AsyncStorage.getAllKeys()
    await AsyncStorage.multiRemove([
      ...keys.filter((key) => key.startsWith(PREFIX)),
      ...LEGACY_KEYS,
    ])
  } catch (e) {
    console.error("Error clearing the direct message caches:", e)
  }
}
