/**
 * Group chat's connection and room, against an in-memory server that behaves
 * as ours does: nothing is asked before the sign-in, what a refusal says
 * decides whether the app tries again, and the room's details count only when
 * the server's own key signed them.
 */
import type { NostrSigner } from "@app/nostr/signer"

import { GroupRoom, LINGER_MS } from "../GroupChat/group-room"
import { GroupChatError, parseRefusal } from "../GroupChat/protocol"
import {
  LOAD_TIMEOUT_MS,
  PING_EVERY_MS,
  PING_TIMEOUT_MS,
  RETRY_MAX_MS,
} from "../GroupChat/room-connection"
import {
  FakeGroupServer,
  Person,
  newPerson,
  seconds,
  signerOf,
} from "./fake-group-server"

const START = new Date("2027-01-10T12:00:00Z")

let server: FakeGroupServer
let customer: Person
let rooms: GroupRoom[]

const setServer = (change: Partial<FakeGroupServer>) => Object.assign(server, change)
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms)
/** Long enough for a connection, a sign-in and a screen update. */
const settle = () => pass(200)

const openRoom = (person: Person = customer, signer = signerOf(person)) => {
  const room = new GroupRoom(
    server.server,
    person.pubkey,
    signer as unknown as () => Promise<NostrSigner>,
  )
  rooms.push(room)
  const leave = room.watch()
  return { room, leave }
}
const connected = async (person: Person = customer) => {
  const opened = openRoom(person)
  await settle()
  expect(opened.room.getState().status).toEqual({ phase: "ready" })
  return opened
}
const texts = (room: GroupRoom) => room.getState().messages.map(({ text }) => text)
const codeOf = async (action: Promise<void>) => {
  try {
    await action
    return "done"
  } catch (error) {
    return (error as GroupChatError).refusal.code
  }
}

