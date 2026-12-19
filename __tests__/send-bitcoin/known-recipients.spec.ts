import {
  isKnownFlashRecipient,
  listPaidRecipients,
  loadKnownRecipients,
  recipientKey,
  rememberRecipient,
} from "@app/screens/send-bitcoin-screen/known-recipients"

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

const HOST = "flashapp.me"

describe("recipientKey", () => {
  it("keys a Flash username without regard to case", () => {
    expect(recipientKey({ paymentType: "intraledger", destination: "Flash" }, HOST)).toBe(
      "flash:flash",
    )
  })

  it("treats a Flash Lightning address as the same recipient as the username", () => {
    expect(
      recipientKey({ paymentType: "lnurl", destination: "Flash@FlashApp.me" }, HOST),
    ).toBe("flash:flash")
  })

  it("keys an outside Lightning address by the whole address", () => {
    expect(
      recipientKey({ paymentType: "lnurl", destination: "Bob@Example.com" }, HOST),
    ).toBe("lnaddr:bob@example.com")
  })

  it("does not confuse the same name on another domain with a Flash user", () => {
    expect(
      recipientKey({ paymentType: "lnurl", destination: "flash@evil.example" }, HOST),
    ).not.toBe("flash:flash")
  })

  it("keys a raw LNURL by its text", () => {
    expect(recipientKey({ paymentType: "lnurl", destination: "LNURL1ABC" }, HOST)).toBe(
      "lnurl:lnurl1abc",
    )
  })

  it("remembers nothing for invoices, on-chain addresses or empty input", () => {
    expect(
      recipientKey({ paymentType: "lightning", destination: "lnbc1..." }, HOST),
    ).toBeNull()
    expect(
      recipientKey({ paymentType: "onchain", destination: "bc1q..." }, HOST),
    ).toBeNull()
    expect(
      recipientKey({ paymentType: "intraledger", destination: " " }, HOST),
    ).toBeNull()
    expect(
      recipientKey({ paymentType: "lnurl", destination: undefined }, HOST),
    ).toBeNull()
  })
})

describe("known recipients store", () => {
  beforeEach(() => store.clear())

  it("starts empty", async () => {
    expect(await loadKnownRecipients("acct-1")).toEqual([])
  })

  it("remembers a recipient once, across repeat sends", async () => {
    await rememberRecipient("acct-1", "flash:flash")
    await rememberRecipient("acct-1", "flash:flash")
    expect(await loadKnownRecipients("acct-1")).toEqual(["flash:flash"])
  })

  it("moves a recipient paid again to the most recent place", async () => {
    await rememberRecipient("acct-1", "flash:alice")
    await rememberRecipient("acct-1", "flash:bob")
    await rememberRecipient("acct-1", "flash:alice")
    expect(await loadKnownRecipients("acct-1")).toEqual(["flash:bob", "flash:alice"])
  })

  it("keeps each account's recipients apart", async () => {
    await rememberRecipient("acct-1", "flash:flash")
    expect(await loadKnownRecipients("acct-2")).toEqual([])
  })

  it("does nothing without an account or a key", async () => {
    await rememberRecipient(undefined, "flash:flash")
    await rememberRecipient("acct-1", null)
    expect(store.size).toBe(0)
    expect(await loadKnownRecipients(undefined)).toEqual([])
  })

  it("ignores a corrupt record", async () => {
    store.set("known_recipients:acct-1", JSON.stringify({ not: "a list" }))
    expect(await loadKnownRecipients("acct-1")).toEqual([])
  })

  it("is bounded, dropping the oldest entries", async () => {
    store.set(
      "known_recipients:acct-1",
      JSON.stringify(Array.from({ length: 500 }, (_, i) => `flash:user${i}`)),
    )
    await rememberRecipient("acct-1", "flash:newest")
    const known = await loadKnownRecipients("acct-1")
    expect(known).toHaveLength(500)
    expect(known[known.length - 1]).toBe("flash:newest")
    expect(known).not.toContain("flash:user0")
  })
})

describe("isKnownFlashRecipient", () => {
  const stranger = {
    handle: "Flash",
    lnAddressHostname: HOST,
    paidRecipients: [],
    accountContactUsernames: [],
    recipientNostrPubkey: "pubkey-flash",
    nostrContactPubkeys: [],
  }

  it("does not know someone no record mentions", () => {
    expect(isKnownFlashRecipient(stranger)).toBe(false)
  })

  it("knows someone already paid from this device, with no contact list at all", () => {
    expect(isKnownFlashRecipient({ ...stranger, paidRecipients: ["flash:flash"] })).toBe(
      true,
    )
  })

  it("knows someone paid through their Flash Lightning address", async () => {
    store.clear()
    await rememberRecipient(
      "acct-1",
      recipientKey({ paymentType: "lnurl", destination: "flash@flashapp.me" }, HOST),
    )
    expect(
      isKnownFlashRecipient({
        ...stranger,
        paidRecipients: await loadKnownRecipients("acct-1"),
      }),
    ).toBe(true)
  })

  it("knows an account contact, whatever the case", () => {
    expect(
      isKnownFlashRecipient({ ...stranger, accountContactUsernames: ["flash"] }),
    ).toBe(true)
  })

  it("knows a Nostr contact", () => {
    expect(
      isKnownFlashRecipient({ ...stranger, nostrContactPubkeys: ["pubkey-flash"] }),
    ).toBe(true)
  })

  it("does not take a payment to one user as knowing a similar name", () => {
    expect(
      isKnownFlashRecipient({
        ...stranger,
        handle: "flash1",
        paidRecipients: ["flash:flash"],
      }),
    ).toBe(false)
  })
})

describe("listPaidRecipients", () => {
  const keys = ["flash:alice", "lnaddr:bob@example.com", "lnurl:lnurl1abc", "flash:flash"]

  it("lists the most recently paid first", () => {
    expect(listPaidRecipients(keys).map((r) => r.destination)).toEqual([
      "flash",
      "bob@example.com",
      "alice",
    ])
  })

  it("tells Flash users from outside Lightning addresses", () => {
    expect(listPaidRecipients(keys).map((r) => r.kind)).toEqual([
      "flash",
      "lightning-address",
      "flash",
    ])
  })

  it("leaves out raw LNURLs, which nobody can recognise", () => {
    expect(listPaidRecipients(["lnurl:lnurl1abc"])).toEqual([])
  })

  it("narrows to what has been typed, whatever the case", () => {
    expect(listPaidRecipients(keys, " AL ").map((r) => r.destination)).toEqual(["alice"])
    expect(listPaidRecipients(keys, "example").map((r) => r.destination)).toEqual([
      "bob@example.com",
    ])
    expect(listPaidRecipients(keys, "zzz")).toEqual([])
  })

  it("ignores entries it does not understand", () => {
    expect(listPaidRecipients(["flash:", "garbage", "other:thing"])).toEqual([])
  })

  it("is empty for an empty record", () => {
    expect(listPaidRecipients([])).toEqual([])
  })
})
