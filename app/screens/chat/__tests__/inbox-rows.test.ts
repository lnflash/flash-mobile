/**
 * The Chat tab's single list: what goes in it, in what order, under each
 * filter.
 */
/* eslint-disable camelcase -- nostr events' own field names */
import { Event } from "nostr-tools"

import { Rumor, convertRumorsToGroups } from "@app/utils/nostr"

import { buildInbox, initialsOf, participantsOf } from "../inbox/inbox-rows"

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const STRANGER = "c".repeat(64)
const REPLIED = "d".repeat(64)

let nextId = 0
const rumor = (from: string, to: string[], createdAt: number): Rumor => ({
  id: `rumor-${(nextId += 1)}`,
  kind: 14,
  pubkey: from,
  created_at: createdAt,
  content: "hello",
  tags: to.map((p) => ["p", p]),
})

const contacts: Event = {
  id: "contacts",
  kind: 3,
  pubkey: ME,
  created_at: 1,
  content: "",
  sig: "",
  tags: [["p", FRIEND]],
}

const support = { groupId: "support", name: "Flash Support" }
const input = (rumors: Rumor[]) => ({
  conversations: convertRumorsToGroups(rumors),
  support,
  groups: [support, { groupId: "g1", name: "Kingston Bitcoiners" }],
  userPublicKey: ME,
  contactsEvent: contacts,
})

const messages = [
  rumor(FRIEND, [ME], 100),
  rumor(STRANGER, [ME], 300),
  rumor(REPLIED, [ME], 150),
  rumor(ME, [REPLIED], 200),
]

describe("buildInbox", () => {
  it("lists Support, then groups, then conversations newest first", () => {
    const { rows } = buildInbox(input(messages), "all")
    expect(rows.map((r) => r.kind)).toEqual([
      "support",
      "group",
      "conversation",
      "conversation",
    ])
    const dms = rows.filter((r) => r.kind === "conversation")
    expect(dms.map((r) => r.kind === "conversation" && r.groupId)).toEqual([
      [ME, REPLIED].sort().join(","),
      [ME, FRIEND].sort().join(","),
    ])
  })

  it("keeps message requests out of All and counts them", () => {
    const all = buildInbox(input(messages), "all")
    expect(all.rows.some((r) => r.kind === "request")).toBe(false)
    expect(all.requestCount).toBe(1)
  })

  it("shows only requests under Requests", () => {
    const { rows } = buildInbox(input(messages), "requests")
    expect(rows).toEqual([
      {
        kind: "request",
        key: `request:${[ME, STRANGER].sort().join(",")}`,
        groupId: [ME, STRANGER].sort().join(","),
      },
    ])
  })

  it("shows Support and the user's groups under Groups, Support once", () => {
    const { rows } = buildInbox(input(messages), "groups")
    expect(rows.map((r) => r.key)).toEqual(["support:support", "group:g1"])
  })

  it("still shows Support with nothing else", () => {
    const { rows, requestCount } = buildInbox({ ...input([]), groups: [] }, "all")
    expect(rows.map((r) => r.kind)).toEqual(["support"])
    expect(requestCount).toBe(0)
  })
})

describe("participantsOf", () => {
  it("lists everyone but the user once", () => {
    expect(
      participantsOf([`${ME},${FRIEND}`, `${FRIEND},${ME},${STRANGER}`], ME),
    ).toEqual([FRIEND, STRANGER])
  })
})

describe("initialsOf", () => {
  it("makes up to two letters from a name or an address", () => {
    expect(initialsOf("Maya Johnson")).toBe("MJ")
    expect(initialsOf("maya@flashapp.me")).toBe("MA")
    expect(initialsOf("ray_cookshop")).toBe("RC")
    expect(initialsOf("")).toBe("")
    expect(initialsOf(undefined)).toBe("")
  })
})
