import {
  Event,
  EventTemplate,
  Filter,
  matchFilter,
  nip42,
  verifyEvent,
} from "nostr-tools"

import type { GroupServer } from "./constants"
import {
  CANNOT_SIGN,
  GroupChatError,
  MAX_PAGE,
  Refusal,
  StandingRequest,
  UNREACHABLE,
  parseRefusal,
  standingFilters,
} from "./protocol"

// The app's one connection to the group chat server.
//
// The server answers nothing before a sign-in and says why it refuses, so
// this signs in on the server's challenge first, then asks. What to do after
// a refusal depends on its reason: the library's pool, which the rest of chat
// uses, reads no reasons, and against a server that refuses it would sign in
// again and again without a pause.

export type ConnectionStatus =
  /** Nobody is looking, or the app is in the background. */
  | { phase: "off" }
  /** Connecting or signing in, or waiting to try again after `failures` tries. */
  | { phase: "connecting"; failures: number }
  /** Signed in, and everything asked for has arrived. */
  | { phase: "ready" }
  /** Refused, for a reason that trying again by itself would not change. */
  | { phase: "refused"; refusal: Refusal }

export type ConnectionHandlers = {
  onStatus: (status: ConnectionStatus) => void
  /** A checked event that one of the standing requests asked for. */
  onEvent: (event: Event) => void
  /** The room's last page is about to be loaded from nothing: drop what is held. */
  onFreshStart: () => void
  /** Whether the event is known already, so its signature need not be checked again. */
  has: (eventId: string) => boolean
}

/** Signs as the user. Fails when the key on this phone is no longer theirs. */
export type SignEvent = (event: EventTemplate) => Promise<Event>

/** From opening the socket, or asking again, until everything has arrived. */
export const LOAD_TIMEOUT_MS = 20 * 1000
/** The server answers everything within 3 seconds. */
export const ANSWER_TIMEOUT_MS = 6 * 1000
/** A lost connection is not always reported, so the app asks now and then. */
export const PING_EVERY_MS = 30 * 1000
export const PING_TIMEOUT_MS = 10 * 1000
export const RETRY_FIRST_MS = 2 * 1000
export const RETRY_MAX_MS = 60 * 1000
/**
 * A try this young is not dropped for another network. One change brings
 * several reports within moments: each screen's own, and the API in reach.
 */
export const JUST_TRIED_MS = 1000
/** A connection that worked this long was fine, and the waits start over. */
export const HEALTHY_AFTER_MS = 30 * 1000

const STANDING: readonly StandingRequest[] = ["details", "removals", "messages"]
const NOBODYS_EVENT = "a".repeat(64)

type Request = {
  filter: Filter
  onEvent: (event: Event) => void
  onEnd: () => void
  onRefused: (refusal: Refusal) => void
  /** The connection went before there was an answer. */
  onLost?: () => void
}

type Waiting = {
  resolve: () => void
  reject: (error: GroupChatError) => void
  timer: ReturnType<typeof setTimeout>
}

export class RoomConnection {
  private running = false
  private status: ConnectionStatus = { phase: "off" }
  private socket?: WebSocket
  private requests = new Map<string, Request>()
  private serial = 0
  /** The standing requests that are open, by what they ask for. */
  private standing = new Map<StandingRequest, { id: string; loaded: boolean }>()
  private publishing = new Map<string, Waiting>()

  /**
   * The newest date of anything loaded, counted only once a load is complete:
   * the server sends the newest first, so after half a load the older half is
   * still missing.
   */
  private newestSeen?: number
  private newestArrived = 0
  /** How much of the current load has arrived for each standing request. */
  private arrived = new Map<StandingRequest, number>()

  /** What the server last said about the connection as a whole. */
  private notice?: Refusal
  private failures = 0
  private triedAt = 0
  private readyAt?: number
  private loadTimer?: ReturnType<typeof setTimeout>
  private retryTimer?: ReturnType<typeof setTimeout>
  private pingTimer?: ReturnType<typeof setTimeout>

