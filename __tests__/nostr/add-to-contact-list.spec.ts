/**
 * addToContactList and lookupContactList — the contact list a payment's
 * recipient is added to.
 *
 * A Nostr contact list is replaced whole on every update, so the rule these
 * tests hold is: never publish a list that lacks contacts the user already
 * has. A new list is created only when the relays have positively answered
 * that none exists; a failed or timed-out lookup publishes nothing.
 */
import type { Event } from "nostr-tools"

type RelayBehaviour =
  | { kind: "answers"; events: Event[] }
  | { kind: "silent"; events?: Event[] }
  | { kind: "unreachable" }
  | { kind: "closes" }

let relays: Record<string, RelayBehaviour> = {}
const mockPublish = jest.fn()

type SubParams = {
  onevent: (event: Event) => void
  oneose: () => void
  onclose: (reason: string) => void
}

jest.mock("@app/utils/nostr/pool", () => ({
  pool: {
    publish: (...args: unknown[]) => mockPublish(...args),
    ensureRelay: async (url: string) => {
      const behaviour = relays[url] ?? { kind: "unreachable" }
      if (behaviour.kind === "unreachable") throw new Error("connection failed")
      return {
        subscribe: (_filters: unknown, params: SubParams) => {
          setTimeout(() => {
            if (behaviour.kind === "closes") {
              params.onclose("relay closed")
              return
            }
            behaviour.events?.forEach((event) => params.onevent(event))
            if (behaviour.kind === "answers") params.oneose()
          }, 10)
          return { close: jest.fn() }
        },
      }
    },
  },
}))
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({ nostrRuntime: {} }))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const nostr = require("@app/utils/nostr")

const FLASH = "wss://relay.flashapp.me"
const DAMUS = "wss://relay.damus.io"
const PRIMAL = "wss://relay.primal.net"
const NOS = "wss://nos.lol"
const PURPLE = "wss://purplepag.es"
const ALL = [FLASH, DAMUS, PRIMAL, NOS, PURPLE]

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const OTHER_FRIEND = "d".repeat(64)
const NEW = "c".repeat(64)

const list = (tags: string[][], createdAt = 1000): Event => ({
  id: `id-${createdAt}`,
  sig: "sig",
  kind: 3,
  pubkey: ME,
  content: "relay hints",
  // eslint-disable-next-line camelcase
  created_at: createdAt,
  tags,
})

const every = (behaviour: RelayBehaviour) =>
  Object.fromEntries(ALL.map((url) => [url, behaviour]))

const signer = {
  getPublicKey: jest.fn(async () => ME),
  signEvent: jest.fn(async (event) => ({ ...event, id: "signed", sig: "sig" })),
}

/** Runs a call to completion, letting the lookup's deadline pass if it must. */
const settle = async <T>(promise: Promise<T>): Promise<T> => {
  await jest.advanceTimersByTimeAsync(20_000)
  return promise
}

const add = (
  hexPubKeysToAdd: string[],
  options: { contactsEvent?: Event; createIfNone?: boolean } = {},
) =>
  settle<Event | undefined>(
    nostr.addToContactList({ signer, hexPubKeysToAdd, ...options }),
  )

const lookup = () =>
  settle<{ status: string; event?: Event }>(nostr.lookupContactList(ME))

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  nostr.resetContactListWrites()
  relays = every({ kind: "answers", events: [] })
  mockPublish.mockReturnValue([Promise.resolve("ok")])
})

afterEach(() => {
  jest.useRealTimers()
})

describe("lookupContactList", () => {
  it("reports none when every relay answers that it has no list", async () => {
    expect(await lookup()).toEqual({ status: "none" })
  })

  it("reports the newest list any relay holds", async () => {
    relays[DAMUS] = { kind: "answers", events: [list([["p", FRIEND]], 500)] }
    relays[PURPLE] = { kind: "answers", events: [list([["p", FRIEND]], 900)] }
    const result = await lookup()
    expect(result.status).toBe("found")
    expect(result.event?.created_at).toBe(900)
  })

  it("finds a list held only by a relay that never finishes answering", async () => {
    relays = every({ kind: "unreachable" })
    relays[NOS] = { kind: "silent", events: [list([["p", FRIEND]])] }
    expect((await lookup()).status).toBe("found")
  })

  it("is unknown, not none, when no relay can be reached", async () => {
    relays = every({ kind: "unreachable" })
    expect(await lookup()).toEqual({ status: "unknown" })
  })

  it("is unknown when the relays connect but go quiet", async () => {
    relays = every({ kind: "silent" })
    expect(await lookup()).toEqual({ status: "unknown" })
  })

  it("is unknown when the relays close the request", async () => {
    relays = every({ kind: "closes" })
    expect(await lookup()).toEqual({ status: "unknown" })
  })

  it("is unknown when only two relays answer", async () => {
    relays = every({ kind: "unreachable" })
    relays[FLASH] = { kind: "answers", events: [] }
    relays[DAMUS] = { kind: "answers", events: [] }
    expect(await lookup()).toEqual({ status: "unknown" })
  })

  it("accepts none once three relays answer", async () => {
    relays = every({ kind: "unreachable" })
    relays[FLASH] = { kind: "answers", events: [] }
    relays[DAMUS] = { kind: "answers", events: [] }
    relays[PRIMAL] = { kind: "answers", events: [] }
    expect(await lookup()).toEqual({ status: "none" })
  })

  it("ignores events that are not this key's contact list", async () => {
    relays[DAMUS] = {
      kind: "answers",
      events: [{ ...list([["p", FRIEND]]), pubkey: "e".repeat(64) }],
    }
    expect(await lookup()).toEqual({ status: "none" })
  })
})