beforeEach(() => {
  jest.useFakeTimers({ now: START })
  // No spread: every wait is exactly as long as the rule says.
  jest.spyOn(Math, "random").mockReturnValue(0)
  server = new FakeGroupServer()
  server.install()
  customer = newPerson()
  rooms = []
})
afterEach(() => {
  rooms.forEach((room) => room.close())
  server.uninstall()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

describe("signing in", () => {
  it("asks for nothing until the server has said yes", async () => {
    const { room } = openRoom()
    await settle()

    const kinds = server.socket.frames.map(([type]) => type)
    expect(kinds).toEqual(["AUTH", "REQ", "REQ", "REQ"])
    const [, auth] = server.socket.frames[0] as [
      string,
      { kind: number; tags: string[][] },
    ]
    expect(auth.kind).toBe(22242)
    expect(auth.tags).toEqual([
      ["relay", "wss://groups.example.com"],
      ["challenge", "challenge-1"],
    ])
    expect(room.getState().status).toEqual({ phase: "ready" })
  })

  it("signs once for each connection, however often the server asks", async () => {
    await connected()
    server.socket.say("AUTH", "another")
    await settle()

    expect(server.socket.sent("AUTH")).toHaveLength(1)
  })

  const final: [string, string][] = [
    ["restricted: not-linked: link this key to your account", "notLinked"],
    ["restricted: account-not-active: this account is not active", "notActive"],
    ["blocked: banned: you were removed from this room", "banned"],
    ["restricted: too-many-sessions: close another", "tooManyDevices"],
    ["something nobody has heard of", "other"],
  ]
  final.forEach(([reason, code]) => {
    it(`stops at "${reason.slice(
      0,
      32,
    )}", and tries again only when told to`, async () => {
      setServer({ requestRefusal: reason })
      const { room } = openRoom()
      await settle()

      expect(room.getState().status).toEqual({
        phase: "refused",
        refusal: { code, transient: false },
      })
      await pass(10 * 60 * 1000)
      expect(server.sockets).toHaveLength(1)

      setServer({ requestRefusal: undefined })
      room.retryNow()
      await settle()
      expect(room.getState().status).toEqual({ phase: "ready" })
    })
  })

  it("stops when the server does not take the sign-in", async () => {
    setServer({ signInRefusal: "error: failed to authenticate: bad relay" })
    const { room } = openRoom()
    await settle()

    expect(room.getState().status).toMatchObject({ refusal: { code: "signInFailed" } })
    expect(server.socket.sent("REQ")).toEqual([])
  })

  it("never signs as anyone but the user the room was opened for", async () => {
    const { room } = openRoom(customer, signerOf(newPerson()))
    await settle()

    expect(server.socket.frames).toEqual([])
    expect(room.getState().status).toMatchObject({ refusal: { code: "signInFailed" } })
  })

  it("stops when the phone has no key any more", async () => {
    const { room } = openRoom(customer, async () => {
      throw new Error("no key")
    })
    await settle()

    expect(server.socket.frames).toEqual([])
    expect(room.getState().status).toMatchObject({ refusal: { code: "signInFailed" } })
  })
})

describe("trying again", () => {
  it("waits twice as long each time, up to a minute, and says how often it tried", async () => {
    setServer({ down: true })
    const { room } = openRoom()
    await pass(1)
    for (const [index, wait] of [2, 4, 8, 16, 32, 60, 60].entries()) {
      expect(room.getState().status).toEqual({ phase: "connecting", failures: index + 1 })
      await pass(wait * 1000 - 2)
      expect(server.sockets).toHaveLength(index + 1)
      await pass(2)
      expect(server.sockets).toHaveLength(index + 2)
      await pass(1)
    }

    setServer({ down: false })
    await pass(RETRY_MAX_MS + 200)
    expect(room.getState().status).toEqual({ phase: "ready" })
  })

  it("tries at once on another network, and the waits start over", async () => {
    setServer({ down: true })
    const { room } = openRoom()
    await pass(1)
    for (const wait of [2, 4, 8, 16]) await pass(wait * 1000 + 1)
    expect(server.sockets).toHaveLength(5)

    // Often a moment before the server can be reached.
    room.networkChanged()
    await pass(1)
    expect(server.sockets).toHaveLength(6)
    expect(room.getState().status).toEqual({ phase: "connecting", failures: 1 })

    setServer({ down: false })
    await pass(2000)
    expect(server.sockets).toHaveLength(7)
    await pass(200)
    expect(room.getState().status).toEqual({ phase: "ready" })
  })

  it("drops a try that hangs when the phone moves to another network", async () => {
    setServer({ silent: true })
    const { room } = openRoom()
    await pass(3000)
    expect(server.sockets).toHaveLength(1)

    setServer({ silent: false })
    room.networkChanged()
    await pass(200)
    expect(server.sockets[0].readyState).toBe(3)
    expect(server.sockets).toHaveLength(2)
    expect(room.getState().status).toEqual({ phase: "ready" })
  })

  it("closes a connection it gave up on as soon as that opens", async () => {
    setServer({ opensAfter: 5000 })
    const { room } = openRoom()
    await pass(3000)
    setServer({ opensAfter: 0 })
    room.networkChanged()
    await pass(200)
    expect(room.getState().status).toEqual({ phase: "ready" })
    expect(server.sockets[0].readyState).not.toBe(3)

    await pass(3000)
    expect(server.sockets[0].readyState).toBe(3)
    expect(server.sockets[0].frames).toEqual([])
    expect(room.getState().status).toEqual({ phase: "ready" })
    expect(server.sockets).toHaveLength(2)
  })

  it("takes several reports of one change as one", async () => {
    setServer({ down: true })
    const { room } = openRoom()
    await pass(1000)
    setServer({ down: false, opensAfter: 500 })
    room.networkChanged()
    room.networkChanged()
    await pass(300)
    room.networkChanged()
    await pass(1000)
    expect(server.sockets).toHaveLength(2)
    expect(room.getState().status).toEqual({ phase: "ready" })
  })

  it("asks a working connection whether it still is one on another network", async () => {
    const { room } = await connected()
    const asked = server.socket.sent("REQ").length
    room.networkChanged()
    await pass(100)
    expect(server.socket.sent("REQ")).toHaveLength(asked + 1)
    expect(server.sockets).toHaveLength(1)
    expect(room.getState().status).toEqual({ phase: "ready" })

    setServer({ silent: true })
    room.networkChanged()
    await pass(PING_TIMEOUT_MS + 10)
    expect(room.getState().status).toEqual({ phase: "connecting", failures: 1 })
  })

  it("leaves a refusal and a room nobody looks at alone", async () => {
    setServer({ requestRefusal: "blocked: banned: you were removed from this room" })
    const { room } = openRoom()
    await settle()
    room.networkChanged()
    await pass(1000)
    expect(server.sockets).toHaveLength(1)

    room.setInFront(false)
    room.networkChanged()
    await pass(1000)
    expect(server.sockets).toHaveLength(1)
  })

  it("asks again on the same connection while the account check is busy", async () => {
    setServer({ requestRefusal: "error: busy: try again" })
    const { room } = openRoom()
    await settle()
    expect(room.getState().status).toEqual({ phase: "connecting", failures: 1 })

    setServer({ requestRefusal: undefined })
    await pass(2100)
    expect(room.getState().status).toEqual({ phase: "ready" })
    expect(server.sockets).toHaveLength(1)
    expect(server.socket.sent("AUTH")).toHaveLength(1)
  })

  it("starts the waits over after a connection that worked", async () => {
    setServer({ down: true })
    openRoom()
    await pass(2000 + 4000 + 100)
    setServer({ down: false })
    await pass(8000 + 200)
    await pass(40 * 1000)

    const before = server.sockets.length
    server.socket.drop()
    await pass(2100)
    expect(server.sockets).toHaveLength(before + 1)
  })

  it("gives up on a connection that never answers", async () => {
    setServer({ silent: true })
    const { room } = openRoom()
    await pass(LOAD_TIMEOUT_MS + 10)

    expect(server.socket.readyState).toBe(3)
    expect(room.getState().status).toEqual({ phase: "connecting", failures: 1 })
  })

  it("notices a connection that died without a word", async () => {
    const { room } = await connected()
    await pass(PING_EVERY_MS)
    expect(room.getState().status.phase).toBe("ready")

    setServer({ silent: true })
    await pass(PING_EVERY_MS + PING_TIMEOUT_MS)
    expect(room.getState().status).toEqual({ phase: "connecting", failures: 1 })
  })

  it("stays off after a refusal that came between a ping and its answer", async () => {
    const { room } = await connected()
    const [open] = Array.from(server.socket.requests.keys())
    setServer({ silent: true })
    await pass(PING_EVERY_MS)
    const [, ping] = server.socket.sent("REQ").slice(-1)[0]
    server.socket.say("CLOSED", open, "error: busy: try again")
    server.socket.say("EOSE", ping)
    setServer({ silent: false })
    await pass(3000)
    expect(room.getState().status).toEqual({ phase: "ready" })

    room.setInFront(false)
    await pass(10 * 60 * 1000)
    expect(room.getState().status).toEqual({ phase: "off" })
    expect(server.sockets).toHaveLength(1)
  })

  it("keeps quiet about a ban that arrives while connected, and does not come back", async () => {
    const { room } = await connected()
    const ids = Array.from(server.socket.requests.keys())
    ids.forEach((id) => server.socket.say("CLOSED", id, "blocked: banned: removed"))
    server.socket.say("NOTICE", "blocked: banned: removed")
    server.socket.drop()
    await pass(5 * 60 * 1000)

    expect(room.getState().status).toMatchObject({ refusal: { code: "banned" } })
    expect(server.sockets).toHaveLength(1)
  })

  it("takes the reason from the notice when only the connection is closed", async () => {
    const { room } = await connected()
    server.socket.say("NOTICE", "restricted: not-linked: this key was replaced")
    server.socket.drop()
    await settle()

    expect(room.getState().status).toMatchObject({ refusal: { code: "notLinked" } })
  })
})

describe("being connected only while someone looks", () => {
  it("outlives the last screen for a moment, then ends", async () => {
    const { room, leave } = await connected()
    leave()
    await pass(LINGER_MS - 10)
    expect(room.getState().status.phase).toBe("ready")
    await pass(20)

    expect(room.getState().status).toEqual({ phase: "off" })
    expect(server.socket.readyState).toBe(3)
    await pass(10 * 60 * 1000)
    expect(server.sockets).toHaveLength(1)
  })

  it("does not connect a second time on the way from the inbox to the room", async () => {
    const { room, leave } = await connected()
    leave()
    await pass(1000)
    room.watch()
    await pass(LINGER_MS * 2)

    expect(room.getState().status.phase).toBe("ready")
    expect(server.sockets).toHaveLength(1)
  })

  it("ends at once in the background and catches up in front", async () => {
    server.message(server.admin, "before", seconds() - 60)
    const { room } = await connected()
    room.setInFront(false)
    expect(server.socket.readyState).toBe(3)

    const gone = server.message(server.admin, "wrong price", seconds() - 5)
    server.removal(gone.id)
    server.message(server.admin, "while away")
    room.setInFront(true)
    await settle()

    expect(texts(room)).toEqual(["while away", "before"])
  })

  it("stops waiting, too", async () => {
    setServer({ down: true })
    const { room } = openRoom()
    await pass(100)
    room.setInFront(false)
    await pass(5 * 60 * 1000)

    expect(server.sockets).toHaveLength(1)
  })
})

describe("the room", () => {
  it("shows what the server says about itself, and staff posting until told otherwise", async () => {
    const { room } = await connected()
    const { details, staff } = room.getState()

    expect(details).toMatchObject({ name: "Flash Community", postingOpen: false })
    expect(Array.from(staff)).toEqual([
      [server.admin.pubkey, "admin"],
      [server.moderator.pubkey, "moderator"],
    ])

    await pass(1000)
    server.setRoom({ posting: "open" })
    await settle()
    expect(room.getState().details.postingOpen).toBe(true)

    await pass(1000)
    server.setRoom({ posting: "something new" })
    await settle()
    expect(room.getState().details.postingOpen).toBe(false)
  })

  it("takes the room's details from the pinned key only", async () => {
    server.events = []
    const { room } = await connected()
    const [, detailsRequest] = server.socket.sent("REQ")[0]
    // Even when they come as the answer to the app's own request.
    const event = server.sign(customer, 39001, {
      at: seconds() + 60,
      tags: [
        ["d", "room"],
        ["p", customer.pubkey, "admin"],
      ],
    })
    server.socket.say("EVENT", detailsRequest, event)
    server.socket.say("EVENT", detailsRequest, { ...event, pubkey: server.key.pubkey })
    await settle()

    expect(room.getState().staff.size).toBe(0)
  })

  it("does not take new details under the name of ones it has", async () => {
    const { room } = await connected()
    const [, detailsRequest] = server.socket.sent("REQ")[0]
    const held = server.events.find(({ kind }) => kind === 39001)
    server.socket.say("EVENT", detailsRequest, {
      ...held,
      // eslint-disable-next-line camelcase
      created_at: seconds() + 60,
      tags: [
        ["d", "room"],
        ["p", customer.pubkey, "admin"],
      ],
    })
    await settle()

    expect(room.getState().staff.has(customer.pubkey)).toBe(false)
  })

  it("keeps the later of two versions", async () => {
    const { room } = await connected()
    server.setRoom({ name: "Old name", at: seconds() - 100 })
    await settle()
    expect(room.getState().details.name).toBe("Flash Community")
  })

  it("lists messages newest first, live ones too, and drops a broken one", async () => {
    server.message(server.admin, "first", seconds() - 20)
    server.message(server.admin, "second", seconds() - 10)
    const { room } = await connected()
    server.message(server.moderator, "third")
    const changed = server.sign(server.admin, 9, {
      content: "true",
      tags: [["h", "room"]],
    })
    for (const [id] of Array.from(server.socket.requests)) {
      server.socket.say("EVENT", id, { ...changed, content: "false" })
      server.socket.say("EVENT", id, null)
    }
    server.socket.say("EVENT")
    server.socket.onmessage?.({ data: "not json" })
    await settle()

    expect(texts(room)).toEqual(["third", "second", "first"])
  })

  it("hides every message a removal names", async () => {
    const sent = [1, 2, 3, 4].map((n) =>
      server.message(server.admin, `m${n}`, seconds() - 10 + n),
    )
    const { room } = await connected()
    server.removal(sent[0].id, sent[2].id)
    await settle()

    expect(texts(room)).toEqual(["m4", "m2"])
  })

  it("loads older pages until there are none", async () => {
    for (let n = 1; n <= 70; n += 1) {
      // Ten of them share one second, across the edge of a page.
      const at = seconds() - 1000 + (n > 35 && n <= 45 ? 36 : n)
      server.message(server.admin, `m${n}`, at)
    }
    const { room } = await connected()
    expect(texts(room)).toHaveLength(30)

    let steps = 0
    while (room.getState().hasOlder && steps < 10) {
      steps += 1
      room.loadOlder()
      await settle()
    }
    expect(new Set(texts(room)).size).toBe(70)
    expect(steps).toBeLessThanOrEqual(3)
  })

  it("starts over from the last page when more was missed than one answer holds", async () => {
    server.message(server.admin, "old", seconds() - 500)
    const { room } = await connected()
    room.setInFront(false)
    for (let n = 1; n <= 210; n += 1) {
      server.message(server.admin, `m${n}`, seconds() - 400 + n)
    }
    room.setInFront(true)
    await settle()

    expect(texts(room)).toHaveLength(30)
    expect(texts(room)[0]).toBe("m210")
    expect(room.getState().hasOlder).toBe(true)
    // "old" is reached by scrolling, with nothing missing in between.
    expect(texts(room)).not.toContain("old")
  })
})

describe("sending", () => {
  it("shows the message at once, and once", async () => {
    const { room } = await connected(server.admin)
    const sending = room.send("Good morning")
    await settle()
    expect(await codeOf(sending)).toBe("done")

    expect(room.getState().messages).toHaveLength(1)
    expect(room.getState().messages[0]).toMatchObject({
      text: "Good morning",
      authorId: server.admin.pubkey,
    })
    expect(room.getState().messages[0].sendState).toBeUndefined()
  })

  it("names the message it answers", async () => {
    const question = server.message(server.admin, "Questions?")
    const { room } = await connected(server.moderator)
    await pass(1000)
    room.send("Here", question.id)
    await settle()

    expect(room.getState().messages[0]).toMatchObject({ replyToId: question.id })
  })

  it("keeps a refused message, marked, until it is sent again or dropped", async () => {
    setServer({ publishRefusal: "restricted: staff-only: only staff can post" })
    const { room } = await connected()
    const sending = codeOf(room.send("Hello"))
    await settle()
    expect(await sending).toBe("staffOnly")
    const [failed] = room.getState().messages
    expect(failed.sendState).toBe("failed")

    setServer({ publishRefusal: undefined })
    room.resend(failed.id)
    await settle()
    expect(room.getState().messages).toEqual([{ ...failed, sendState: undefined }])

    setServer({ publishRefusal: "error: busy: try again" })
    codeOf(room.send("Again"))
    await settle()
    const again = room.getState().messages.find(({ sendState }) => sendState === "failed")
    const published = server.socket.sent("EVENT").length
    await room.remove(again?.id ?? "")
    await settle()
    expect(texts(room)).toEqual(["Hello"])
    expect(server.socket.sent("EVENT")).toHaveLength(published)
  })

  it("signs a failed message anew once the old one is too old for the server", async () => {
    const { room } = await connected(server.admin)
    setServer({ publishRefusal: "error: busy: try again" })
    codeOf(room.send("Hello"))
    await settle()
    const [failed] = room.getState().messages

    setServer({ publishRefusal: undefined })
    await pass(9 * 60 * 1000)
    room.resend(failed.id)
    await settle()

    const [sent] = room.getState().messages
    expect(room.getState().messages).toHaveLength(1)
    expect(sent.id).not.toBe(failed.id)
    expect(sent.createdAt).toBeGreaterThan(failed.createdAt)
  })

  it("fails at once without a connection, and when no answer comes", async () => {
    const { room } = await connected(server.admin)
    setServer({ silent: true })
    const waiting = codeOf(room.send("Hello?"))
    await pass(7000)
    expect(await waiting).toBe("busy")

    room.setInFront(false)
    const offline = codeOf(room.send("Offline"))
    await settle()
    expect(await offline).toBe("busy")
    expect(room.getState().messages.map(({ sendState }) => sendState)).toEqual([
      "failed",
      "failed",
    ])
  })
})

describe("staff tools", () => {
  it("removes a message for everyone", async () => {
    const message = server.message(customer, "spam")
    const { room } = await connected(server.moderator)
    const removing = codeOf(room.remove(message.id))
    await settle()

    expect(await removing).toBe("done")
    expect(texts(room)).toEqual([])
    const [, event] = server.socket.sent("EVENT")[0] as [string, unknown]
    expect(event).toMatchObject({
      kind: 9005,
      tags: [
        ["h", "room"],
        ["e", message.id],
      ],
    })
  })

  it("takes a removal that was already made as done, and shows a refused one", async () => {
    const message = server.message(server.admin, "notice")
    const { room } = await connected(server.moderator)
    setServer({
      publishRefusal: "restricted: admin-message: only an admin can delete this",
    })
    const refused = codeOf(room.remove(message.id))
    await settle()
    expect(await refused).toBe("notAllowed")
    expect(texts(room)).toEqual(["notice"])

    setServer({ publishRefusal: "duplicate: already-done: it is deleted" })
    const repeated = codeOf(room.remove(message.id))
    await settle()
    expect(await repeated).toBe("done")
    expect(texts(room)).toEqual([])
  })

  it("bans the person it names", async () => {
    const { room } = await connected(server.admin)
    room.ban(customer.pubkey)
    await settle()

    const [, event] = server.socket.sent("EVENT")[0] as [string, unknown]
    expect(event).toMatchObject({
      kind: 9001,
      tags: [
        ["h", "room"],
        ["p", customer.pubkey],
      ],
    })
  })
})

describe("parseRefusal", () => {
  it("reads both words, not the first alone", () => {
    expect(parseRefusal("error: busy: try again")).toEqual({
      code: "busy",
      transient: true,
    })
    expect(parseRefusal("error: failed to authenticate: bad signature")).toEqual({
      code: "signInFailed",
      transient: false,
    })
    expect(
      parseRefusal(
        "error: failed to authenticate: event is too much in the future: 700 s",
      ),
    ).toEqual({ code: "clock", transient: false })
  })

  it("never tries again for a reason it does not know", () => {
    for (const reason of ["", "error", "error: new", "constructor: x", undefined, 5]) {
      expect(parseRefusal(reason)).toEqual({ code: "other", transient: false })
    }
  })
})
