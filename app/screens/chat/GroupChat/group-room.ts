import type { Event } from "nostr-tools"

import type { NostrSigner } from "@app/nostr/signer"

import type { GroupServer } from "./constants"
import {
  CANNOT_SIGN,
  GroupChatError,
  PAGE_SIZE,
  RoomDetails,
  RoomMessage,
  StaffRole,
  draftBan,
  draftMessage,
  draftRemoval,
  isDetails,
  isRemoval,
  isStaffList,
  olderFilter,
  parseDetails,
  parseMessage,
  parseStaff,
  removedIds,
} from "./protocol"
import { ConnectionStatus, RoomConnection } from "./room-connection"

/** How a message of the user's own stands. One the server took has no mark. */
export type ShownMessage = RoomMessage & { sendState?: "pending" | "failed" }

export type RoomState = {
  status: ConnectionStatus
  details: RoomDetails
  staff: ReadonlyMap<string, StaffRole>
  /** Newest first, without the removed ones. */
  messages: readonly ShownMessage[]
  /** The room has messages before the oldest one here, as far as is known. */
  hasOlder: boolean
}

export const EMPTY_ROOM: RoomState = {
  status: { phase: "off" },
  details: { postingOpen: false },
  staff: new Map(),
  messages: [],
  hasOlder: false,
}

/**
 * How long the connection outlives the last screen that showed the room, so
 * going from the inbox into the room does not sign in a second time.
 */
export const LINGER_MS = 20 * 1000
/**
 * The server takes messages up to 10 minutes old. A failed one older than
 * this is signed again with today's time instead of being sent as it was.
 */
const RESEND_WITHIN_SECONDS = 8 * 60
/** How long arriving messages are gathered before one screen update. */
const GATHER_MS = 100

type Outgoing = { event: Event; sendState: "pending" | "failed" }

/**
 * The room as one user sees it on this phone: what the server sent, kept in
 * memory only, and what the user sends. It is connected while a screen shows
 * it and the app is in front.
 */
export class GroupRoom {
  private state: RoomState = EMPTY_ROOM
  private listeners = new Set<() => void>()
  private connection: RoomConnection

  private messages = new Map<string, RoomMessage>()
  private outgoing = new Map<string, Outgoing>()
  private removed = new Set<string>()
  private detailsEvent?: Event
  private staffEvent?: Event
  private loadingOlder = false

  private watchers = 0
  private inFront = true
  private closed = false
  private lingerTimer?: ReturnType<typeof setTimeout>
  private publishTimer?: ReturnType<typeof setTimeout>

  constructor(
    readonly server: GroupServer,
    readonly userPublicKey: string,
    private readonly getSigner: () => Promise<NostrSigner>,
  ) {
    this.connection = new RoomConnection(server, (event) => this.sign(event), {
      onStatus: (status) => this.update({ status }),
      onEvent: (event) => this.take(event),
      onFreshStart: () => {
        this.messages.clear()
        this.update({ hasOlder: false })
      },
      has: (id) =>
        this.messages.has(id) ||
        id === this.detailsEvent?.id ||
        id === this.staffEvent?.id,
    })
  }

  // ----- For the screens -----

  getState = () => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Keeps the room connected until the returned function is called. */
  watch(): () => void {
    this.watchers += 1
    clearTimeout(this.lingerTimer)
    this.connectIfWanted()
    let watching = true
    return () => {
      if (!watching) return
      watching = false
      this.watchers -= 1
      if (this.watchers > 0) return
      this.lingerTimer = setTimeout(() => this.connection.stop(), LINGER_MS)
    }
  }

  setInFront(inFront: boolean) {
    this.inFront = inFront
    if (inFront) this.connectIfWanted()
    else this.connection.stop()
  }

  /** For good: another user or server takes this one's place. */
  close() {
    this.closed = true
    clearTimeout(this.lingerTimer)
    clearTimeout(this.publishTimer)
    this.connection.stop()
    this.listeners.clear()
  }

  retryNow() {
    this.connection.retry()
  }

  networkChanged() {
    this.connection.networkChanged()
  }

  /** Loads the page before the oldest message here. */
  async loadOlder(): Promise<void> {
    if (this.loadingOlder || !this.state.hasOlder) return
    const oldest = this.oldestDate()
    if (oldest === undefined) return
    this.loadingOlder = true
    try {
      // The page includes the oldest date itself, so what is already here
      // from that second does not take the place of older messages.
      const known = Array.from(this.messages.values()).filter(
        (message) => message.createdAt === oldest,
      ).length
      const limit = PAGE_SIZE + known
      const page = await this.connection.fetch(olderFilter(this.server, oldest, limit))
      page.forEach((event) => this.take(event))
      this.update({ hasOlder: page.length >= limit })
    } catch {
      // Not connected: scrolling again asks again.
    } finally {
      this.loadingOlder = false
    }
  }

  // ----- What the user does. Each fails with a GroupChatError. -----

