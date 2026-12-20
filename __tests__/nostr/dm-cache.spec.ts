/**
 * The per-key direct message cache, and the pure merge helpers the chat
 * context builds it with.
 */
/* eslint-disable camelcase -- nostr events' own field names */
import AsyncStorage from "@react-native-async-storage/async-storage"

import {
  applyReactions,
  mergeRumors,
  ReactionMap,
  settleLoadedRumors,
} from "@app/screens/chat/chatContext"
import { sendStateOf, withSendState } from "@app/utils/nostr"
import { Rumor } from "@app/utils/nostr"
import {
  clearAllDmCaches,
  loadDmCache,
  loadLegacyDecrypted,
  loadLegacyGiftwraps,
  removeLegacyDmStores,
  saveDmCache,
} from "@app/utils/nostr/dm-cache"

jest.mock("react-native-keychain", () => ({
  getInternetCredentials: jest.fn(),
  setInternetCredentials: jest.fn(),
}))
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({ nostrRuntime: {} }))
jest.mock("@app/hooks", () => ({ useAppConfig: jest.fn() }))

const ALICE = "a".repeat(64)
const BOB = "b".repeat(64)

const rumor = (id: string, extra: Partial<Rumor> = {}): Rumor => ({
  id,
  kind: 14,
  pubkey: ALICE,
  created_at: 1000,
  content: "hello",
  tags: [],
  ...extra,
})

beforeEach(async () => {
  await AsyncStorage.clear()
})

describe("dm cache", () => {
  it("keeps each key's messages apart", async () => {
    await loadDmCache(ALICE)
    await loadDmCache(BOB)
    await saveDmCache(ALICE, { wrapIds: ["w1"], rumors: [rumor("r1")], reactions: {} })

    expect((await loadDmCache(ALICE)).rumors.map((r) => r.id)).toEqual(["r1"])
    expect((await loadDmCache(ALICE)).wrapIds).toEqual(["w1"])
    expect((await loadDmCache(BOB)).rumors).toEqual([])
  })

  it("returns an empty cache when the stored one is unreadable", async () => {
    await AsyncStorage.setItem(`nip17_cache_v2:${ALICE}`, "{not json")
    expect(await loadDmCache(ALICE)).toEqual({ wrapIds: [], rumors: [], reactions: {} })
  })

  it("clears every key's messages and the old shared stores", async () => {
    await loadDmCache(ALICE)
    await saveDmCache(ALICE, { wrapIds: [], rumors: [rumor("r1")], reactions: {} })
    await AsyncStorage.setItem("rumors_cache", "[]")
    await AsyncStorage.setItem("giftwraps", "[]")
    await AsyncStorage.setItem("unrelated", "kept")

    await clearAllDmCaches()

    expect(await AsyncStorage.getAllKeys()).toEqual(["unrelated"])
  })

  it("ignores a save still queued from before the clear", async () => {
    await loadDmCache(ALICE)
    await clearAllDmCaches()
    await saveDmCache(ALICE, { wrapIds: [], rumors: [rumor("r1")], reactions: {} })

    expect(await AsyncStorage.getAllKeys()).toEqual([])
  })

  it("hands over the old gift wraps once, then drops the old stores", async () => {
    await AsyncStorage.setItem("giftwraps", JSON.stringify([{ id: "w1" }]))
    await AsyncStorage.setItem("reactions_cache", "{}")

    expect(await loadLegacyGiftwraps()).toEqual([{ id: "w1" }])
    await removeLegacyDmStores()

    expect(await loadLegacyGiftwraps()).toEqual([])
    expect(await AsyncStorage.getAllKeys()).toEqual([])
  })
})

describe("old stores that cannot be read", () => {
  it("reports an unreadable gift wrap row as null, not as empty", async () => {
    await AsyncStorage.setItem("giftwraps", "[{broken")
    expect(await loadLegacyGiftwraps()).toBeNull()
  })

  it("falls back to the messages the old stores had already decrypted", async () => {
    await AsyncStorage.setItem("rumors_cache", JSON.stringify([rumor("r1")]))
    await AsyncStorage.setItem(
      "reactions_cache",
      JSON.stringify({ r1: [{ emoji: "👍", reactor: BOB }] }),
    )

    const legacy = await loadLegacyDecrypted()

    expect(legacy.rumors.map((r) => r.id)).toEqual(["r1"])
    expect(legacy.reactions).toEqual({ r1: [{ emoji: "👍", reactor: BOB }] })
  })

  it("gives nothing when those are unreadable too", async () => {
    await AsyncStorage.setItem("rumors_cache", "{broken")
    expect(await loadLegacyDecrypted()).toEqual({ rumors: [], reactions: {} })
  })
})

describe("mergeRumors", () => {
  it("adds only what is new and keeps the list when nothing is", () => {
    const current = [rumor("r1")]
    expect(mergeRumors(current, [rumor("r1")])).toBe(current)
    expect(
      mergeRumors(current, [rumor("r2"), rumor("r2"), rumor("r1")]).map((r) => r.id),
    ).toEqual(["r1", "r2"])
  })
})

describe("applyReactions", () => {
  const reaction = (emoji: string, reactor = BOB): Rumor =>
    rumor(`react-${emoji}-${reactor}`, {
      kind: 7,
      content: emoji,
      pubkey: reactor,
      tags: [["e", "r1"]],
    })

  it("adds a reaction to its message", () => {
    const next = applyReactions(new Map(), [reaction("👍")])
    expect(next.get("r1")).toEqual([{ emoji: "👍", reactor: BOB }])
  })

  it("confirms an optimistic reaction instead of doubling it", () => {
    const current: ReactionMap = new Map([
      ["r1", [{ emoji: "👍", reactor: BOB, pending: true }]],
    ])
    expect(applyReactions(current, [reaction("👍")]).get("r1")).toEqual([
      { emoji: "👍", reactor: BOB },
    ])
  })

  it("returns the same map for a repeat or a reaction on nothing", () => {
    const current: ReactionMap = new Map([["r1", [{ emoji: "👍", reactor: BOB }]]])
    expect(applyReactions(current, [reaction("👍")])).toBe(current)
    expect(applyReactions(current, [rumor("x", { kind: 7, content: "👍" })])).toBe(
      current,
    )
  })
})

describe("a message's send state", () => {
  it("is carried on the message and cleared when delivered", () => {
    const sending = withSendState(rumor("r1"), "pending")
    expect(sendStateOf(sending)).toBe("pending")
    expect(sendStateOf(withSendState(sending, "failed"))).toBe("failed")
    expect(withSendState(sending, undefined)).toEqual(rumor("r1"))
  })

  it("a copy from a relay replaces one still marked sending or failed", () => {
    const current = [rumor("r0"), withSendState(rumor("r1"), "failed")]
    const merged = mergeRumors(current, [rumor("r1")])
    expect(merged).toEqual([rumor("r0"), rumor("r1")])
    expect(sendStateOf(merged[1])).toBeUndefined()
  })

  it("a message cut off while sending loads as failed, not as sent", () => {
    const loaded = settleLoadedRumors([
      rumor("r0"),
      withSendState(rumor("r1"), "pending"),
      withSendState(rumor("r2"), "failed"),
    ])
    expect(loaded.map(sendStateOf)).toEqual([undefined, "failed", "failed"])
  })
})
