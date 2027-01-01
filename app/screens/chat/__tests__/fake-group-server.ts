import {
  Event,
  EventTemplate,
  Filter,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  matchFilter,
} from "nostr-tools"

import type { GroupServer } from "../GroupChat/constants"

// A group chat server for tests, in memory: it asks for a sign-in on every
// connection, answers nothing before it, and refuses in the words the real one
// uses. Installed in place of the phone's WebSocket.

export type Person = { secret: Uint8Array; pubkey: string }

export const newPerson = (): Person => {
  const secret = generateSecretKey()
  return { secret, pubkey: getPublicKey(secret) }
}

export const seconds = () => Math.floor(Date.now() / 1000)

type Frame = [string, ...unknown[]]
type Draft = { content?: string; at?: number; tags: string[][] }

export class FakeSocket {
  readyState = 0
  onopen?: () => void
  onmessage?: (message: { data: string }) => void
  onclose?: () => void
  /** Everything the app sent. */
  frames: Frame[] = []
  requests = new Map<string, Filter>()
  signedIn = false

  // eslint-disable-next-line no-useless-constructor -- it sets the two fields
  constructor(readonly url: string, private readonly server: FakeGroupServer) {}

  send(text: string) {
    const frame = JSON.parse(text) as Frame
    this.frames.push(frame)
    // Never before send() returns: an answer comes over the network.
    setTimeout(() => this.readyState === 1 && this.server.take(this, frame), 0)
  }

  /**
   * The app hangs up. A phone reports that later, or never. Before the
   * connection is there Android forgets it, and the connection opens.
   */
  close() {
    this.readyState = this.readyState === 0 ? 2 : 3
    this.requests.clear()
  }

  say(...frame: Frame) {
    if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(frame) })
  }

  /** The server, or the network, ends the connection. */
  drop() {
    this.readyState = 3
    this.requests.clear()
    this.onclose?.()
  }

  sent(type: string) {
    return this.frames.filter(([first]) => first === type)
  }
}

export class FakeGroupServer {
  readonly key = newPerson()
  readonly admin = newPerson()
  readonly moderator = newPerson()
  readonly server: GroupServer = {
    url: "wss://groups.example.com",
    relayPubkeys: [this.key.pubkey],
    roomId: "room",
  }
  sockets: FakeSocket[] = []
  events: Event[] = []

  /** Nobody can connect. */
  down = false
  /** How long it takes until a connection is there. */
  opensAfter = 0
  /** Connections open, and then nothing is ever answered. */
  silent = false
  /** The answer to a sign-in, when it is not yes. */
  signInRefusal?: string
  /** What every request is refused with. */
  requestRefusal?: string
  /** The answer to a published event, when it is not yes. */
  publishRefusal?: string

  private original = globalThis.WebSocket

  install() {
    const connect = (url: string) => {
      const socket = new FakeSocket(url, this)
      this.sockets.push(socket)
      setTimeout(() => {
        if (this.down) {
          socket.drop()
          return
        }
        socket.readyState = 1
        socket.onopen?.()
        if (!this.silent) socket.say("AUTH", `challenge-${this.sockets.length}`)
      }, this.opensAfter)
      return socket
    }
    globalThis.WebSocket = jest.fn(connect) as unknown as typeof WebSocket
    this.setRoom()
  }

  uninstall() {
    globalThis.WebSocket = this.original
  }

  get socket(): FakeSocket {
    return this.sockets[this.sockets.length - 1]
  }

  setRoom({
    name = "Flash Community",
    posting = "staff",
    signer = this.key,
    at = seconds(),
  } = {}) {
    this.deliver(
      this.sign(signer, 39000, {
        at,
        tags: [
          ["d", "room"],
          ["name", name],
          ["about", "News"],
          ["posting", posting],
        ],
      }),
    )
    this.deliver(
      this.sign(signer, 39001, {
        at,
        tags: [
          ["d", "room"],
          ["p", this.admin.pubkey, "admin"],
          ["p", this.moderator.pubkey, "moderator"],
        ],
      }),
    )
  }

  sign(by: Person, kind: number, { content = "", at = seconds(), tags }: Draft): Event {
    // eslint-disable-next-line camelcase
    return finalizeEvent({ kind, content, created_at: at, tags }, by.secret)
  }

  /** A message in the room, as the server passes it on. */
  message(by: Person, text: string, at = seconds()): Event {
    const event = this.sign(by, 9, { content: text, at, tags: [["h", "room"]] })
    this.deliver(event)
    return event
  }

  removal(...ids: string[]): Event {
    this.events = this.events.filter((event) => !ids.includes(event.id))
    const tags = [["h", "room"], ...ids.map((id) => ["e", id])]
    const event = this.sign(this.admin, 9005, { tags })
    this.deliver(event)
    return event
  }

  deliver(event: Event) {
    this.events.push(event)
    for (const socket of this.sockets) {
      for (const [id, filter] of Array.from(socket.requests)) {
        if (matchFilter(filter, event)) socket.say("EVENT", id, event)
      }
    }
  }

  take(socket: FakeSocket, [type, first, second]: Frame) {
    if (this.silent) return
    if (type === "AUTH") {
      const { id } = first as Event
      socket.signedIn = this.signInRefusal === undefined
      socket.say("OK", id, socket.signedIn, this.signInRefusal ?? "")
    } else if (type === "REQ") {
      this.answer(socket, String(first), second as Filter)
    } else if (type === "CLOSE") {
      socket.requests.delete(String(first))
    } else if (type === "EVENT") {
      const event = first as Event
      if (this.publishRefusal === undefined) this.deliver(event)
      const taken = this.publishRefusal === undefined
      socket.say("OK", event.id, taken, this.publishRefusal ?? "")
    }
  }

  private answer(socket: FakeSocket, id: string, filter: Filter) {
    const refusal = socket.signedIn ? this.requestRefusal : "auth-required: sign-in"
    if (refusal !== undefined) {
      socket.say("CLOSED", id, refusal)
      return
    }
    socket.requests.set(id, filter)
    const found = this.events
      .filter((event) => matchFilter(filter, event))
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, filter.limit ?? 200)
    found.forEach((event) => socket.say("EVENT", id, event))
    socket.say("EOSE", id)
  }
}

/** The signer of the app, for this person. */
export const signerOf = (person: Person) => async () => ({
  getPublicKey: async () => person.pubkey,
  signEvent: async (event: EventTemplate) => finalizeEvent(event, person.secret),
})
