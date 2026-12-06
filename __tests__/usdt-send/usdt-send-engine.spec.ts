import AsyncStorage from "@react-native-async-storage/async-storage"
import * as Keychain from "react-native-keychain"
import {
  SendInvalid,
  SendRefused,
  formatUsdt,
  makeSender,
  micro,
  parseSendAmount,
  uuidV4,
  type Approval,
  type ApprovalStore,
  type Capability,
  type Quote,
  type Send,
  type SendTransport,
  type Tracked,
} from "@app/screens/usdt-send/usdt-send-engine"
import {
  localSimulation,
  type SimFile,
  type SimState,
} from "@app/screens/usdt-send/local-simulation"
import {
  approvalStore,
  clearUsdtSendsOnLogout,
  secureJson,
  sendScope,
  setSimulationOptIn,
  simulationOptedIn,
} from "@app/screens/usdt-send/usdt-send-store"
import { ethereumSendAddress } from "@app/screens/usdt-send/ethereum-destination"

const TO = "0x52908400098527886E0F7030069857D2E4169EE7" // EIP-55 test vector
const WALLET = "wallet-usdt-1"
const T0 = Date.parse("2026-11-30T12:00:00Z")

function memoryStore(): ApprovalStore & { puts: Approval[] } {
  let all: Approval[] = []
  const puts: Approval[] = []
  return {
    puts,
    async list() {
      return all.map((a) => ({ ...a }))
    },
    async put(a) {
      puts.push({ ...a })
      all = [{ ...a }, ...all.filter((x) => x.quoteId !== a.quoteId)]
    },
  }
}

function memoryFile(): SimFile {
  let state: SimState | null = null
  return {
    async read() {
      return state && JSON.parse(JSON.stringify(state))
    },
    async write(next) {
      state = JSON.parse(JSON.stringify(next))
    },
  }
}

let keyCount = 0
const newKey = async () => {
  const start = keyCount
  keyCount += 16
  return uuidV4(Array.from({ length: 16 }, (_, i) => (i * 7 + start + i + 1) % 256))
}

function simulatedJourney(store = memoryStore(), file = memoryFile()) {
  const clock = { t: T0 }
  const now = () => clock.t
  let ids = 0
  const sim = localSimulation(WALLET, file, now, () => {
    ids += 1
    return String(ids)
  })
  const capability: Capability = {
    mode: "SIMULATED",
    simulated: true,
    walletId: WALLET,
    minAmount: "1.00",
    maxAmount: "1000.00",
    simulatedBalance: "500.00",
    unavailableReason: null,
  }
  const sender = makeSender({
    scope: "a",
    capability,
    store,
    transport: sim,
    newKey,
    now,
  })
  return { sender, sim, store, file, clock, capability, now }
}

const statusOf = (t: Tracked | undefined) =>
  t?.kind === "send" ? t.send.status : t?.kind

