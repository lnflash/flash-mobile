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
const newKey = async () =>
  uuidV4(Array.from({ length: 16 }, (_, i) => (i * 7 + ++keyCount) & 0xff))

function simulatedJourney(store = memoryStore(), file = memoryFile()) {
  const clock = { t: T0 }
  const now = () => clock.t
  let ids = 0
  const sim = localSimulation(WALLET, file, now, () => String(++ids))
  const capability: Capability = {
    mode: "SIMULATED",
    simulated: true,
    walletId: WALLET,
    minAmount: "1.00",
    maxAmount: "1000.00",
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

describe("simulated journey (contract draft v1)", () => {
  test("the quote is the exact address, network, amount, fee and total", async () => {
    const { sender } = simulatedJourney()
    const q = await sender.quote(TO, "25.00")
    expect(q).toMatchObject({
      simulated: true,
      network: "ethereum",
      asset: "USDT",
      address: TO,
      amount: "25.00",
      fee: "1.50",
      total: "26.50",
    })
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
      { total: "26.49" },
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

  test("success: the key is stored before submit, repeats make no second transfer, completes", async () => {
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

    clock.t += 20_000
    const reopened = await sender.resume(q.id)
    expect(reopened.kind === "send" && reopened.send.status).toBe("COMPLETED")
    expect(reopened.kind === "send" && reopened.send.txHash).toBeNull()
    expect(await sim.submissions()).toBe(1)
  })

  test("lost answer (x.23): checking, then retry finds the same send without a second transfer", async () => {
    const { sender, sim } = simulatedJourney()
    const q = await sender.quote(TO, "7.23")
    const first = await sender.approve(q)
    expect(first.kind).toBe("checking")
    expect(await sim.submissions()).toBe(1)
    const again = await sender.approve(q) // repeat tap after the timeout
    const retried = await sender.resume(q.id) // "Check again" / reopen
    expect(again.kind).toBe("send")
    expect(retried.kind === "send" && retried.send.status).toBe("PENDING")
    expect(await sim.submissions()).toBe(1)
  })

  test("uncertain (x.33) stays uncertain and is never re-submitted", async () => {
    const { sender, sim, clock } = simulatedJourney()
    const q = await sender.quote(TO, "3.33")
    const t = await sender.approve(q)
    expect(t.kind === "send" && t.send.status).toBe("UNCERTAIN")
    clock.t += 600_000
    for (let i = 0; i < 3; i += 1) {
      const r = await sender.resume(q.id)
      expect(r.kind === "send" && r.send.status).toBe("UNCERTAIN")
    }
    expect(await sim.submissions()).toBe(1)
  })

  test("failed (x.13) is terminal with a user-safe reason", async () => {
    const { sender } = simulatedJourney()
    const q = await sender.quote(TO, "5.13")
    const t = await sender.approve(q)
    expect(t.kind === "send" && t.send.status).toBe("FAILED")
    expect(t.kind === "send" && t.send.failureReason).toBe("SIMULATED_PROVIDER_REFUSAL")
  })

  test("an expired quote is never submitted; a fresh quote needs a fresh approval", async () => {
    const { sender, sim, clock } = simulatedJourney()
    const q = await sender.quote(TO, "4.43")
    clock.t += 15_000
    await expect(sender.approve(q)).rejects.toEqual(new SendRefused("QUOTE_EXPIRED"))
    expect(await sim.submissions()).toBe(0)
    const fresh = await sender.quote(TO, "4.43")
    const t = await sender.approve(fresh)
    expect(t.kind).toBe("send")
    expect(await sim.submissions()).toBe(1)
  })

  test("insufficient balance (x.53) is refused at the quote", async () => {
    const { sender } = simulatedJourney()
    await expect(sender.quote(TO, "9.53")).rejects.toEqual(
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
    expect(list.map((t) => (t.kind === "send" ? t.send.status : t.kind)).sort()).toEqual([
      "COMPLETED",
      "COMPLETED",
    ])
    expect(await later.sim.submissions()).toBe(2)
  })
})

describe("server outcomes the simulator does not cover", () => {
  const capability: Capability = {
    mode: "LIVE",
    simulated: false,
    walletId: WALLET,
    minAmount: null,
    maxAmount: null,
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

  test("a timeout is re-sent only with the stored key, and a refusal after it is final", async () => {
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
    t.submit = jest.fn(async (_q: string, key: string) => {
      t.keys.push(key)
      return sent
    })
    expect((await sender.resume("q1")).kind).toBe("send")
    expect(new Set(t.keys).size).toBe(1)
    expect(t.keys).toHaveLength(3)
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

  test("a send whose amounts differ from the approved quote is rejected", async () => {
    const t = fake()
    t.submit = jest.fn(async () => ({ ...sent, total: "6.75", fee: "1.75" }))
    const sender = makeSender({
      scope: "s4",
      capability,
      store: memoryStore(),
      transport: t,
      newKey,
    })
    await expect(sender.approve(quote)).rejects.toEqual(new SendInvalid("SEND"))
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

  test("the journey writes nothing to the console and errors carry codes, not addresses", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined),
    )
    const { sender } = simulatedJourney()
    for (const amount of ["10.00", "2.13", "2.23", "2.33"])
      await sender.approve(await sender.quote(TO, amount))
    const errors = await Promise.all(
      ["0.10", "9.53"].map((amount) => sender.quote(TO, amount).catch((e: Error) => e)),
    )
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    for (const e of errors) {
      expect(String((e as Error).message)).not.toContain(TO.slice(2, 10))
      expect(String((e as Error).message)).not.toContain(TO.toLowerCase().slice(2, 10))
    }
    spies.forEach((s) => s.mockRestore())
  })
})