  // eslint-disable-next-line no-useless-constructor -- it sets the three fields
  constructor(
    private readonly server: GroupServer,
    private readonly sign: SignEvent,
    private readonly handlers: ConnectionHandlers,
  ) {}

  start() {
    if (this.running) return
    this.running = true
    this.failures = 0
    this.connect()
  }

  stop() {
    if (!this.running) return
    this.running = false
    this.hangUp()
    this.setStatus({ phase: "off" })
  }

  /** Tries now: after a refusal, or without waiting out the pause. */
  retry() {
    if (!this.running || this.status.phase === "ready") return
    // A try that is under way is left alone.
    if (this.socket && this.retryTimer === undefined) return
    this.connect()
  }

  /**
   * The phone is on another network, or on one again: tries now, and the waits
   * start over. A try under way is dropped, because it hangs when it began on
   * a network that leads nowhere. A connection that worked has to show that it
   * still does. A refusal has nothing to do with the network and stands.
   */
  networkChanged() {
    if (this.status.phase === "connecting") {
      this.failures = 0
      if (this.socket && Date.now() - this.triedAt < JUST_TRIED_MS) return
      this.connect()
    } else if (this.status.phase === "ready") this.pingLater(0)
  }

  /** Hands an event to the server. Resolves once the server has taken it. */
  publish(event: Event): Promise<void> {
    if (this.status.phase !== "ready") {
      return Promise.reject(new GroupChatError(UNREACHABLE))
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.publishing.delete(event.id)
        reject(new GroupChatError(UNREACHABLE))
      }, ANSWER_TIMEOUT_MS)
      this.publishing.set(event.id, { resolve, reject, timer })
      this.send(["EVENT", event])
    })
  }

  /** Asks once, and resolves with everything the server had. */
  fetch(filter: Filter): Promise<Event[]> {
    if (this.status.phase !== "ready") {
      return Promise.reject(new GroupChatError(UNREACHABLE))
    }
    return new Promise((resolve, reject) => {
      const events: Event[] = []
      const timer = setTimeout(() => {
        this.closeRequest(id)
        reject(new GroupChatError(UNREACHABLE))
      }, ANSWER_TIMEOUT_MS)
      const id = this.request({
        filter,
        onEvent: (event) => events.push(event),
        onEnd: () => {
          clearTimeout(timer)
          this.closeRequest(id)
          resolve(events)
        },
        onRefused: (refusal) => {
          clearTimeout(timer)
          reject(new GroupChatError(refusal))
        },
        onLost: () => {
          clearTimeout(timer)
          reject(new GroupChatError(UNREACHABLE))
        },
      })
    })
  }

  // ----- Connecting and signing in -----

  private connect() {
    this.hangUp()
    this.setStatus({ phase: "connecting", failures: this.failures })

    const socket = new WebSocket(this.server.url)
    this.socket = socket
    this.triedAt = Date.now()
    let signingIn = false
    let authId: string | undefined

    this.limitLoad()

    const signIn = async (challenge: string) => {
      let auth: Event
      try {
        auth = await this.sign(nip42.makeAuthEvent(this.server.url, challenge))
      } catch (err) {
        console.warn("[GroupChat] could not sign in:", err)
        if (this.socket === socket) this.refuse(CANNOT_SIGN)
        return
      }
      if (this.socket !== socket) return
      authId = auth.id
      this.send(["AUTH", auth])
    }

    socket.onmessage = ({ data }: { data?: unknown }) => {
      if (this.socket !== socket) return
      const frame = parseFrame(data)
      if (!frame) return
      const [type, first, second, third] = frame
      if (type === "AUTH" && typeof first === "string") {
        // One sign-in for each connection, whatever else the server sends.
        if (signingIn) return
        signingIn = true
        signIn(first)
        return
      }
      if (type === "OK" && authId !== undefined && first === authId) {
        if (second === true) this.openStanding()
        else this.refuse(parseRefusal(third))
        return
      }
      this.receive(frame)
    }
    // React Native on Android forgets a close() that comes before the
    // connection is there, and it would stay open with nobody using it.
    socket.onopen = () => {
      if (this.socket !== socket) socket.close()
    }
    // A failed socket reports an error and then that it closed.
    socket.onclose = () => {
      if (this.socket === socket) this.lost()
    }
  }

  private receive([type, first, second, third]: unknown[]) {
    switch (type) {
      case "EVENT":
        return this.receiveEvent(first, second)
      case "EOSE":
        return this.requests.get(String(first))?.onEnd()
      case "CLOSED": {
        const request = this.requests.get(String(first))
        this.requests.delete(String(first))
        return request?.onRefused(parseRefusal(second))
      }
      case "OK":
        return this.receiveAnswer(String(first), second === true, third)
      case "NOTICE": {
        // The server says why before it closes the connection.
        const notice = parseRefusal(first)
        if (notice.code !== "other") this.notice = notice
        return undefined
      }
      default:
        return undefined
    }
  }

  private receiveEvent(requestId: unknown, candidate: unknown) {
    const request = this.requests.get(String(requestId))
    if (!request || !candidate || typeof candidate !== "object") return
    const event = candidate as Event
    try {
      if (!matchFilter(request.filter, event)) return
      // The check costs a phone a noticeable moment for each event.
      if (!this.handlers.has(event.id) && !verifyEvent(event)) return
    } catch {
      return
    }
    request.onEvent(event)
  }

  private receiveAnswer(eventId: string, taken: boolean, reason: unknown) {
    const waiting = this.publishing.get(eventId)
    if (!waiting) return
    this.publishing.delete(eventId)
    clearTimeout(waiting.timer)
    const refusal = parseRefusal(reason)
    if (taken || refusal.code === "alreadyDone") waiting.resolve()
    else waiting.reject(new GroupChatError(refusal))
  }

  // ----- The standing requests -----

  private limitLoad() {
    clearTimeout(this.loadTimer)
    this.loadTimer = setTimeout(() => this.lost(), LOAD_TIMEOUT_MS)
  }

  /** Opens those of the standing requests that are not open. */
  private openStanding() {
    const missing = STANDING.filter((name) => !this.standing.has(name))
    if (this.newestSeen === undefined && missing.includes("messages")) {
      this.newestArrived = 0
      this.handlers.onFreshStart()
    }
    const filters = standingFilters(this.server, this.newestSeen)
    for (const name of missing) {
      this.arrived.set(name, 0)
      const id = this.request({
        filter: filters[name],
        onEvent: (event) => this.takeStanding(name, event),
        onEnd: () => this.standingLoaded(name),
        onRefused: (refusal) => {
          this.standing.delete(name)
          if (refusal.transient) this.tryAgainLater()
          else this.refuse(refusal)
        },
      })
      this.standing.set(name, { id, loaded: false })
    }
  }

  private takeStanding(name: StandingRequest, event: Event) {
    this.arrived.set(name, (this.arrived.get(name) ?? 0) + 1)
    if (name !== "details") {
      this.newestArrived = Math.max(this.newestArrived, event.created_at)
      if (this.status.phase === "ready") this.newestSeen = this.newestArrived
    }
    this.handlers.onEvent(event)
  }

  private standingLoaded(name: StandingRequest) {
    const request = this.standing.get(name)
    if (!request || request.loaded) return
    request.loaded = true
    // As much as the server ever sends at once: there may be more between
    // what was held and what arrived. Start over from the last page.
    if (
      name !== "details" &&
      this.newestSeen !== undefined &&
      (this.arrived.get(name) ?? 0) >= MAX_PAGE
    ) {
      this.newestSeen = undefined
      this.connect()
      return
    }
    if (STANDING.every((each) => this.standing.get(each)?.loaded)) this.becomeReady()
  }

  private becomeReady() {
    clearTimeout(this.loadTimer)
    if (this.newestArrived > 0) this.newestSeen = this.newestArrived
    this.readyAt = Date.now()
    this.setStatus({ phase: "ready" })
    this.pingLater()
  }

  private pingLater(wait = PING_EVERY_MS) {
    // One at a time: an answer can come after the requests were opened again.
    clearTimeout(this.pingTimer)
    this.pingTimer = setTimeout(() => {
      this.pingTimer = setTimeout(() => this.lost(), PING_TIMEOUT_MS)
      const answered = () => {
        clearTimeout(this.pingTimer)
        this.pingLater()
      }
      const id = this.request({
        filter: { ids: [NOBODYS_EVENT], limit: 0 },
        onEvent: () => undefined,
        onEnd: () => {
          this.closeRequest(id)
          answered()
        },
        onRefused: answered,
      })
    }, wait)
  }

  // ----- Ending and trying again -----

  /** The connection ended without this side asking for it. */
  private lost() {
    if (!this.running) return
    const { notice } = this
    // A wait that has begun goes on, and connects when it is over.
    this.hangUp({ keepWaiting: true })
    if (notice && !notice.transient) this.refuse(notice)
    else this.tryAgainLater()
  }

  private refuse(refusal: Refusal) {
    this.hangUp()
    this.setStatus({ phase: "refused", refusal })
  }

  /**
   * After a wait, asks again on the open connection, or connects when there is
   * none. Each wait is twice the last one, plus up to half of it, so phones
   * that were cut off together do not all return at once.
   */
  private tryAgainLater() {
    if (this.retryTimer !== undefined) return
    if (this.readyAt !== undefined && Date.now() - this.readyAt >= HEALTHY_AFTER_MS) {
      this.failures = 0
    }
    this.readyAt = undefined
    const wait = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** this.failures)
    this.failures += 1
    clearTimeout(this.loadTimer)
    clearTimeout(this.pingTimer)
    this.setStatus({ phase: "connecting", failures: this.failures })
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      if (!this.socket) {
        this.connect()
        return
      }
      this.limitLoad()
      this.openStanding()
    }, wait * (1 + Math.random() / 2))
  }

  /** Drops the socket and everything that was waiting on it. */
  private hangUp({ keepWaiting = false } = {}) {
    const { socket } = this
    this.socket = undefined
    this.notice = undefined
    clearTimeout(this.loadTimer)
    clearTimeout(this.pingTimer)
    if (!keepWaiting) {
      clearTimeout(this.retryTimer)
      this.retryTimer = undefined
    }
    this.standing.clear()
    const requests = Array.from(this.requests.values())
    this.requests.clear()
    const publishing = Array.from(this.publishing.values())
    this.publishing.clear()
    // While it is still connecting, its onopen does this.
    socket?.close()

    requests.forEach((request) => request.onLost?.())
    publishing.forEach(({ timer, reject }) => {
      clearTimeout(timer)
      reject(new GroupChatError(UNREACHABLE))
    })
  }

  // ----- Frames -----

  private request(request: Request): string {
    this.serial += 1
    const id = `r${this.serial}`
    this.requests.set(id, request)
    this.send(["REQ", id, request.filter])
    return id
  }

  private closeRequest(id: string) {
    if (this.requests.delete(id)) this.send(["CLOSE", id])
  }

  private send(frame: unknown[]) {
    if (this.socket?.readyState !== 1) return
    this.socket.send(JSON.stringify(frame))
  }

  private setStatus(status: ConnectionStatus) {
    this.status = status
    this.handlers.onStatus(status)
  }
}

const parseFrame = (data: unknown): unknown[] | undefined => {
  if (typeof data !== "string") return undefined
  try {
    const frame: unknown = JSON.parse(data)
    return Array.isArray(frame) ? frame : undefined
  } catch {
    return undefined
  }
}