describe("exact amounts", () => {
  test("parse, micro-units and display never use floats", () => {
    expect(parseSendAmount("12.5")).toBe("12.5")
    expect(parseSendAmount(" 0.10 ")).toBe("0.10")
    for (const bad of ["", "0", "0.00", "1e3", "-1", "1.234", "01.00", "1,00"])
      expect(parseSendAmount(bad)).toBeUndefined()
    expect((micro("0.1") as number) + (micro("0.2") as number)).toBe(micro("0.3"))
    expect(formatUsdt("1234.5")).toBe("1,234.50 USDT")
    expect(formatUsdt("1.234567")).toBe("1.234567 USDT")
  })

  test("idempotency keys are RFC 4122 version 4", () => {
    const key = uuidV4(new Array(16).fill(255))
    expect(key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })
})

describe("Send destination", () => {
  test("bare addresses, ethereum: links and Flash's USDT transfer QR open USDT Send", () => {
    expect(ethereumSendAddress(TO.toLowerCase())).toBe(TO)
    expect(ethereumSendAddress("ethereum:" + TO + "@1")).toBe(TO)
    expect(
      ethereumSendAddress(
        "ethereum:0xdAC17F958D2ee523a2206206994597C13D831ec7@1/transfer?address=" +
          TO +
          "&uint256=1250000",
      ),
    ).toBe(TO)
  })

  test("other chains, tokens, bad checksums and Bitcoin destinations do not", () => {
    expect(ethereumSendAddress("ethereum:" + TO + "@137")).toBeUndefined()
    expect(
      ethereumSendAddress(
        "ethereum:0x0000000000000000000000000000000000000001@1/transfer?address=" + TO,
      ),
    ).toBeUndefined()
    expect(ethereumSendAddress(TO.replace("E7", "e7"))).toBeUndefined()
    expect(
      ethereumSendAddress("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"),
    ).toBeUndefined()
    expect(ethereumSendAddress("alice")).toBeUndefined()
  })
})

describe("simulated journey (contract v2 §7 table, on this phone)", () => {
  test("the quote is the exact address, network, amount, fee and total", async () => {
    const { sender } = simulatedJourney()
    const q = await sender.quote(TO, "25.00")
    expect(q).toMatchObject({
      simulated: true,
      network: "ethereum",
      asset: "USDT",
      address: TO,
      amount: "25.00",
      fee: "1.25",
      total: "26.25",
    })
    expect(Date.parse(q.expiresAt) - T0).toBe(120_000)
  })

  test("a quote that differs from the request is never shown", async () => {
    const { sim, capability, store } = simulatedJourney()
    const lying = (patch: Partial<Quote>): SendTransport => ({
      ...sim,
      quote: async (...args) => ({ ...(await sim.quote(...args)), ...patch }),
    })
    for (const patch of [
      { address: "0x1111111111111111111111111111111111111111" },
      { amount: "25.01" },
      { total: "26.24" },
      { network: "tron" },
      { simulated: false },
    ]) {
      const s = makeSender({
        scope: "x",
        capability,
        store,
        transport: lying(patch),
        newKey,
      })
      await expect(s.quote(TO, "25.00")).rejects.toEqual(new SendInvalid("QUOTE"))
    }
  })

  test("limits are checked before asking for a quote", async () => {
    const { sender } = simulatedJourney()
    await expect(sender.quote(TO, "0.50")).rejects.toEqual(
      new SendRefused("BELOW_MINIMUM"),
    )
    await expect(sender.quote(TO, "1000.01")).rejects.toEqual(
      new SendRefused("ABOVE_MAXIMUM"),
    )
    await expect(sender.quote("0x123", "5")).rejects.toEqual(new SendInvalid("ADDRESS"))
  })

  test("x.12: no fee quote, nothing approved", async () => {
    const { sender, sim } = simulatedJourney()
    await expect(sender.quote(TO, "8.12")).rejects.toEqual(
      new SendRefused("FEE_QUOTE_UNAVAILABLE"),
    )
    expect(await sim.submissions()).toBe(0)
  })

  test("success (other cents): key stored before submit, double tap makes one transfer, PENDING then COMPLETED at 15 s", async () => {
    const { sender, sim, store, clock } = simulatedJourney()
    const q = await sender.quote(TO, "10.00")
    const order: string[] = []
    const put = store.put.bind(store)
    store.put = async (a) => {
      order.push(a.sendId ? "record-send" : "store-key")
      return put(a)
    }
    const realSubmit = sim.submit
    sim.submit = async (...args) => {
      order.push("submit")
      return realSubmit(...args)
    }

    const [a, b] = await Promise.all([sender.approve(q), sender.approve(q)])
    expect(order.slice(0, 2)).toEqual(["store-key", "submit"])
    expect(a.kind).toBe("send")
    expect(b.kind).toBe("send")
    expect(await sim.submissions()).toBe(1)
    if (a.kind !== "send" || b.kind !== "send") throw new Error("expected sends")
    expect(b.send.id).toBe(a.send.id)
    expect(a.send.status).toBe("PENDING")
    expect(a.approval?.idempotencyKey).toBe(b.approval?.idempotencyKey)

    clock.t += 14_999
    expect(statusOf(await sender.resume(q.id))).toBe("PENDING")
    clock.t += 1
    const reopened = await sender.resume(q.id)
    expect(statusOf(reopened)).toBe("COMPLETED")
    expect(reopened.kind === "send" && reopened.send.txHash).toBeNull()
    expect(await sim.submissions()).toBe(1)
  })

  test("x.13: FAILED at submit (PROVIDER_REJECTED); the simulated balance is unchanged", async () => {
    const { sender, sim } = simulatedJourney()
    const t = await sender.approve(await sender.quote(TO, "5.13"))
    expect(statusOf(t)).toBe("FAILED")
    expect(t.kind === "send" && t.send.failureReason).toBe("PROVIDER_REJECTED")
    expect((await sim.capability()).simulatedBalance).toBe("500.00")
  })

  test("x.23 lost answer: checking, then repeat tap, reopen and Check again find the one send", async () => {
    const { sender, sim } = simulatedJourney()
    const q = await sender.quote(TO, "7.23")
    const first = await sender.approve(q)
    expect(first.kind).toBe("checking")
    expect(await sim.submissions()).toBe(1)
    const again = await sender.approve(q) // repeat tap after the timeout
    const retried = await sender.resume(q.id) // "Check again" / reopen
    expect(again.kind).toBe("send")
    expect(statusOf(retried)).toBe("PENDING")
    expect(await sim.submissions()).toBe(1)
  })

  test("x.42: UNCERTAIN, never re-submitted, COMPLETED at 20 s", async () => {
    const { sender, sim, clock } = simulatedJourney()
    const q = await sender.quote(TO, "6.42")
    expect(statusOf(await sender.approve(q))).toBe("UNCERTAIN")
    clock.t += 19_999
    expect(statusOf(await sender.resume(q.id))).toBe("UNCERTAIN")
    clock.t += 1
    expect(statusOf(await sender.resume(q.id))).toBe("COMPLETED")
    expect(await sim.submissions()).toBe(1)
  })

  test("x.43: the quote lasts 15 s; a late approval is refused before any submit", async () => {
    const { sender, sim, clock } = simulatedJourney()
    const q = await sender.quote(TO, "4.43")
    expect(Date.parse(q.expiresAt) - T0).toBe(15_000)
    clock.t += 15_000
    await expect(sender.approve(q)).rejects.toEqual(new SendRefused("QUOTE_EXPIRED"))
    expect(await sim.submissions()).toBe(0)
    const fresh = await sender.quote(TO, "4.43")
    expect((await sender.approve(fresh)).kind).toBe("send")
    expect(await sim.submissions()).toBe(1)
  })

  test("x.66: PENDING, then FAILED (PROVIDER_FAILED) at 10 s; the reserve is released", async () => {
    const { sender, sim, clock } = simulatedJourney()
    const q = await sender.quote(TO, "3.66")
    expect(statusOf(await sender.approve(q))).toBe("PENDING")
    expect((await sim.capability()).simulatedBalance).toBe("495.09")
    clock.t += 10_000
    const t = await sender.resume(q.id)
    expect(statusOf(t)).toBe("FAILED")
    expect(t.kind === "send" && t.send.failureReason).toBe("PROVIDER_FAILED")
    expect((await sim.capability()).simulatedBalance).toBe("500.00")
  })

  test("x.77: PENDING, then COMPLETED with no hash at 10 s", async () => {
    const { sender, clock } = simulatedJourney()
    const q = await sender.quote(TO, "2.77")
    expect(statusOf(await sender.approve(q))).toBe("PENDING")
    clock.t += 10_000
    const t = await sender.resume(q.id)
    expect(statusOf(t)).toBe("COMPLETED")
    expect(t.kind === "send" && t.send.txHash).toBeNull()
  })

  test("x.99: UNCERTAIN for good, never re-submitted", async () => {
    const { sender, sim, clock } = simulatedJourney()
    const q = await sender.quote(TO, "3.99")
    expect(statusOf(await sender.approve(q))).toBe("UNCERTAIN")
    clock.t += 3_600_000
    for (let i = 0; i < 3; i += 1)
      expect(statusOf(await sender.resume(q.id))).toBe("UNCERTAIN")
    expect(await sim.submissions()).toBe(1)
  })

  test("insufficient balance: more than 500.00 less the fee is refused at the quote", async () => {
    const { sender } = simulatedJourney()
    expect((await sender.quote(TO, "498.75")).total).toBe("500.00")
    await expect(sender.quote(TO, "498.76")).rejects.toEqual(
      new SendRefused("INSUFFICIENT_BALANCE"),
    )
  })

  test("after reopening the app, Activity lists every send with its live status", async () => {
    const store = memoryStore()
    const file = memoryFile()
    const first = simulatedJourney(store, file)
    await first.sender.approve(await first.sender.quote(TO, "10.00"))
    await first.sender.approve(await first.sender.quote(TO, "2.23"))
    // A new process: new sender, same stores, later clock.
    const later = simulatedJourney(store, file)
    later.clock.t = T0 + 30_000
    const list = await later.sender.list()
    expect(list).toHaveLength(2)
    expect(list.map(statusOf).sort()).toEqual(["COMPLETED", "COMPLETED"])
    expect(await later.sim.submissions()).toBe(2)
  })
})

describe("duplicate approvals and process death", () => {
  test("two screens (two senders, one account) approving the same quote at once make one transfer", async () => {
    const store = memoryStore()
    const file = memoryFile()
    const one = simulatedJourney(store, file)
    const two = simulatedJourney(store, file)
    const q = await one.sender.quote(TO, "11.00")
    const results = await Promise.all([
      one.sender.approve(q),
      two.sender.approve(q),
      one.sender.approve(q),
      two.sender.resume(q.id).catch(() => undefined),
    ])
    expect(await one.sim.submissions()).toBe(1)
    const ids = new Set(
      results
        .filter((r) => r?.kind === "send")
        .map((r) => r?.kind === "send" && r.send.id),
    )
    expect(ids.size).toBe(1)
    expect(new Set(store.puts.map((p) => p.idempotencyKey)).size).toBe(1)
  })

  test("killed after the key was stored but before submit: reopen submits once with that key", async () => {
    const store = memoryStore()
    const file = memoryFile()
    const first = simulatedJourney(store, file)
    const q = await first.sender.quote(TO, "12.00")
    first.sim.submit = async () => {
      throw new Error("process died") // the request never left the phone
    }
    expect((await first.sender.approve(q)).kind).toBe("checking")
    expect(await first.sim.submissions()).toBe(0)
    const key = store.puts[0].idempotencyKey

    const reopened = simulatedJourney(store, file) // new process
    reopened.clock.t = T0 + 5_000
    const spy = jest.spyOn(reopened.sim, "submit")
    const t = await reopened.sender.resume(q.id)
    expect(statusOf(t)).toBe("PENDING")
    expect(spy).toHaveBeenCalledWith(q.id, key)
    expect(await reopened.sim.submissions()).toBe(1)
    await reopened.sender.resume(q.id)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  test("killed after submit reached the provider but before the answer: reopen finds it, no second submit", async () => {
    const store = memoryStore()
    const file = memoryFile()
    const first = simulatedJourney(store, file)
    const q = await first.sender.quote(TO, "9.23") // the answer is lost
    expect((await first.sender.approve(q)).kind).toBe("checking")
    const reopened = simulatedJourney(store, file)
    const spy = jest.spyOn(reopened.sim, "submit")
    const listed = await reopened.sender.list()
    expect(listed.map(statusOf)).toEqual(["PENDING"])
    expect(statusOf(await reopened.sender.resume(q.id))).toBe("PENDING")
    expect(spy).not.toHaveBeenCalled()
    expect(await reopened.sim.submissions()).toBe(1)
  })

  test("killed after the key was stored with an expired quote: reopen says not sent", async () => {
    const store = memoryStore()
    const file = memoryFile()
    const first = simulatedJourney(store, file)
    const q = await first.sender.quote(TO, "13.00")
    first.sim.submit = async () => {
      throw new Error("process died")
    }
    await first.sender.approve(q)
    const reopened = simulatedJourney(store, file)
    reopened.clock.t = T0 + 121_000
    expect(await reopened.sender.resume(q.id)).toMatchObject({
      kind: "refused",
      code: "QUOTE_EXPIRED",
    })
    expect(await reopened.sim.submissions()).toBe(0)
  })

  test("a second approval of the same amount to the same address waits for the first to settle", async () => {
    const { sender, sim, clock } = simulatedJourney()
    const first = await sender.quote(TO, "14.99") // UNCERTAIN for good
    await sender.approve(first)
    const second = await sender.quote(TO.toLowerCase(), "14.99")
    await expect(sender.approve(second)).rejects.toEqual(
      new SendRefused("UNRESOLVED_SEND"),
    )
    expect(await sim.submissions()).toBe(1)
    // A different amount is a different payment.
    expect((await sender.approve(await sender.quote(TO, "15.00"))).kind).toBe("send")
    // Once the earlier one has completed, the same payment can be made again.
    const done = await sender.quote(TO, "16.00")
    await sender.approve(done)
    clock.t += 15_000
    expect((await sender.approve(await sender.quote(TO, "16.00"))).kind).toBe("send")
    expect(await sim.submissions()).toBe(4)
  })

  test("a lost-answer approval also blocks a repeat until it is found", async () => {
    const { sender, sim } = simulatedJourney()
    await sender.approve(await sender.quote(TO, "17.23"))
    // The lost answer is found by the read, PENDING: still unresolved.
    await expect(sender.approve(await sender.quote(TO, "17.23"))).rejects.toEqual(
      new SendRefused("UNRESOLVED_SEND"),
    )
    expect(await sim.submissions()).toBe(1)
  })
})

describe("simulated and real approvals never mix", () => {
  test("a simulated quote is refused by a real sender; a real approval is invisible to a simulated one", async () => {
    const store = memoryStore()
    const sim = simulatedJourney(store)
    const q = await sim.sender.quote(TO, "18.00")
    const live: SendTransport = {
      capability: async () => ({ ...sim.capability, mode: "LIVE", simulated: false }),
      quote: jest.fn(),
      submit: jest.fn(),
      send: jest.fn(),
      sends: jest.fn(async () => []),
    }
    const real = makeSender({
      scope: "a",
      capability: {
        ...sim.capability,
        mode: "LIVE",
        simulated: false,
        simulatedBalance: null,
      },
      store,
      transport: live,
      newKey,
    })
    await expect(real.approve(q)).rejects.toEqual(new SendInvalid("QUOTE"))
    await sim.sender.approve(q)
    // Even sharing one store, the real sender never resumes the simulated approval.
    await expect(real.resume(q.id)).rejects.toEqual(new SendInvalid("NOT_FOUND"))
    expect(await real.list()).toEqual([])
    expect(live.submit).not.toHaveBeenCalled()
  })
})

describe("server outcomes the simulator does not cover", () => {
  const capability: Capability = {
    mode: "LIVE",
    simulated: false,
    walletId: WALLET,
    minAmount: null,
    maxAmount: null,
    simulatedBalance: null,
    unavailableReason: null,
  }
  const quote: Quote = {
    id: "q1",
    simulated: false,
    network: "ethereum",
    asset: "USDT",
    address: TO,
    amount: "5.00",
    fee: "0.75",
    total: "5.75",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
  const sent: Send = {
    ...quote,
    id: "s1",
    quoteId: "q1",
    status: "PENDING",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    txHash: null,
    failureReason: null,
  }
  function fake(): SendTransport & { keys: string[] } {
    const keys: string[] = []
    return {
      keys,
      capability: async () => capability,
      quote: async () => quote,
      submit: jest.fn(async (_q: string, key: string) => {
        keys.push(key)
        throw new Error("timeout")
      }),
      send: async () => null,
      sends: async () => [],
    }
  }

  test("a timeout is retried only with the stored key", async () => {
    const t = fake()
    const sender = makeSender({
      scope: "s",
      capability,
      store: memoryStore(),
      transport: t,
      newKey,
    })
    expect((await sender.approve(quote)).kind).toBe("checking")
    expect((await sender.resume("q1")).kind).toBe("checking")
    // eslint-disable-next-line require-atomic-updates -- t is a test-local fake no other code touches during the awaits
    t.submit = jest.fn(async (_q: string, key: string) => {
      t.keys.push(key)
      return sent
    })
    expect((await sender.resume("q1")).kind).toBe("send")
    expect(new Set(t.keys).size).toBe(1)
    expect(t.keys).toHaveLength(3)
  })

  for (const code of [
    "TEMPORARILY_UNAVAILABLE",
    "NOT_FOUND",
    "UNAVAILABLE",
    "NEW_CODE",
  ]) {
    test(`a submit returning ${code} and a missing row keeps the original approval`, async () => {
      const t = fake()
      const store = memoryStore()
      const deps = { scope: code, capability, store, transport: t, newKey }
      const first = makeSender(deps)
      const submit = jest.fn(async (_id: string, _key: string): Promise<Send> => {
        throw new SendRefused(code)
      })
      t.submit = submit
      const tracked = await first.approve(quote)
      expect(tracked.kind).toBe("checking")
      const [saved] = await store.list()
      expect(saved.refused).toBeUndefined()

      const reopened = makeSender(deps)
      expect((await reopened.list())[0].kind).toBe("checking")
      expect((await reopened.resume(quote.id)).kind).toBe("checking")
      await expect(reopened.approve({ ...quote, id: "new" })).rejects.toEqual(
        new SendRefused("UNRESOLVED_SEND"),
      )
      expect(submit.mock.calls).toEqual([
        [quote.id, saved.idempotencyKey],
        [quote.id, saved.idempotencyKey],
      ])
      // A later authoritative row resolves the original quote without another submit.
      t.sends = async () => [{ ...sent, status: "COMPLETED" }]
      expect(statusOf(await reopened.resume(quote.id))).toBe("COMPLETED")
      expect(await store.list()).toEqual([
        expect.objectContaining({ idempotencyKey: saved.idempotencyKey, settled: true }),
      ])
      expect(submit).toHaveBeenCalledTimes(2)
    })
  }

  test("a previously saved transient refusal can recover and blocks a fresh approval", async () => {
    const t = fake()
    const store = memoryStore()
    const key = await newKey()
    await store.put({
      quoteId: quote.id,
      quote,
      approvedAt: sent.createdAt,
      idempotencyKey: key,
      refused: "TEMPORARILY_UNAVAILABLE",
    })
    const sender = makeSender({
      scope: "legacy",
      capability,
      store,
      transport: t,
      newKey,
    })
    expect((await sender.list())[0].kind).toBe("checking")
    await expect(sender.approve({ ...quote, id: "new" })).rejects.toEqual(
      new SendRefused("UNRESOLVED_SEND"),
    )
    t.sends = async () => [sent]
    expect((await sender.resume(quote.id)).kind).toBe("send")
    expect(t.submit).not.toHaveBeenCalled()
    expect(await store.list()).toEqual([
      expect.objectContaining({
        sendId: sent.id,
        idempotencyKey: key,
        refused: undefined,
      }),
    ])
    // Even after its ID is known, a missing or temporarily unreadable record is not a refusal.
    expect((await sender.resume(quote.id)).kind).toBe("checking")
    t.send = async () => {
      throw new Error("offline")
    }
    expect((await sender.resume(quote.id)).kind).toBe("checking")
    expect(t.submit).not.toHaveBeenCalled()
  })

  test("a failed local write after acceptance can recover from the original approval", async () => {
    const t = fake()
    const store = memoryStore()
    const persist = store.put
    store.put = async (a) => {
      if (a.sendId) throw new Error("unavailable")
      await persist(a)
    }
    t.submit = jest.fn(async () => sent)
    const sender = makeSender({ scope: "ack", capability, store, transport: t, newKey })
    expect((await sender.approve(quote)).kind).toBe("checking")
    const [saved] = await store.list()
    expect(saved.sendId).toBeUndefined()
    store.put = persist
    t.sends = async () => [sent]
    expect((await sender.resume(quote.id)).kind).toBe("send")
    expect((await store.list())[0].idempotencyKey).toBe(saved.idempotencyKey)
    expect(t.submit).toHaveBeenCalledTimes(1)
  })

  test("QUOTE_EXPIRED after a timeout becomes 'not sent' only when no send exists", async () => {
    const t = fake()
    const sender = makeSender({
      scope: "s2",
      capability,
      store: memoryStore(),
      transport: t,
      newKey,
    })
    await sender.approve(quote)
    t.submit = jest.fn(async () => {
      throw new SendRefused("QUOTE_EXPIRED")
    })
    t.sends = async () => [sent]
    expect((await sender.resume("q1")).kind).toBe("send")

    const t2 = fake()
    const s2 = makeSender({
      scope: "s3",
      capability,
      store: memoryStore(),
      transport: t2,
      newKey,
    })
    await s2.approve(quote)
    t2.submit = jest.fn(async () => {
      throw new SendRefused("QUOTE_EXPIRED")
    })
    const refused = await s2.resume("q1")
    expect(refused).toMatchObject({ kind: "refused", code: "QUOTE_EXPIRED" })
    expect((await s2.resume("q1")).kind).toBe("refused")
    expect(t2.submit).toHaveBeenCalledTimes(1)
  })

  test("a reply whose amounts differ from the approved quote keeps the approval checking", async () => {
    const t = fake()
    t.submit = jest.fn(async () => ({ ...sent, total: "6.75", fee: "1.75" }))
    const sender = makeSender({
      scope: "s4",
      capability,
      store: memoryStore(),
      transport: t,
      newKey,
    })
    expect(await sender.approve(quote)).toMatchObject({
      kind: "checking",
      approval: { quote },
    })
  })

  test("UNAVAILABLE never builds a sender", () => {
    expect(() =>
      makeSender({
        scope: "u",
        capability: { ...capability, mode: "UNAVAILABLE" },
        store: memoryStore(),
        transport: fake(),
        newKey,
      }),
    ).toThrow(SendRefused)
  })
})

describe("account scope, sign-out and logs", () => {
  test("approvals and the simulation switch belong to one account", async () => {
    const a = sendScope("https://api.test.flashapp.me/graphql", "acct-a", WALLET)
    const b = sendScope("https://api.test.flashapp.me/graphql", "acct-b", WALLET)
    expect(a).not.toBe(b)
    await approvalStore(a).put({
      quoteId: "q",
      idempotencyKey: await newKey(),
      approvedAt: new Date().toISOString(),
      quote: {} as Quote,
    })
    expect(await approvalStore(a).list()).toHaveLength(1)
    expect(await approvalStore(b).list()).toHaveLength(0)
    await setSimulationOptIn(a, true)
    expect(await simulationOptedIn(a)).toBe(true)
    expect(await simulationOptedIn(b)).toBe(false)
  })

  test("sign-out forgets approvals, simulator state and the opt-in", async () => {
    const scope = sendScope("e", "acct", WALLET)
    await approvalStore(scope).put({
      quoteId: "q",
      idempotencyKey: await newKey(),
      approvedAt: new Date().toISOString(),
      quote: {} as Quote,
    })
    await secureJson<SimState>("simulator." + scope).write({ quotes: [], sends: [] })
    await setSimulationOptIn(scope, true)
    await clearUsdtSendsOnLogout()
    expect(await approvalStore(scope).list()).toHaveLength(0)
    expect(await secureJson<SimState>("simulator." + scope).read()).toBeNull()
    expect(await simulationOptedIn(scope)).toBe(false)
    expect(
      (await AsyncStorage.getAllKeys()).filter((k) =>
        k.startsWith("flash.mobile.usdt.send."),
      ),
    ).toEqual([])
    expect(Keychain.resetInternetCredentials).toHaveBeenCalled()
  })

  test("history pruning preserves pending IDs and ambiguous refusals from older versions", async () => {
    const scope = "pruning"
    const store = approvalStore(scope)
    const record = {
      quote: {} as Quote,
      approvedAt: new Date().toISOString(),
      idempotencyKey: await newKey(),
    }
    await store.put({ ...record, quoteId: "pending", sendId: "pending-id" })
    await store.put({
      ...record,
      quoteId: "uncertain",
      refused: "TEMPORARILY_UNAVAILABLE",
    })
    for (let i = 0; i < 100; i += 1)
      await store.put({
        ...record,
        quoteId: "settled-" + i,
        sendId: "s" + i,
        settled: true,
      })
    const all = await store.list()
    expect(all).toHaveLength(100)
    expect(all.map((a) => a.quoteId)).toEqual(
      expect.arrayContaining(["pending", "uncertain"]),
    )
    expect(all.some((a) => a.quoteId === "settled-0")).toBe(false)
  })

  test("the journey writes nothing to the console and errors carry codes, not addresses", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined),
    )
    const { sender } = simulatedJourney()
    for (const amount of ["10.00", "2.13", "2.23", "2.42", "2.99"])
      await sender.approve(await sender.quote(TO, amount))
    const errors = await Promise.all(
      ["0.10", "1.12", "499.00"].map((amount) =>
        sender.quote(TO, amount).catch((e: Error) => e),
      ),
    )
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    for (const e of errors) {
      expect(String((e as Error).message)).not.toContain(TO.slice(2, 10))
      expect(String((e as Error).message)).not.toContain(TO.toLowerCase().slice(2, 10))
    }
    spies.forEach((s) => s.mockRestore())
  })
})
