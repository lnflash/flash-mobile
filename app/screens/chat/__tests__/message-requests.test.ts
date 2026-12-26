/**
 * Message requests: a direct message from a stranger the user has never
 * answered is held apart from the conversations and left out of the chat
 * badge. splitConversationsAndRequests is the one rule both use.
 */
/* eslint-disable camelcase -- nostr events' own field names */
import AsyncStorage from "@react-native-async-storage/async-storage"
import { Event } from "nostr-tools"

import { SUPPORT_CHAT_PUBKEY } from "@app/config/appinfo"
import { Rumor, convertRumorsToGroups } from "@app/utils/nostr"

import { getUnreadConversationsCount, splitConversationsAndRequests } from "../utils"

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const STRANGER = "c".repeat(64)
const OTHER_STRANGER = "d".repeat(64)
const SUPPORT = SUPPORT_CHAT_PUBKEY

let nextId = 0
const rumor = (
  from: string,
  to: string[],
  { createdAt = 1000, kind = 14 }: { createdAt?: number; kind?: number } = {},
): Rumor => ({
  id: `rumor-${(nextId += 1)}`,
  kind,
  pubkey: from,
  created_at: createdAt,
  content: "hello",
  tags: to.map((p) => ["p", p]),
})

const contacts = (...pubkeys: string[]): Event => ({
  id: "contacts",
  kind: 3,
  pubkey: ME,
  created_at: 1,
  content: "",
  sig: "",
  tags: pubkeys.map((p) => ["p", p]),
})

const split = (rumors: Rumor[], userPublicKey: string | null, contactsEvent?: Event) => {
  const groups = convertRumorsToGroups(rumors)
  return splitConversationsAndRequests(Array.from(groups.keys()), groups, {
    userPublicKey,
    contactsEvent,
  })
}

const groupOf = (...pubkeys: string[]) => [...pubkeys].sort().join(",")

describe("splitConversationsAndRequests", () => {
  it("makes a stranger's DM a request", () => {
    expect(split([rumor(STRANGER, [ME])], ME, contacts(FRIEND))).toEqual({
      conversations: [],
      requests: [groupOf(ME, STRANGER)],
    })
  })

  it("keeps a DM from a contact as a conversation", () => {
    expect(split([rumor(FRIEND, [ME])], ME, contacts(FRIEND))).toEqual({
      conversations: [groupOf(ME, FRIEND)],
      requests: [],
    })
  })

  it("makes a stranger's DM a conversation once the user has replied", () => {
    const rumors = [
      rumor(STRANGER, [ME], { createdAt: 1000 }),
      rumor(ME, [STRANGER], { createdAt: 1001 }),
    ]
    expect(split(rumors, ME, contacts(FRIEND))).toEqual({
      conversations: [groupOf(ME, STRANGER)],
      requests: [],
    })
  })

  it("never makes a note to self a request", () => {
    expect(split([rumor(ME, [ME])], ME, contacts())).toEqual({
      conversations: [ME],
      requests: [],
    })
  })

  it("never makes the conversation with Flash Support a request", () => {
    // Support wrote first, is no contact, and the user has not answered.
    expect(split([rumor(SUPPORT, [ME])], ME, contacts(FRIEND))).toEqual({
      conversations: [groupOf(ME, SUPPORT)],
      requests: [],
    })
  })

  it("still makes a group DM that only includes Support a request", () => {
    const rumors = [rumor(STRANGER, [ME, SUPPORT])]
    expect(split(rumors, ME, contacts(FRIEND))).toEqual({
      conversations: [],
      requests: [groupOf(ME, STRANGER, SUPPORT)],
    })
  })

  it("treats a missing contacts event as an empty contact list", () => {
    expect(split([rumor(FRIEND, [ME]), rumor(ME, [ME])], ME, undefined)).toEqual({
      conversations: [ME],
      requests: [groupOf(ME, FRIEND)],
    })
  })

  it("hides nothing while the user's public key is not loaded", () => {
    expect(split([rumor(STRANGER, [ME])], null, contacts())).toEqual({
      conversations: [groupOf(ME, STRANGER)],
      requests: [],
    })
  })

  it("keeps a group DM with one contact among strangers as a conversation", () => {
    const rumors = [rumor(STRANGER, [ME, FRIEND, OTHER_STRANGER])]
    expect(split(rumors, ME, contacts(FRIEND))).toEqual({
      conversations: [groupOf(ME, FRIEND, STRANGER, OTHER_STRANGER)],
      requests: [],
    })
  })

  it("does not count a reaction from the user as a reply", () => {
    // convertRumorsToGroups only groups kind 14, so build the group by hand.
    const groupId = groupOf(ME, STRANGER)
    const groups = new Map([
      [
        groupId,
        [rumor(STRANGER, [ME]), rumor(ME, [STRANGER], { createdAt: 1001, kind: 7 })],
      ],
    ])
    expect(
      splitConversationsAndRequests([groupId], groups, {
        userPublicKey: ME,
        contactsEvent: contacts(),
      }),
    ).toEqual({
      conversations: [],
      requests: [groupId],
    })
  })

  it("keeps the input order in both lists", () => {
    const ids = [
      groupOf(ME, STRANGER),
      groupOf(ME, FRIEND),
      groupOf(ME, OTHER_STRANGER),
      ME,
    ]
    const groups = new Map<string, Rumor[]>(ids.map((id) => [id, []]))
    expect(
      splitConversationsAndRequests(ids, groups, {
        userPublicKey: ME,
        contactsEvent: contacts(FRIEND),
      }),
    ).toEqual({
      conversations: [groupOf(ME, FRIEND), ME],
      requests: [groupOf(ME, STRANGER), groupOf(ME, OTHER_STRANGER)],
    })
  })
})

describe("getUnreadConversationsCount (the chat badge)", () => {
  beforeEach(async () => {
    await AsyncStorage.clear()
  })

  it("counts unread conversations and leaves message requests out", async () => {
    const groups = convertRumorsToGroups([
      rumor(FRIEND, [ME], { createdAt: 2000 }),
      rumor(STRANGER, [ME], { createdAt: 2000 }),
      rumor(OTHER_STRANGER, [ME], { createdAt: 2000 }),
    ])
    expect(
      await getUnreadConversationsCount(groups, {
        userPublicKey: ME,
        contactsEvent: contacts(FRIEND),
      }),
    ).toBe(1)
  })

  it("counts an unread message from Flash Support the user never wrote to", async () => {
    const groups = convertRumorsToGroups([rumor(SUPPORT, [ME], { createdAt: 2000 })])
    expect(
      await getUnreadConversationsCount(groups, {
        userPublicKey: ME,
        contactsEvent: contacts(),
      }),
    ).toBe(1)
  })

  it("counts a former request once the user has replied and a new message arrives", async () => {
    const groupId = groupOf(ME, STRANGER)
    await AsyncStorage.setItem(`lastSeen_${groupId}`, "1500")
    const groups = convertRumorsToGroups([
      rumor(STRANGER, [ME], { createdAt: 1000 }),
      rumor(ME, [STRANGER], { createdAt: 1500 }),
      rumor(STRANGER, [ME], { createdAt: 2000 }),
    ])
    expect(
      await getUnreadConversationsCount(groups, {
        userPublicKey: ME,
        contactsEvent: contacts(),
      }),
    ).toBe(1)
  })
})