  async send(text: string, replyToId?: string): Promise<void> {
    await this.deliver(await this.sign(draftMessage(this.server.roomId, text, replyToId)))
  }

  /** Sends a failed message again. */
  async resend(id: string): Promise<void> {
    const failed = this.outgoing.get(id)
    if (failed?.sendState !== "failed") return
    const { event } = failed
    const age = Math.floor(Date.now() / 1000) - event.created_at
    if (age <= RESEND_WITHIN_SECONDS) {
      // The same message, so if the first try did arrive it is there once.
      await this.deliver(event)
      return
    }
    const { text, replyToId } = parseMessage(event)
    const again = await this.sign(draftMessage(this.server.roomId, text, replyToId))
    this.outgoing.delete(id)
    await this.deliver(again)
  }

  /** Removes a message for everyone, or a failed one from this phone. */
  async remove(id: string): Promise<void> {
    if (this.outgoing.get(id)?.sendState === "failed") {
      this.outgoing.delete(id)
      this.update({})
      return
    }
    await this.connection.publish(await this.sign(draftRemoval(this.server.roomId, id)))
    this.removed.add(id)
    this.update({})
  }

  /** Takes someone out of the room for good. For staff. */
  async ban(pubkey: string): Promise<void> {
    await this.connection.publish(await this.sign(draftBan(this.server.roomId, pubkey)))
  }

  // ----- Inside -----

  private connectIfWanted() {
    if (this.watchers > 0 && this.inFront && !this.closed) this.connection.start()
  }

  /**
   * Signs as the user this room was opened for, and as nobody else: after a
   * change of account the phone holds another key.
   */
  private async sign(event: Parameters<NostrSigner["signEvent"]>[0]): Promise<Event> {
    const signer = await this.getSigner().catch(() => undefined)
    if (!signer || (await signer.getPublicKey()) !== this.userPublicKey) {
      throw new GroupChatError(CANNOT_SIGN)
    }
    return signer.signEvent(event)
  }

  private async deliver(event: Event): Promise<void> {
    this.outgoing.set(event.id, { event, sendState: "pending" })
    this.update({})
    try {
      await this.connection.publish(event)
      this.outgoing.delete(event.id)
      this.messages.set(event.id, parseMessage(event))
    } catch (error) {
      // It may have come back from the server although its answer did not.
      if (!this.outgoing.has(event.id)) return
      this.outgoing.set(event.id, { event, sendState: "failed" })
      throw error
    } finally {
      this.update({})
    }
  }

  private take(event: Event) {
    if (isDetails(event)) {
      if (!isNewer(event, this.detailsEvent)) return
      this.detailsEvent = event
      this.update({ details: parseDetails(event) })
      return
    }
    if (isStaffList(event)) {
      if (!isNewer(event, this.staffEvent)) return
      this.staffEvent = event
      this.update({ staff: parseStaff(event) })
      return
    }
    if (isRemoval(event)) {
      removedIds(event).forEach((id) => this.removed.add(id))
      this.publish(GATHER_MS)
      return
    }
    if (this.messages.has(event.id)) return
    this.messages.set(event.id, parseMessage(event))
    this.outgoing.delete(event.id)
    this.publish(GATHER_MS)
  }

  private oldestDate(): number | undefined {
    let oldest: number | undefined
    for (const { createdAt } of this.messages.values()) {
      if (oldest === undefined || createdAt < oldest) oldest = createdAt
    }
    return oldest
  }

  private update(change: Partial<RoomState>) {
    const becomesReady =
      change.status?.phase === "ready" && this.state.status.phase !== "ready"
    this.state = { ...this.state, ...change }
    if (becomesReady) {
      // The last page came back full: there may be more before it.
      this.state.hasOlder = this.state.hasOlder || this.messages.size >= PAGE_SIZE
    }
    this.publish()
  }

  /** Tells the screens, once for everything that changes within the wait. */
  private publish(wait = 0) {
    if (this.closed) return
    if (this.publishTimer !== undefined && wait > 0) return
    clearTimeout(this.publishTimer)
    this.publishTimer = setTimeout(() => {
      this.publishTimer = undefined
      this.state = { ...this.state, messages: this.shownMessages() }
      this.listeners.forEach((listener) => listener())
    }, wait)
  }

  private shownMessages(): ShownMessage[] {
    const unsent = Array.from(this.outgoing.values()).map(
      ({ event, sendState }): ShownMessage => ({ ...parseMessage(event), sendState }),
    )
    return [...this.messages.values(), ...unsent]
      .filter((message) => !this.removed.has(message.id))
      .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
  }
}

/**
 * The server replaces its room details; of two versions the later one counts.
 * One with the id of what is held is no other version: its signature was not
 * checked again, so nothing is taken from it.
 */
const isNewer = (event: Event, held: Event | undefined) =>
  !held || (event.id !== held.id && event.created_at > held.created_at)
