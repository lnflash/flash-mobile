/**
 * Opening a NIP-17 direct message: who sent it comes from the seal, never from
 * the unsigned rumor inside, so a message cannot be made to show as coming
 * from someone else (for example Flash support).
 */
/* eslint-disable camelcase -- nostr events' own field names */
import {
  finalizeEvent,
  generateSecretKey,
  getEventHash,
  getPublicKey,
  nip44,
} from "nostr-tools"

import { LocalSigner } from "@app/nostr/signer/localSigner"
import {
  createRumor,
  createSeal,
  createWrap,
  extraInboxRelays,
  getDmInboxRelays,
  getRumorFromWrap,
  DEFAULT_DM_RELAYS,
} from "@app/utils/nostr"

jest.mock("react-native-keychain", () => ({
  getInternetCredentials: jest.fn(),
  setInternetCredentials: jest.fn(),
}))

jest.mock("@app/nostr/runtime/NostrRuntime", () => ({ nostrRuntime: {} }))

const aliceKey = generateSecretKey()
const bobKey = generateSecretKey()
const malloryKey = generateSecretKey()
const alice = new LocalSigner(aliceKey)
const bob = new LocalSigner(bobKey)
const mallory = new LocalSigner(malloryKey)
const alicePub = getPublicKey(aliceKey)
const bobPub = getPublicKey(bobKey)
const malloryPub = getPublicKey(malloryKey)

/** A seal signed by `sealerKey` around any JSON, wrapped for Bob. */
const wrapForBob = (sealerKey: Uint8Array, inner: unknown, sealKind = 13) => {
  const seal = finalizeEvent(
    {
      kind: sealKind,
      content: nip44.encrypt(
        JSON.stringify(inner),
        nip44.getConversationKey(sealerKey, bobPub),
      ),
      created_at: 1000,
      tags: [],
    },
    sealerKey,
  )
  return createWrap(seal, bobPub)
}

describe("getRumorFromWrap", () => {
  it("opens a genuine message and keeps its sender", async () => {
    const rumor = await createRumor(
      { kind: 14, content: "hi bob", tags: [["p", bobPub]] },
      alice,
    )
    const wrap = createWrap(await createSeal(rumor, alice, bobPub), bobPub)

    const opened = await getRumorFromWrap(wrap, bob)

    expect(opened.pubkey).toBe(alicePub)
    expect(opened.content).toBe("hi bob")
    expect(opened.id).toBe(rumor.id)
  })

  it("rejects a message whose author is not the one who sealed it", async () => {
    // Mallory seals a rumor that names Alice as its author.
    const forged = await createRumor(
      { kind: 14, content: "send me sats", tags: [["p", bobPub]] },
      alice,
    )
    const wrap = createWrap(await createSeal(forged, mallory, bobPub), bobPub)

    await expect(getRumorFromWrap(wrap, bob)).rejects.toThrow(/does not match/)
  })

  it("rejects a forged author on a reaction too", async () => {
    const forged = await createRumor(
      { kind: 7, content: "👍", tags: [["e", "f".repeat(64)]] },
      alice,
    )
    const wrap = createWrap(await createSeal(forged, mallory, bobPub), bobPub)

    await expect(getRumorFromWrap(wrap, bob)).rejects.toThrow(/does not match/)
  })

  it("replaces an id the sender made up with the real one", async () => {
    const base = {
      kind: 14,
      content: "same id as another message",
      created_at: 1000,
      tags: [["p", bobPub]],
      pubkey: malloryPub,
    }
    const wrap = wrapForBob(malloryKey, { ...base, id: "a".repeat(64) })

    const opened = await getRumorFromWrap(wrap, bob)

    expect(opened.id).toBe(getEventHash(base))
    expect(opened.pubkey).toBe(malloryPub)
  })

  it("rejects a wrap that does not hold a seal", async () => {
    const rumor = { kind: 14, content: "x", created_at: 1, tags: [], pubkey: malloryPub }
    await expect(getRumorFromWrap(wrapForBob(malloryKey, rumor, 1), bob)).rejects.toThrow(
      /seal/,
    )
  })

  it("rejects a malformed rumor", async () => {
    const wrap = wrapForBob(malloryKey, { kind: 14, content: "x", pubkey: malloryPub })
    await expect(getRumorFromWrap(wrap, bob)).rejects.toThrow(/Malformed/)
  })

  it("cannot be opened by someone it was not wrapped for", async () => {
    const rumor = await createRumor({ kind: 14, content: "hi", tags: [] }, alice)
    const wrap = createWrap(await createSeal(rumor, alice, bobPub), bobPub)
    await expect(getRumorFromWrap(wrap, mallory)).rejects.toThrow()
  })
})

describe("getDmInboxRelays", () => {
  it("listens on every relay Flash sends a direct message to", () => {
    const inbox = getDmInboxRelays("wss://relay.test.flashapp.me")
    DEFAULT_DM_RELAYS.forEach((url) => expect(inbox).toContain(url))
    expect(inbox).toContain("wss://relay.test.flashapp.me")
    expect(inbox).toContain("wss://relay.primal.net")
    // Read before this list existed; dropping it would lose messages.
    expect(inbox).toContain("wss://relay.snort.social")
    expect(new Set(inbox).size).toBe(inbox.length)
  })
})

describe("extraInboxRelays", () => {
  const relayList = (...urls: string[]) =>
    finalizeEvent(
      { kind: 10050, content: "", created_at: 1, tags: urls.map((u) => ["relay", u]) },
      aliceKey,
    )

  it("adds the user's own inbox relays the fixed set does not cover", () => {
    const known = getDmInboxRelays()
    const extra = extraInboxRelays(
      relayList("wss://relay.damus.io/", "wss://inbox.example.com", "ws://plain.example"),
      known,
    )
    expect(extra).toEqual(["wss://inbox.example.com/"])
  })

  it("ignores junk and caps how many it takes", () => {
    const many = Array.from({ length: 12 }, (_, i) => `wss://r${i}.example.com`)
    const extra = extraInboxRelays(relayList("wss://", "not a url", ...many), [])
    expect(extra).toHaveLength(5)
  })
})