describe("addToContactList", () => {
  describe("with a list loaded on this device", () => {
    it("adds to it, keeping every existing contact and leaving it untouched", async () => {
      const loaded = list([["p", FRIEND]])
      const result = await add([NEW], { contactsEvent: loaded })

      expect(result?.tags).toEqual([
        ["p", FRIEND],
        ["p", NEW],
      ])
      expect(result?.content).toBe("relay hints")
      expect(result?.created_at).toBeGreaterThan(loaded.created_at)
      expect(loaded.tags).toEqual([["p", FRIEND]])
      expect(mockPublish).toHaveBeenCalledTimes(1)
    })

    it("builds on the relays' list when it is newer, so contacts added elsewhere survive", async () => {
      relays[PRIMAL] = {
        kind: "answers",
        events: [
          list(
            [
              ["p", FRIEND],
              ["p", OTHER_FRIEND],
            ],
            2000,
          ),
        ],
      }
      const result = await add([NEW], { contactsEvent: list([["p", FRIEND]], 1000) })

      expect(result?.tags).toEqual([
        ["p", FRIEND],
        ["p", OTHER_FRIEND],
        ["p", NEW],
      ])
      expect(result?.created_at).toBeGreaterThan(2000)
    })

    it("keeps the loaded list when the relays hold an older one", async () => {
      relays[PRIMAL] = { kind: "answers", events: [list([["p", OTHER_FRIEND]], 10)] }
      const result = await add([NEW], { contactsEvent: list([["p", FRIEND]], 1000) })
      expect(result?.tags).toEqual([
        ["p", FRIEND],
        ["p", NEW],
      ])
    })

    it("publishes nothing when the relays cannot be reached: the loaded copy may be stale", async () => {
      relays = every({ kind: "unreachable" })
      const result = await add([NEW], { contactsEvent: list([["p", FRIEND]]) })

      expect(result).toBeUndefined()
      expect(signer.signEvent).not.toHaveBeenCalled()
      expect(mockPublish).not.toHaveBeenCalled()
    })

    it("reports nothing done when every relay refuses the new list, so the caller retries", async () => {
      mockPublish.mockImplementation(() => [Promise.reject(new Error("blocked"))])
      const result = await add([NEW], { contactsEvent: list([["p", FRIEND]]) })
      expect(result).toBeUndefined()
    })

    it("publishes nothing for someone already on it, and confirms the list", async () => {
      const loaded = list([["p", FRIEND]])
      const result = await add([FRIEND], { contactsEvent: loaded })

      expect(result).toBe(loaded)
      expect(signer.signEvent).not.toHaveBeenCalled()
      expect(mockPublish).not.toHaveBeenCalled()
    })

    it("adds several waiting contacts in one update, skipping repeats", async () => {
      const result = await add([NEW, FRIEND, OTHER_FRIEND, NEW], {
        contactsEvent: list([["p", FRIEND]]),
      })

      expect(result?.tags).toEqual([
        ["p", FRIEND],
        ["p", NEW],
        ["p", OTHER_FRIEND],
      ])
      expect(mockPublish).toHaveBeenCalledTimes(1)
    })
  })

  describe("with no list loaded on this device", () => {
    it("extends the list the relays hold, never replacing it", async () => {
      relays[DAMUS] = { kind: "answers", events: [list([["p", FRIEND]], 500)] }
      relays[NOS] = {
        kind: "answers",
        events: [
          list(
            [
              ["p", FRIEND],
              ["p", OTHER_FRIEND],
            ],
            900,
          ),
        ],
      }
      const result = await add([NEW])

      expect(result?.tags).toEqual([
        ["p", FRIEND],
        ["p", OTHER_FRIEND],
        ["p", NEW],
      ])
    })

    it("hands back the relays' list unchanged when the contact is already on it", async () => {
      const onRelays = list([["p", NEW]])
      relays[DAMUS] = { kind: "answers", events: [onRelays] }
      const result = await add([NEW])

      expect(result).toEqual(onRelays)
      expect(mockPublish).not.toHaveBeenCalled()
    })

    it("never creates a list by default, even when the relays positively have none", async () => {
      const result = await add([NEW])

      expect(result).toBeUndefined()
      expect(signer.signEvent).not.toHaveBeenCalled()
      expect(mockPublish).not.toHaveBeenCalled()
    })

    it("creates one for a deliberate user action when the relays positively have none", async () => {
      const result = await add([NEW], { createIfNone: true })
      expect(result?.tags).toEqual([["p", NEW]])
      expect(mockPublish).toHaveBeenCalledTimes(1)
    })

    const unclearAnswers: [string, RelayBehaviour][] = [
      ["the relays cannot be reached", { kind: "unreachable" }],
      ["the relays time out", { kind: "silent" }],
      ["the relays close the request", { kind: "closes" }],
    ]
    unclearAnswers.forEach(([name, behaviour]) => {
      it(`publishes nothing when ${name}, even for a deliberate user action`, async () => {
        relays = every(behaviour)
        const result = await add([NEW], { createIfNone: true })

        expect(result).toBeUndefined()
        expect(signer.signEvent).not.toHaveBeenCalled()
        expect(mockPublish).not.toHaveBeenCalled()
      })
    })

    it("publishes nothing when too few relays answer to be sure", async () => {
      relays = every({ kind: "unreachable" })
      relays[FLASH] = { kind: "answers", events: [] }
      relays[DAMUS] = { kind: "answers", events: [] }
      const result = await add([NEW], { createIfNone: true })

      expect(result).toBeUndefined()
      expect(mockPublish).not.toHaveBeenCalled()
    })
  })
})

