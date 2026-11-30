import {
  makeReceiver,
  parseAmount,
  type Store,
  type Transport,
  type Receipt,
  type Entry,
} from "@app/screens/usdt-receive/usdt-engine"
import { usdtPaymentURI } from "@app/screens/usdt-receive/usdt-format"

const WALLET = "0x1111111111111111111111111111111111111111"
const RECIPIENT = "0x2222222222222222222222222222222222222222"
const USDT = "0xdAC17F958D2ee523a2206206994597C13D831ec7"

const hex64 = (n: number) => n.toString(16).padStart(64, "0")

function memStore(): Store & { entries: Entry[] } {
  const entries: Entry[] = []
  return {
    entries,
    async read() {
      return entries.length ? entries[entries.length - 1] : null
    },
    async write(e) {
      entries.push(e)
    },
  }
}

function memTransport(opts: { supported?: boolean; failCreateOnce?: boolean } = {}) {
  const receipts = new Map<string, Receipt>()
  const createCalls: Array<{ amountMinor: number; requestId: string }> = []
  let failOnce = Boolean(opts.failCreateOnce)
  const t: Transport = {
    async supported() {
      return opts.supported ?? true
    },
    async create(_w, amountMinor, requestId) {
      createCalls.push({ amountMinor, requestId })
      if (failOnce) {
        failOnce = false
        throw new Error("network")
      }
      const r: Receipt = {
        id: requestId,
        recipientWalletId: WALLET,
        amountMinor,
        address: RECIPIENT,
        network: "ETHEREUM",
        status: "AWAITING_PAYMENT",
      }
      receipts.set(requestId, r)
      return r
    },
    async status(id) {
      const r = receipts.get(id)
      if (!r) throw new Error("not found")
      return r
    },
  }
  const byId = (id: string) => {
    const receipt = receipts.get(id)
    if (!receipt) throw new Error("Missing fixture")
    return receipt
  }
  return { t, receipts, createCalls, byId }
}

describe("usdt-engine", () => {
  test("golden QR uses mainnet USDT contract and checksum receiver", () => {
    const uri = usdtPaymentURI(RECIPIENT, 125)
    expect(uri).toContain(USDT)
    expect(uri).toContain("@1/transfer")
    expect(uri).toContain("1250000")
    expect(uri).toContain("0x2222222222222222222222222222222222222222")
  })

  test("retry after response loss reuses requestId and persisted draft", async () => {
    const store = memStore()
    const { t, createCalls } = memTransport({ failCreateOnce: true })
    const r = makeReceiver(WALLET, store, t, () => hex64(1))
    await expect(r.create(125)).rejects.toThrow()
    const entry = await r.create(125)
    expect(entry.requestId).toBe(hex64(1))
    expect(createCalls).toHaveLength(2)
    expect(createCalls[0].requestId).toBe(createCalls[1].requestId)
    expect(createCalls[0].amountMinor).toBe(125)
  })

  test("app restart restores draft and follows same requestId", async () => {
    const store = memStore()
    const { t, createCalls } = memTransport()
    const r1 = makeReceiver(WALLET, store, t, () => hex64(2))
    const e1 = await r1.create(125)
    const r2 = makeReceiver(WALLET, store, t, () => hex64(99))
    const restored = await r2.restore()
    expect(restored?.requestId).toBe(e1.requestId)
    const followed = await r2.follow(e1.requestId)
    expect(followed.requestId).toBe(e1.requestId)
    expect(createCalls).toHaveLength(1)
  })

  test("two concurrent same-amount creates send exactly once", async () => {
    const store = memStore()
    const { t, createCalls } = memTransport()
    const r = makeReceiver(WALLET, store, t, () => hex64(3))
    const [a, b] = await Promise.all([r.create(125), r.create(125)])
    expect(a.requestId).toBe(b.requestId)
    expect(createCalls).toHaveLength(1)
  })

  test("wrong binding fields and malformed address fail", async () => {
    const store = memStore()
    const { t, receipts, byId } = memTransport()
    const r = makeReceiver(WALLET, store, t, () => hex64(4))
    const e = await r.create(125)
    const bad = {
      ...byId(e.requestId),
      recipientWalletId: "0x" + "9".repeat(40),
    }
    receipts.set(e.requestId, bad)
    await expect(r.refresh()).rejects.toThrow()
    const badAddr = {
      ...byId(e.requestId),
      recipientWalletId: WALLET,
      address: "0x1234",
    }
    receipts.set(e.requestId, badAddr)
    await expect(r.refresh()).rejects.toThrow()
  })

  test("confirmed wallet credit remains terminal across repeat reads", async () => {
    const store = memStore()
    const { t, receipts, byId } = memTransport()
    const receiver = makeReceiver(WALLET, store, t, () => hex64(7))
    const e = await receiver.create(125)
    const initial = byId(e.requestId)
    receipts.set(e.requestId, { ...initial, status: "DETECTED" })
    expect((await receiver.refresh())?.receipt?.status).toBe("DETECTED")
    receipts.set(e.requestId, { ...initial, status: "PAID" })
    expect((await receiver.refresh())?.receipt?.status).toBe("PAID")
    const writes = store.entries.length
    receipts.set(e.requestId, initial)
    expect((await receiver.refresh())?.receipt?.status).toBe("PAID")
    expect(store.entries).toHaveLength(writes)
  })
  test("a newly detected transfer prevents replacing an awaiting request", async () => {
    const store = memStore()
    const { t, receipts, byId } = memTransport()
    const first = hex64(9)
    const receiver = makeReceiver(WALLET, store, t, () => first)
    await receiver.create(125)
    receipts.set(first, { ...byId(first), status: "DETECTED" })
    await expect(receiver.newRequest(first, 200)).rejects.toThrow()
    expect((await receiver.restore())?.receipt?.status).toBe("DETECTED")
  })

  test("amount parsing preserves cents and rejects excess precision", () => {
    expect(parseAmount("1.25")).toBe(125)
    expect(parseAmount("0.01")).toBe(1)
    for (const s of ["1.251", "1e5", "-1", "0", "Infinity"])
      expect(parseAmount(s)).toBeUndefined()
  })
})
