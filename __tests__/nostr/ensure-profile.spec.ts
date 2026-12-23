/**
 * ensureProfileExists — a key with no kind 0 gets a minimal profile, and a
 * profile that exists is never overwritten.
 *
 * Contract under test:
 *  - publish only with a username, only for a key linked to the account;
 *  - publish only when no cache and no relay holds a kind 0, at least two
 *    relays sent a real EOSE, and a core and a public relay are among them;
 *  - a timeout, a refused connection or a CLOSED is never read as "empty";
 *  - one check-and-publish per pubkey at a time.
 */
import AsyncStorage from "@react-native-async-storage/async-storage"
import { nip19 } from "nostr-tools"

type Behaviour = "found" | "empty" | "fail" | "silent"
type SubParams = {
  onevent?: (event: { kind: number; pubkey: string }) => void
  oneose?: () => void
  onclose?: (reasons: string[]) => void
  maxWait?: number
}

const mockSubscribeMany = jest.fn()
const mockPublish = jest.fn()
const mockGetEvent = jest.fn()
let behaviour: Record<string, Behaviour> = {}
// What a relay in "found" mode returns; defaults to a bare kind 0.
let relayEvents: Record<string, object> = {}

jest.mock("@app/utils/nostr/pool", () => ({
  pool: {
    subscribeMany: (relays: string[], filter: unknown, params: unknown) =>
      mockSubscribeMany(relays, filter, params),
  },
}))
jest.mock("@app/utils/nostr/publish-helpers", () => ({
  getPublishingRelays: () => [
    "wss://relay.flashapp.me",
    "wss://relay.islandbitcoin.com",
    "wss://relay.damus.io",
  ],
  publishEventToRelays: (...args: unknown[]) => mockPublish(...args),
}))
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: { getEvent: (key: string) => mockGetEvent(key) },
}))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ep = require("@app/nostr/ensure-profile")

const PK = "a".repeat(64)
const NPUB = nip19.npubEncode(PK)
const OTHER_NPUB = nip19.npubEncode("b".repeat(64))
const FLASH = "wss://relay.flashapp.me"
const ISLAND = "wss://relay.islandbitcoin.com"
const DAMUS = "wss://relay.damus.io"
const NOSLOL = "wss://nos.lol"
const DOMAIN = "flashapp.me"

const signer = {
  getPublicKey: jest.fn(async () => PK),
  signEvent: jest.fn(async (e: object) => ({ ...e, id: "id1", pubkey: PK, sig: "s" })),
}

/** Mimics nostr-tools: a dropped relay fires `oneose` right before `onclose`. */
const fakeSubscribe = (relays: string[], _filter: unknown, params: SubParams) => {
  const mode = behaviour[relays[0]] ?? "empty"
  setTimeout(() => {
    if (mode === "found") {
      params.onevent?.(
        (relayEvents[relays[0]] ?? { kind: 0, pubkey: PK }) as {
          kind: number
          pubkey: string
        },
      )
    }
    if (mode === "found" || mode === "empty") params.oneose?.()
    if (mode === "fail") {
      params.oneose?.()
      params.onclose?.(["connection refused"])
    }
  }, 0)
  return { close: jest.fn() }
}

const allRelays = (mode: Behaviour) => {
  behaviour = Object.fromEntries(ep.PROFILE_CHECK_RELAYS.map((r: string) => [r, mode]))
}

const ensure = (
  account: { username?: string | null; npub?: string | null } = {
    username: "marcia",
    npub: NPUB,
  },
) => ep.ensureProfileExists(signer, account, DOMAIN)

beforeEach(async () => {
  jest.clearAllMocks()
  await AsyncStorage.clear()
  ep.resetEnsureProfileState()
  relayEvents = {}
  // Most cases are about a key this app generated; imported keys have their own.
  await AsyncStorage.setItem(`nostrKeyGeneratedHere:${NPUB}`, "1")
  mockSubscribeMany.mockImplementation(fakeSubscribe)
  mockGetEvent.mockReturnValue(undefined)
  mockPublish.mockResolvedValue({ successfulRelays: [FLASH, DAMUS] })
  allRelays("empty")
  jest.spyOn(console, "warn").mockImplementation(() => {})
})

