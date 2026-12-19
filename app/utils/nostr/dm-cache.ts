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
 * new checks. Returns [] once the old stores are gone.
 */
export const loadLegacyGiftwraps = async <T>(): Promise<T[]> => {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_WRAPS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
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