describe("removeFromContactList", () => {
  const remove = (hexPubKeysToRemove: string[], contactsEvent?: Event) =>
    settle<Event | undefined>(
      nostr.removeFromContactList({ signer, hexPubKeysToRemove, contactsEvent }),
    )

  it("removes only that contact and keeps every other entry as it was", async () => {
    const tags = [
      ["p", FRIEND, "wss://hint.example", "bestie"],
      ["t", "bitcoin"],
      ["p", OTHER_FRIEND],
    ]
    relays = every({ kind: "answers", events: [list(tags)] })
    const result = await remove([OTHER_FRIEND])
    expect(result?.tags).toEqual(tags.slice(0, 2))
    expect(result?.content).toBe("relay hints")
    expect(mockPublish).toHaveBeenCalledTimes(1)
  })

  it("starts from the relays' list when it is newer than this phone's", async () => {
    relays = every({
      kind: "answers",
      events: [
        list(
          [
            ["p", FRIEND],
            ["p", OTHER_FRIEND],
            ["p", NEW],
          ],
          2000,
        ),
      ],
    })
    const stale = list(
      [
        ["p", FRIEND],
        ["p", OTHER_FRIEND],
      ],
      1000,
    )
    const result = await remove([FRIEND], stale)
    expect(result?.tags).toEqual([
      ["p", OTHER_FRIEND],
      ["p", NEW],
    ])
    expect(result?.created_at).toBeGreaterThan(2000)
  })

  it("publishes nothing when the relays do not answer", async () => {
    relays = every({ kind: "unreachable" })
    const result = await remove([FRIEND], list([["p", FRIEND]]))
    expect(result).toBeUndefined()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("never creates a list when there is none", async () => {
    expect(await remove([FRIEND])).toBeUndefined()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("publishes nothing when the contact is not on the list", async () => {
    const current = list([["p", FRIEND]])
    relays = every({ kind: "answers", events: [current] })
    expect(await remove([NEW])).toEqual(current)
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("ignores a loaded list that belongs to another key", async () => {
    const foreign = { ...list([["p", FRIEND]], 5000), pubkey: "f".repeat(64) }
    expect(await remove([FRIEND], foreign)).toBeUndefined()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("reports failure when no relay accepted the new list", async () => {
    relays = every({ kind: "answers", events: [list([["p", FRIEND]])] })
    mockPublish.mockImplementation(() => [Promise.reject(new Error("rejected"))])
    expect(await remove([FRIEND])).toBeUndefined()
  })
})

describe("contact list writes", () => {
  const remove = (hexPubKeysToRemove: string[], contactsEvent?: Event) =>
    nostr.removeFromContactList({ signer, hexPubKeysToRemove, contactsEvent })

  it("treats a relay that could not be reached as not accepting", async () => {
    relays = every({ kind: "answers", events: [list([["p", FRIEND]])] })
    mockPublish.mockImplementation(() => [
      Promise.resolve("connection failure: timed out"),
      Promise.reject(new Error("rejected")),
    ])
    expect(await settle(remove([FRIEND]))).toBeUndefined()
    expect(await add([NEW])).toBeUndefined()
  })

  it("runs one at a time, so neither loses the other's change", async () => {
    const current = list([
      ["p", FRIEND],
      ["p", OTHER_FRIEND],
    ])
    relays = every({ kind: "answers", events: [current] })
    const adding = nostr.addToContactList({
      signer,
      hexPubKeysToAdd: [NEW],
      contactsEvent: current,
    })
    const removing = remove([FRIEND], current)
    await jest.advanceTimersByTimeAsync(40_000)
    await adding
    const final = await removing
    // The relays still hold the old list; the second write starts from the first's.
    expect(final?.tags).toEqual([
      ["p", OTHER_FRIEND],
      ["p", NEW],
    ])
  })
})
