import { Filter, Event } from "nostr-tools"
import { RelayManager } from "./RelayManager"
import { SubCloser } from "nostr-tools/abstract-pool"

// NIP-17 allows gift wrap created_at to be randomized up to 2 days in the past,
// so on reconnect we backfill this full window to avoid missing any events.
const RECONNECT_SINCE_WINDOW = 2 * 24 * 60 * 60

// A subscription that closes by itself is started again after a wait: about a
// second at first, twice as long after each close in a row, a minute at most.
export const RETRY_FIRST_MS = 1000
export const RETRY_MAX_MS = 60 * 1000
// Each wait is moved by up to a fifth either way, so subscriptions that closed
// together do not all come back in the same instant.
const RETRY_JITTER = 0.2
// A subscription that stayed open this long was working, and the wait starts
// over. The pool gives up on a relay it cannot reach after 3 seconds, so a
// subscription that no relay accepted has closed well before this.
export const HEALTHY_AFTER_MS = 10 * 1000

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
  // The relays have sent the live subscription everything they had stored.
  caughtUp: boolean
  // Until when the entry had such a subscription, in ms. Before it has had
  // one, a replacement must ask for all of the history again, not only for
  // the last days.
  loadedUntil?: number
  // How long the next retry waits.
  retryMs: number
  // The retry that is waiting, if one is. Never more than one.
  retryTimer?: ReturnType<typeof setTimeout>
}

export class SubscriptionRegistry {
  private subs = new Map<string, SubscriptionEntry>()
  // When the app left the foreground, in ms. Not set while it is in front.
  private pausedAt?: number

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
      caughtUp: false,
      retryMs: RETRY_FIRST_MS,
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
      this._cancelRetry(sub)
      sub.closer.close()
    }
  }

  /**
   * The app left the foreground. A subscription that closes from now on is
   * not started again, and no retry stays waiting: restore() starts them all.
   */
  pause() {
    if (this.pausedAt === undefined) this.pausedAt = Date.now()
    for (const entry of this.subs.values()) this._cancelRetry(entry)
  }

  /** The app is in front again: subscribe now, whatever wait was running. */
  restore() {
    // What was up to date counts as that until the app left, not until now.
    for (const entry of this.subs.values()) this._noteStopped(entry)
    this.pausedAt = undefined
    for (const [key, entry] of this.subs.entries()) {
      entry.retryMs = RETRY_FIRST_MS
      this._subscribe(key, entry, true)
    }
  }

  /**
   * The phone is on another network, or on one again: what was waiting to try
   * again does so now, and the waits start over. What works is left alone.
   */
  hurry() {
    if (this.pausedAt !== undefined) return
    for (const [key, entry] of this.subs.entries()) {
      if (!entry.caughtUp) entry.retryMs = RETRY_FIRST_MS
      if (entry.retryTimer !== undefined) this._subscribe(key, entry, true)
    }
  }

  clear() {
    // Clear map before closing so onclose handlers do not trigger reconnects
    const entries = Array.from(this.subs.values())
    this.subs.clear()
    // Nothing is left for restore() to start, so nothing waits for it either.
    this.pausedAt = undefined
    entries.forEach((s) => {
      this._cancelRetry(s)
      s.closer.close()
    })
  }

  private _subscribe(key: string, entry: SubscriptionEntry, isReconnect = false) {
    // This subscription takes the place of the live one and of a waiting retry.
    this._cancelRetry(entry)
    this._noteStopped(entry)

    // On reconnect, backfill from 2 days before the entry was last up to date,
    // to cover NIP-17's created_at randomization window
    const filter: Filter =
      isReconnect && entry.loadedUntil !== undefined
        ? {
            ...entry.filter,
            since: Math.floor(entry.loadedUntil / 1000) - RECONNECT_SINCE_WINDOW,
          }
        : entry.filter

    entry.generation += 1
    const { generation } = entry
    const replaced = entry.closer
    const openedAt = Date.now()
    // True until the end of the turn in which this subscription's
    // end-of-stored-events arrived.
    let eoseThisTurn = false

    const closer = this.relayManager.subscribe(
      filter,
      {
        onevent: entry.onEvent,
        onclose: () => {
          // Only retry if this was an unexpected drop, not an intentional release/clear
          if (this.subs.get(key) !== entry || entry.generation !== generation) return
          if (entry.retryTimer !== undefined) return
          // The pool also reports end-of-stored-events for a relay it could
          // not reach or that refused. When that was every relay, the close
          // follows in the same turn, and nothing stored has arrived.
          if (eoseThisTurn) entry.caughtUp = false
          this._noteStopped(entry)
          // In the background: restore() subscribes again.
          if (this.pausedAt !== undefined) return
          if (Date.now() - openedAt >= HEALTHY_AFTER_MS) entry.retryMs = RETRY_FIRST_MS
          this._retryLater(key, entry)
        },
        oneose: () => {
          // Closing a replaced subscription also reports this.
          if (entry.generation === generation) {
            entry.caughtUp = true
            eoseThisTurn = true
            Promise.resolve().then(() => {
              eoseThisTurn = false
            })
          }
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

  /** Subscribes again after the entry's wait, and makes the next wait longer. */
  private _retryLater(key: string, entry: SubscriptionEntry) {
    const { generation } = entry
    const jitter = 1 + RETRY_JITTER * (2 * Math.random() - 1)
    const wait = Math.min(RETRY_MAX_MS, entry.retryMs * jitter)
    entry.retryMs = Math.min(RETRY_MAX_MS, entry.retryMs * 2)

    entry.retryTimer = setTimeout(() => {
      entry.retryTimer = undefined
      // Released, cleared or replaced since: nothing to do.
      if (this.subs.get(key) !== entry || entry.generation !== generation) return
      this._subscribe(key, entry, true)
    }, wait)
  }

  /** The entry's live subscription is no more: keep until when it was up to date. */
  private _noteStopped(entry: SubscriptionEntry) {
    if (!entry.caughtUp) return
    entry.caughtUp = false
    // In the background a connection can end without the app being told, so
    // the subscription counts as up to date only until the app went there.
    entry.loadedUntil = this.pausedAt ?? Date.now()
  }

  private _cancelRetry(entry: SubscriptionEntry) {
    if (entry.retryTimer === undefined) return
    clearTimeout(entry.retryTimer)
    entry.retryTimer = undefined
  }
}
