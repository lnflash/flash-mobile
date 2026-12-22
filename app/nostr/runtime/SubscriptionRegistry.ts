import { Filter, Event } from "nostr-tools"
import { RelayManager } from "./RelayManager"
import { SubCloser } from "nostr-tools/abstract-pool"

// NIP-17 allows gift wrap created_at to be randomized up to 2 days in the past,
// so on reconnect we backfill this full window to avoid missing any events.
const RECONNECT_SINCE_WINDOW = 2 * 24 * 60 * 60

type SubscriptionEntry = {
  filter: Filter
  closer: SubCloser
  refCount: number
  onEvent: (event: Event) => void
  onEose?: () => void
  relays?: string[]
  // Which of the entry's subscriptions is the live one. A replaced one closing
  // must not start another.
  generation: number
  // The relays have sent everything they had stored. Until then a replacement
  // must ask for all of it again, not only for the last days.
  historyLoaded: boolean
}

export class SubscriptionRegistry {
  private subs = new Map<string, SubscriptionEntry>()

  constructor(private relayManager: RelayManager) {}

  ensure(
    key: string,
    filter: Filter,
    onEvent: (event: Event) => void,
    onEose?: () => void,
    relays?: string[],
  ) {
    const existing = this.subs.get(key)

    if (existing) {
      existing.refCount++
      return
    }

    const entry: SubscriptionEntry = {
      filter,
      closer: null as unknown as SubCloser, // set immediately by _subscribe below
      refCount: 1,
      onEvent,
      onEose,
      relays,
      generation: 0,
      historyLoaded: false,
    }
    this.subs.set(key, entry)
    this._subscribe(key, entry)
  }

  release(key: string) {
    const sub = this.subs.get(key)
    if (!sub) return

    sub.refCount--
    if (sub.refCount <= 0) {
      // Delete before close so the onclose handler does not trigger a reconnect
      this.subs.delete(key)
      sub.closer.close()
    }
  }

  restore() {
    for (const [key, entry] of this.subs.entries()) {
      this._subscribe(key, entry, true)
    }
  }

  clear() {
    // Clear map before closing so onclose handlers do not trigger reconnects
    const entries = Array.from(this.subs.values())
    this.subs.clear()
    entries.forEach((s) => s.closer.close())
  }

  private _subscribe(key: string, entry: SubscriptionEntry, isReconnect = false) {
    // On reconnect, backfill the past 2 days to cover NIP-17's created_at randomization window
    const filter: Filter =
      isReconnect && entry.historyLoaded
        ? {
            ...entry.filter,
            since: Math.floor(Date.now() / 1000) - RECONNECT_SINCE_WINDOW,
          }
        : entry.filter

    entry.generation += 1
    const { generation } = entry
    const replaced = entry.closer

    const closer = this.relayManager.subscribe(
      filter,
      {
        onevent: entry.onEvent,
        onclose: () => {
          // Only reconnect if this was an unexpected drop, not an intentional release/clear
          if (this.subs.get(key) === entry && entry.generation === generation) {
            this._subscribe(key, entry, true)
          }
        },
        oneose: () => {
          // Closing a replaced subscription also reports this.
          if (entry.generation === generation) entry.historyLoaded = true
          entry.onEose?.()
        },
      },
      entry.relays,
    )

    entry.closer = closer
    // Without this, coming back to the foreground left the earlier one open
    // with nothing holding it, and release() could never close it.
    replaced?.close()
  }
}
