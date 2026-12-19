import {
  loadPendingContacts,
  markContactsSynced,
  queueContactForSync,
} from "@app/nostr/contact-sync"

const store = new Map<string, string>()

jest.mock("@app/utils/storage", () => ({
  loadJson: jest.fn(async (key: string) => {
    const raw = store.get(key)
    return raw ? JSON.parse(raw) : null
  }),
  saveJson: jest.fn(async (key: string, value: unknown) => {
    store.set(key, JSON.stringify(value))
    return true
  }),
}))

describe("contacts waiting to be added to the Nostr list", () => {
  beforeEach(() => store.clear())

  it("starts empty", async () => {
    expect(await loadPendingContacts("acct-1")).toEqual([])
  })

  it("keeps a paid recipient waiting until the list is confirmed", async () => {
    expect(await queueContactForSync("acct-1", "pk-a")).toEqual(["pk-a"])
    expect(await queueContactForSync("acct-1", "pk-b")).toEqual(["pk-a", "pk-b"])
    expect(await loadPendingContacts("acct-1")).toEqual(["pk-a", "pk-b"])
  })

  it("queues a recipient once however often they are paid", async () => {
    await queueContactForSync("acct-1", "pk-a")
    expect(await queueContactForSync("acct-1", "pk-a")).toEqual(["pk-a"])
  })

  it("drops only the contacts that were synced", async () => {
    await queueContactForSync("acct-1", "pk-a")
    await queueContactForSync("acct-1", "pk-b")
    await markContactsSynced("acct-1", ["pk-a"])
    expect(await loadPendingContacts("acct-1")).toEqual(["pk-b"])
  })

  it("keeps each account's queue apart", async () => {
    await queueContactForSync("acct-1", "pk-a")
    expect(await loadPendingContacts("acct-2")).toEqual([])
  })

  it("still offers the one contact when the account is unknown, saving nothing", async () => {
    expect(await queueContactForSync(undefined, "pk-a")).toEqual(["pk-a"])
    await markContactsSynced(undefined, ["pk-a"])
    expect(store.size).toBe(0)
  })

  it("ignores a corrupt queue", async () => {
    store.set("nostr_contact_sync_pending:acct-1", JSON.stringify("oops"))
    expect(await loadPendingContacts("acct-1")).toEqual([])
  })
})