describe("ensureProfileExists", () => {
  it("checks every publish relay plus nos.lol", () => {
    expect(ep.PROFILE_CHECK_RELAYS).toEqual([FLASH, ISLAND, DAMUS, NOSLOL])
  })

  it("publishes a minimal profile when relays answer and none has one", async () => {
    await expect(ensure()).resolves.toBe("published")
    const template = signer.signEvent.mock.calls[0][0] as {
      kind: number
      content: string
    }
    expect(template.kind).toBe(0)
    expect(JSON.parse(template.content)).toEqual({
      name: "marcia",
      username: "marcia",
      // eslint-disable-next-line camelcase
      flash_username: "marcia",
      lud16: "marcia@flashapp.me",
      nip05: "marcia@flashapp.me",
    })
    expect(mockPublish).toHaveBeenCalledTimes(1)
    expect(mockPublish.mock.calls[0][2]).toEqual([FLASH, ISLAND, DAMUS])
  })

  it("leaves a profile found on any relay alone", async () => {
    behaviour[NOSLOL] = "found"
    await expect(ensure()).resolves.toBe("exists")
    expect(signer.signEvent).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("leaves a profile in the runtime store alone, without asking relays", async () => {
    mockGetEvent.mockReturnValue({ kind: 0 })
    await expect(ensure()).resolves.toBe("exists")
    expect(mockGetEvent).toHaveBeenCalledWith(`0:${PK}`)
    expect(mockSubscribeMany).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("leaves a profile in the chat cache alone, without asking relays", async () => {
    await AsyncStorage.setItem(ep.profileEventCacheKey(PK), "{}")
    await expect(ensure()).resolves.toBe("exists")
    expect(mockSubscribeMany).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("keeps a newer saved copy that arrived while the relays were answering", async () => {
    behaviour[DAMUS] = "found"
    relayEvents[DAMUS] = profileEvent(100, { name: "old" })
    const newer = JSON.stringify(profileEvent(200, { name: "new" }))
    const checking = ensure()
    await AsyncStorage.setItem(ep.profileEventCacheKey(PK), newer)
    await expect(checking).resolves.toBe("exists")
    expect(await AsyncStorage.getItem(ep.profileEventCacheKey(PK))).toBe(newer)
  })

  it("does nothing when every relay read fails", async () => {
    allRelays("fail")
    await expect(ensure()).resolves.toBe("unverified")
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("does nothing with fewer than two real EOSE answers", async () => {
    allRelays("fail")
    behaviour[FLASH] = "empty"
    await expect(ensure()).resolves.toBe("unverified")
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("does nothing when no core relay answered", async () => {
    allRelays("fail")
    behaviour[DAMUS] = "empty"
    behaviour[NOSLOL] = "empty"
    await expect(ensure()).resolves.toBe("unverified")
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("publishes with exactly two answers, one core and one public", async () => {
    allRelays("fail")
    behaviour[ISLAND] = "empty"
    behaviour[DAMUS] = "empty"
    await expect(ensure()).resolves.toBe("published")
  })

  it("does nothing when only the core relays answered: an imported key's profile is on public relays", async () => {
    allRelays("fail")
    behaviour[FLASH] = "empty"
    behaviour[ISLAND] = "empty"
    await expect(ensure()).resolves.toBe("unverified")
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("never follows a profile another publisher saved during the check", async () => {
    // The profile editor publishes while the relays are being asked.
    mockSubscribeMany.mockImplementation((...args: Parameters<typeof fakeSubscribe>) => {
      ep.markProfileKnown(PK)
      return fakeSubscribe(...args)
    })
    await expect(ensure()).resolves.toBe("exists")
    expect(mockSubscribeMany).toHaveBeenCalled()
    expect(signer.signEvent).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("does nothing without a username, before any relay is asked", async () => {
    await expect(ensure({ username: "  ", npub: NPUB })).resolves.toBe("no-username")
    expect(mockSubscribeMany).not.toHaveBeenCalled()
    expect(signer.signEvent).not.toHaveBeenCalled()
  })

  it("never names a key the account does not have registered (mismatch)", async () => {
    await expect(ensure({ username: "marcia", npub: OTHER_NPUB })).resolves.toBe(
      "not-linked",
    )
    expect(mockSubscribeMany).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("never names a key while the account has no npub (foreign or unregistered key)", async () => {
    await expect(ensure({ username: "marcia", npub: null })).resolves.toBe("not-linked")
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("reports a failure when no core relay accepted the profile", async () => {
    mockPublish.mockResolvedValue({ successfulRelays: [DAMUS] })
    await expect(ensure()).resolves.toBe("failed")
  })

  it("reports a failure, never a throw, when signing fails", async () => {
    signer.signEvent.mockRejectedValueOnce(new Error("no key"))
    await expect(ensure()).resolves.toBe("failed")
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("runs one check and one publish for concurrent callers", async () => {
    const results = await Promise.all([ensure(), ensure(), ensure()])
    expect(results).toEqual(["published", "published", "published"])
    expect(mockSubscribeMany).toHaveBeenCalledTimes(ep.PROFILE_CHECK_RELAYS.length)
    expect(mockPublish).toHaveBeenCalledTimes(1)
  })

  it("does not ask the relays again once this process saw or made a profile", async () => {
    await ensure()
    mockSubscribeMany.mockClear()
    await expect(ensure()).resolves.toBe("exists")
    expect(mockSubscribeMany).not.toHaveBeenCalled()
    expect(mockPublish).toHaveBeenCalledTimes(1)
  })

  it("asks again after an unverified check", async () => {
    allRelays("fail")
    await ensure()
    allRelays("empty")
    await expect(ensure()).resolves.toBe("published")
  })
})

describe("queryRelayForProfile", () => {
  it("reads a real EOSE with no event as empty", async () => {
    behaviour[FLASH] = "empty"
    await expect(ep.queryRelayForProfile(FLASH, PK, 50)).resolves.toBe("empty")
  })

  it("reads an EOSE followed by a close (a dropped relay) as failed", async () => {
    behaviour[FLASH] = "fail"
    await expect(ep.queryRelayForProfile(FLASH, PK, 50)).resolves.toBe("failed")
  })

  it("reads a relay that never answers as failed, and closes the subscription", async () => {
    behaviour[FLASH] = "silent"
    await expect(ep.queryRelayForProfile(FLASH, PK, 20)).resolves.toBe("failed")
    const sub = mockSubscribeMany.mock.results[0].value as { close: jest.Mock }
    await Promise.resolve()
    expect(sub.close).toHaveBeenCalled()
  })

  it("keeps nostr-tools' own EOSE timeout past ours", async () => {
    await ep.queryRelayForProfile(FLASH, PK, 50)
    const params = mockSubscribeMany.mock.calls[0][2] as SubParams
    expect(params.maxWait).toBeGreaterThan(50)
  })

  it("ignores an event for another pubkey", async () => {
    mockSubscribeMany.mockImplementationOnce(
      (_r: string[], _f: unknown, params: SubParams) => {
        setTimeout(() => {
          params.onevent?.({ kind: 0, pubkey: "c".repeat(64) })
          params.oneose?.()
        }, 0)
        return { close: jest.fn() }
      },
    )
    await expect(ep.queryRelayForProfile(FLASH, PK, 50)).resolves.toBe("empty")
  })

  it("reads a throwing subscribe as failed", async () => {
    mockSubscribeMany.mockImplementationOnce(() => {
      throw new Error("bad url")
    })
    await expect(ep.queryRelayForProfile(FLASH, PK, 50)).resolves.toBe("failed")
  })
})

describe("an imported key", () => {
  beforeEach(async () => {
    await AsyncStorage.removeItem(`nostrKeyGeneratedHere:${NPUB}`)
  })

  it("never gets a profile on its own, and no relay is asked", async () => {
    expect(await ensure()).toBe("imported")
    expect(mockSubscribeMany).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("gets one when the owner asks and every check passes", async () => {
    const result = await ep.ensureProfileExists(
      signer,
      { username: "marcia", npub: NPUB },
      DOMAIN,
      { userRequested: true },
    )
    expect(result).toBe("published")
    expect(mockPublish).toHaveBeenCalledTimes(1)
  })

  it("is still left alone on the owner's request when a profile exists", async () => {
    behaviour[DAMUS] = "found"
    const result = await ep.ensureProfileExists(
      signer,
      { username: "marcia", npub: NPUB },
      DOMAIN,
      { userRequested: true },
    )
    expect(result).toBe("exists")
    expect(mockPublish).not.toHaveBeenCalled()
  })
})

const profileEvent = (createdAt: number, content: object) => ({
  kind: 0,
  pubkey: PK,
  content: JSON.stringify(content),
  // Nostr wire format.
  // eslint-disable-next-line camelcase
  created_at: createdAt,
  id: `id${createdAt}`,
  sig: "s",
  tags: [],
})

describe("lookupProfile", () => {
  it("returns the newest profile across relays, runtime and cache", async () => {
    behaviour[DAMUS] = "found"
    relayEvents[DAMUS] = profileEvent(200, { name: "relay" })
    mockGetEvent.mockReturnValue(profileEvent(100, { name: "runtime" }))
    await AsyncStorage.setItem(
      `user_profile_event:${PK}`,
      JSON.stringify(profileEvent(150, { name: "cache" })),
    )
    const found = await ep.lookupProfile(PK)
    expect(found.status).toBe("found")
    expect(JSON.parse(found.event.content).name).toBe("relay")
  })

  it("prefers a newer local copy over an older relay copy", async () => {
    behaviour[DAMUS] = "found"
    relayEvents[DAMUS] = profileEvent(100, { name: "relay" })
    mockGetEvent.mockReturnValue(profileEvent(300, { name: "runtime" }))
    const found = await ep.lookupProfile(PK)
    expect(JSON.parse(found.event.content).name).toBe("runtime")
  })

  it("is unknown when no relay answers, even with a cached copy", async () => {
    allRelays("fail")
    mockGetEvent.mockReturnValue(profileEvent(100, { name: "runtime" }))
    expect(await ep.lookupProfile(PK)).toEqual({ status: "unknown" })
  })

  it("is unknown when only the core relays answer: the phone's copy may be stale", async () => {
    allRelays("fail")
    behaviour[FLASH] = "empty"
    behaviour[ISLAND] = "found"
    relayEvents[ISLAND] = profileEvent(120, { name: "core" })
    mockGetEvent.mockReturnValue(profileEvent(100, { name: "runtime" }))
    expect(await ep.lookupProfile(PK)).toEqual({ status: "unknown" })
  })

  it("is none only on the same proof as a missing profile", async () => {
    expect(await ep.lookupProfile(PK)).toEqual({ status: "none" })
    allRelays("fail")
    behaviour[FLASH] = "empty"
    behaviour[ISLAND] = "empty"
    expect(await ep.lookupProfile(PK)).toEqual({ status: "unknown" })
  })

  it("ignores a cached row for another key", async () => {
    await AsyncStorage.setItem(
      `user_profile_event:${PK}`,
      JSON.stringify({ ...profileEvent(100, { name: "x" }), pubkey: "b".repeat(64) }),
    )
    expect(await ep.lookupProfile(PK)).toEqual({ status: "none" })
  })
})

describe("mergeProfileContent", () => {
  it("keeps every field the edit did not touch, known or not", () => {
    const existing = JSON.stringify({
      // eslint-disable-next-line camelcase
      display_name: "Marcia",
      about: "hello",
      nip05: "marcia@example.com",
      lud16: "marcia@wallet.example",
      bot: false,
    })
    const merged = JSON.parse(ep.mergeProfileContent(existing, { name: "marcia2" }))
    expect(merged).toEqual({
      // eslint-disable-next-line camelcase
      display_name: "Marcia",
      about: "hello",
      nip05: "marcia@example.com",
      lud16: "marcia@wallet.example",
      bot: false,
      name: "marcia2",
    })
  })

  it("leaves a field alone on undefined and clears it on an empty string", () => {
    const existing = JSON.stringify({ about: "hello", website: "https://a.example" })
    const merged = JSON.parse(
      ep.mergeProfileContent(existing, { about: undefined, website: "" }),
    )
    expect(merged).toEqual({ about: "hello", website: "" })
  })

  it("starts from nothing when there is no profile or it is not an object", () => {
    expect(JSON.parse(ep.mergeProfileContent(undefined, { name: "a" }))).toEqual({
      name: "a",
    })
    expect(JSON.parse(ep.mergeProfileContent("not json", { name: "a" }))).toEqual({
      name: "a",
    })
    expect(JSON.parse(ep.mergeProfileContent("[1]", { name: "a" }))).toEqual({
      name: "a",
    })
  })
})

describe("profileContentForEdit", () => {
  it("lays the edit over the profile on the relays", async () => {
    behaviour[DAMUS] = "found"
    relayEvents[DAMUS] = profileEvent(200, {
      nip05: "marcia@example.com",
      about: "hello",
    })
    const content = JSON.parse(await ep.profileContentForEdit(PK, { name: "m" }))
    expect(content).toEqual({ nip05: "marcia@example.com", about: "hello", name: "m" })
  })

  it("refuses when the current profile cannot be confirmed", async () => {
    allRelays("fail")
    await expect(ep.profileContentForEdit(PK, { name: "m" })).rejects.toBeInstanceOf(
      ep.ProfileUnconfirmedError,
    )
  })

  it("publishes just the edit when there is provably no profile", async () => {
    expect(JSON.parse(await ep.profileContentForEdit(PK, { name: "m" }))).toEqual({
      name: "m",
    })
  })
})

describe("holdAutomaticProfile", () => {
  it("lets a running check finish, then stops new ones", async () => {
    const running = ensure()
    // Let the check get past its key-origin read and register as running.
    for (let i = 0; i < 20; i += 1) await Promise.resolve()
    await ep.holdAutomaticProfile(PK)
    expect(await running).toBe("published")
    expect(mockPublish).toHaveBeenCalledTimes(1)
    mockSubscribeMany.mockClear()
    expect(await ensure()).toBe("exists")
    expect(mockSubscribeMany).not.toHaveBeenCalled()
  })

  it("stops the automatic profile before an edit reads the relays", async () => {
    await ep.profileContentForEdit(PK, { name: "m" })
    expect(await ensure()).toBe("exists")
    expect(mockPublish).not.toHaveBeenCalled()
  })
})
