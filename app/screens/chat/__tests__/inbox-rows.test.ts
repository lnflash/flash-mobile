/**
 * The Chat tab's single list: what goes in it, in what order, under each
 * filter.
 */
/* eslint-disable camelcase -- nostr events' own field names */
import { Event, finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools"

import { SUPPORT_CHAT_PUBKEY } from "@app/config/appinfo"
import { Rumor, convertRumorsToGroups, getGroupId } from "@app/utils/nostr"

import {
  buildInbox,
  initialsOf,
  profileNameOf,
  repostedEventOf,
  lightningAddressOf,
  isHexPubkey,
  isLightningAddress,
  participantsOf,
  textOf,
} from "../inbox/inbox-rows"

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

const SUPPORT = SUPPORT_CHAT_PUBKEY
const SUPPORT_CONVERSATION = getGroupId([ME, SUPPORT])

// Group chat available: the user's groups are passed in.
const input = (rumors: Rumor[]) => ({
  conversations: convertRumorsToGroups(rumors),
  supportConversationId: SUPPORT_CONVERSATION,
  groups: [{ groupId: "g1", name: "Kingston Bitcoiners" }],
  userPublicKey: ME,
  contactsEvent: contacts,
})
// Group chat unavailable: there are no groups to pass.
const inputWithoutGroups = (rumors: Rumor[]) => ({ ...input(rumors), groups: [] })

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

  it("shows the user's groups under Groups", () => {
    const { rows } = buildInbox(input(messages), "groups")
    expect(rows.map((r) => r.key)).toEqual(["group:g1"])
  })

  it("lists no group anywhere when there are no groups", () => {
    const all = buildInbox(inputWithoutGroups(messages), "all")
    expect(all.rows.map((r) => r.kind)).toEqual([
      "support",
      "conversation",
      "conversation",
    ])
    expect(buildInbox(inputWithoutGroups(messages), "groups").rows).toEqual([])
  })

  it("still shows Support with nothing else", () => {
    const { rows, requestCount } = buildInbox(inputWithoutGroups([]), "all")
    expect(rows).toEqual([
      { kind: "support", key: "support", groupId: SUPPORT_CONVERSATION },
    ])
    expect(requestCount).toBe(0)
  })

  it("pins Support before the user's key is known, with no conversation yet", () => {
    const { rows } = buildInbox(
      {
        ...inputWithoutGroups([]),
        supportConversationId: undefined,
        userPublicKey: null,
      },
      "all",
    )
    expect(rows).toEqual([{ kind: "support", key: "support", groupId: undefined }])
  })

  describe("the conversation with Flash Support", () => {
    const withSupport = [
      ...messages,
      rumor(ME, [SUPPORT], 350),
      rumor(SUPPORT, [ME], 400),
    ]

    it("is the pinned row, first, and is never listed a second time", () => {
      const { rows } = buildInbox(inputWithoutGroups(withSupport), "all")

      expect(rows[0]).toEqual({
        kind: "support",
        key: "support",
        groupId: SUPPORT_CONVERSATION,
      })
      // The newest conversation of all, and still not among the conversations.
      expect(rows.slice(1).map((r) => r.kind === "conversation" && r.groupId)).toEqual([
        [ME, REPLIED].sort().join(","),
        [ME, FRIEND].sort().join(","),
      ])
    })

    it("is not a request and not counted as one, even unanswered", () => {
      // Support wrote first; the user has neither answered nor added it.
      const unanswered = [...messages, rumor(SUPPORT, [ME], 400)]

      const all = buildInbox(inputWithoutGroups(unanswered), "all")
      expect(all.requestCount).toBe(1)
      expect(all.rows.map((r) => r.key)).not.toContain(`dm:${SUPPORT_CONVERSATION}`)

      const { rows } = buildInbox(inputWithoutGroups(unanswered), "requests")
      expect(rows.map((r) => r.key)).toEqual([
        `request:${[ME, STRANGER].sort().join(",")}`,
      ])
    })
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

  it("makes no initials out of a bare key", () => {
    expect(initialsOf("npub1qqqsyqcyq5rqwzqfpg9scrgwpugpzysn")).toBe("")
    expect(initialsOf("nprofile1qqsw3d")).toBe("")
  })
})

describe("profileNameOf", () => {
  it("prefers the chosen name, then the display name, then the username", () => {
    expect(profileNameOf({ name: "Maya", username: "maya1" })).toBe("Maya")
    expect(profileNameOf({ name: "  ", display_name: "Maya J" })).toBe("Maya J")
    expect(profileNameOf({ name: "  ", username: "maya1" })).toBe("maya1")
  })

  it("is empty for a profile with no usable name, and never trusts nip05", () => {
    expect(profileNameOf(undefined)).toBe("")
    expect(profileNameOf({ name: 42, nip05: "support@flashapp.me" })).toBe("")
  })
})

describe("repostedEventOf", () => {
  const authorKey = generateSecretKey()
  const author = getPublicKey(authorKey)
  const inner = finalizeEvent(
    { kind: 1, created_at: 1700000000, content: "hello", tags: [] },
    authorKey,
  )
  const repostOf = (content: unknown, named = author) => ({
    kind: 6,
    content: typeof content === "string" ? content : JSON.stringify(content),
    tags: [["p", named]],
  })

  it("reads the signed post a repost carries", () => {
    expect(repostedEventOf(repostOf(inner))?.content).toBe("hello")
  })

  it("is undefined for an empty or broken repost, and for a plain post", () => {
    expect(repostedEventOf(repostOf(""))).toBeUndefined()
    expect(repostedEventOf(repostOf("{not json"))).toBeUndefined()
    expect(repostedEventOf(repostOf("null"))).toBeUndefined()
    expect(repostedEventOf({ ...repostOf(inner), kind: 1 })).toBeUndefined()
  })

  it("refuses words put in someone else's mouth", () => {
    // Text changed after signing, a made-up post with no signature, and a
    // real post shown under a different person's name.
    expect(
      repostedEventOf(repostOf({ ...inner, content: "send me sats" })),
    ).toBeUndefined()
    expect(repostedEventOf(repostOf({ ...inner, sig: "" }))).toBeUndefined()
    expect(repostedEventOf(repostOf(inner, "c".repeat(64)))).toBeUndefined()
    expect(repostedEventOf({ ...repostOf(inner), tags: [] })).toBeUndefined()
  })
})

describe("lightningAddressOf", () => {
  it("accepts a name@domain address, tagged or padded", () => {
    expect(lightningAddressOf("bob@example.com")).toBe("bob@example.com")
    expect(lightningAddressOf(" bob@example.com ")).toBe("bob@example.com")
    expect(lightningAddressOf("bob+tips@getalby.com")).toBe("bob+tips@getalby.com")
  })

  it("is empty for anything else", () => {
    expect(lightningAddressOf("not an address")).toBe("")
    expect(lightningAddressOf("lnurl1dp68gurn8ghj7")).toBe("")
    expect(lightningAddressOf("a@b@c.com")).toBe("")
    expect(lightningAddressOf({ lud16: "bob@example.com" })).toBe("")
  })
})

describe("untrusted profile and contact data", () => {
  it("reads a profile field that is not text as empty", () => {
    expect(textOf(42)).toBe("")
    expect(textOf({ url: "x" })).toBe("")
    expect(textOf("ok")).toBe("ok")
    expect(initialsOf(42)).toBe("")
    expect(initialsOf({ first: "a" })).toBe("")
  })

  it("accepts only full hex keys", () => {
    expect(isHexPubkey("a".repeat(64))).toBe(true)
    expect(isHexPubkey("npub1abc")).toBe(false)
    expect(isHexPubkey("a".repeat(63))).toBe(false)
    expect(isHexPubkey(undefined)).toBe(false)
    expect(participantsOf([`${ME},npub1abc,${FRIEND}`], ME)).toEqual([FRIEND])
  })
})

describe("isLightningAddress", () => {
  it("accepts name@domain only", () => {
    expect(isLightningAddress("bob@example.com")).toBe(true)
    expect(isLightningAddress("bob.b-1@pay.example.co")).toBe(true)
    expect(isLightningAddress("bob")).toBe(false)
    expect(isLightningAddress("lnbc1pabc")).toBe(false)
    expect(isLightningAddress("bc1qxyz")).toBe(false)
    expect(isLightningAddress("bob@example.com extra")).toBe(false)
    expect(isLightningAddress("a@b@example.com")).toBe(false)
    expect(isLightningAddress(42)).toBe(false)
  })
})
