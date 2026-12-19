/**
 * addToContactList — the list a payment's recipient is added to.
 *
 * The old version edited the loaded list in place, returned nothing, and gave
 * up when no list was loaded, so a sender could pay someone and still be told
 * on the next send that they had never paid them.
 */
import type { Event } from "nostr-tools"

const mockQuerySync = jest.fn()
const mockPublish = jest.fn()
jest.mock("@app/utils/nostr/pool", () => ({
  pool: {
    querySync: (...args: unknown[]) => mockQuerySync(...args),
    publish: (...args: unknown[]) => mockPublish(...args),
  },
}))
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({ nostrRuntime: {} }))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const nostr = require("@app/utils/nostr")

const add = (
  hexPubKeyToAdd: string,
  confirmOverwrite: () => Promise<boolean>,
  contactsEvent?: Event,
) => nostr.addToContactList({ signer, hexPubKeyToAdd, confirmOverwrite, contactsEvent })

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const NEW = "c".repeat(64)

const list = (tags: string[][], createdAt = 1000): Event => ({
  id: "id",
  sig: "sig",
  kind: 3,
  pubkey: ME,
  content: "relay hints",
  // eslint-disable-next-line camelcase
  created_at: createdAt,
  tags,
})

const signer = {
  getPublicKey: jest.fn(async () => ME),
  signEvent: jest.fn(async (event) => ({ ...event, id: "signed", sig: "sig" })),
}

const yes = jest.fn(async () => true)
const no = jest.fn(async () => false)

describe("addToContactList", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockQuerySync.mockResolvedValue([])
    mockPublish.mockReturnValue([Promise.resolve("ok")])
  })

  it("returns a new list with the contact added, leaving the loaded one untouched", async () => {
    const loaded = list([["p", FRIEND]])
    const result = await add(NEW, yes, loaded)

    expect(result.tags).toEqual([
      ["p", FRIEND],
      ["p", NEW],
    ])
    expect(result.content).toBe("relay hints")
    expect(result.created_at).toBeGreaterThan(loaded.created_at)
    expect(loaded.tags).toEqual([["p", FRIEND]])
    expect(mockPublish).toHaveBeenCalledTimes(1)
    expect(mockQuerySync).not.toHaveBeenCalled()
  })

  it("still returns the new list when every relay refuses it", async () => {
    mockPublish.mockReturnValue([Promise.reject(new Error("blocked"))])
    const result = await add(NEW, yes, list([["p", FRIEND]]))
    expect(result.tags).toContainEqual(["p", NEW])
  })

  it("does nothing for someone already on the loaded list", async () => {
    const result = await add(FRIEND, yes, list([["p", FRIEND]]))
    expect(result).toBeUndefined()
    expect(signer.signEvent).not.toHaveBeenCalled()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("extends the newest list on the relays when none is loaded", async () => {
    mockQuerySync.mockResolvedValue([
      list([["p", FRIEND]], 500),
      list(
        [
          ["p", FRIEND],
          ["p", ME],
        ],
        900,
      ),
    ])
    const result = await add(NEW, no)

    expect(no).not.toHaveBeenCalled()
    expect(result.tags).toEqual([
      ["p", FRIEND],
      ["p", ME],
      ["p", NEW],
    ])
  })

  it("hands back the relays' list when the contact is already on it", async () => {
    const onRelays = list([["p", NEW]])
    mockQuerySync.mockResolvedValue([onRelays])
    const result = await add(NEW, no)

    expect(result).toBe(onRelays)
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("starts a new list when there is none anywhere and the caller agrees", async () => {
    const result = await add(NEW, yes)
    expect(yes).toHaveBeenCalledTimes(1)
    expect(result.tags).toEqual([["p", NEW]])
  })

  it("creates nothing when the caller declines a new list", async () => {
    const result = await add(NEW, no)
    expect(result).toBeUndefined()
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it("treats a failed relay lookup as no list found", async () => {
    mockQuerySync.mockRejectedValue(new Error("offline"))
    const result = await add(NEW, yes)
    expect(result.tags).toEqual([["p", NEW]])
  })
})
