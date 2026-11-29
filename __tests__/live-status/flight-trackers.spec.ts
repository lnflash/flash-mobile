import AsyncStorage from "@react-native-async-storage/async-storage"
import { NativeModules } from "react-native"

import {
  checkFlights,
  observeCash,
  observeSparkReceive,
  observeSparkSend,
  sameAddress,
  type CashLookups,
  type FlightLookups,
  type SparkLookups,
  type SparkPaymentView,
} from "@app/live-status/flight-trackers"
import {
  readFlights,
  startFlight,
  type Flight,
  type FlightAttributes,
} from "@app/live-status/payment-flight"

const attributes: FlightAttributes = {
  direction: 0,
  amountText: "",
  caption: "",
  lines: ["w", "0", "1", "2", "3", "ok", "failed", "late", "stale"],
  colors: ["#007856", "#DC2626", "#F59E0B"],
}

const flight = (over: Partial<Flight>): Flight => ({
  key: "k",
  kind: "cash-send",
  address: "bc1qdest",
  startedAt: 1_000_000,
  pushedAt: 1_000_000,
  stage: 0,
  outcome: 0,
  attributes,
  ...over,
})

const cash = (
  txs: { id: string; createdAt: number }[],
  details: Record<string, { address?: string; status?: string; confirmations?: number }>,
): CashLookups => ({
  recentOnChain: jest.fn(() => Promise.resolve(txs)),
  details: jest.fn((id: string) => Promise.resolve(details[id] ?? null)),
})

const payment = (over: Partial<SparkPaymentView>): SparkPaymentView => ({
  id: "p",
  send: true,
  status: 1,
  sats: 50_000,
  timestampMs: 1_000_000,
  onchain: true,
  ...over,
})

const spark = (
  payments: SparkPaymentView[],
  unclaimed: Awaited<ReturnType<SparkLookups["unclaimed"]>> = [],
): SparkLookups => ({
  payments: jest.fn(() => Promise.resolve(payments)),
  unclaimed: jest.fn(() => Promise.resolve(unclaimed)),
})

describe("sameAddress", () => {
  it("ignores case and spaces, never matches an empty address", () => {
    expect(sameAddress("BC1QDEST ", "bc1qdest")).toBe(true)
    expect(sameAddress("", "")).toBe(false)
    expect(sameAddress(null, "bc1qdest")).toBe(false)
  })
})

describe("observeCash", () => {
  it("finds a send by the address in its details, inside the time window", async () => {
    const lookups = cash(
      [
        { id: "old", createdAt: 1_000_000 - 3 * 60 * 1000 },
        { id: "other", createdAt: 1_000_500 },
        { id: "mine", createdAt: 1_000_900 },
      ],
      {
        old: { address: "bc1qdest", status: "CONFIRMED" },
        other: { address: "bc1qsomeoneelse", status: "MEMPOOL" },
        mine: { address: "bc1qdest", status: "MEMPOOL" },
      },
    )
    expect(await observeCash(flight({}), lookups, [])).toEqual({
      observation: { kind: "stage", stage: 1 },
      patch: { paymentId: "mine" },
    })
    expect(lookups.details).not.toHaveBeenCalledWith("old")
  })

  it("skips a transaction another flight holds", async () => {
    const lookups = cash([{ id: "mine", createdAt: 1_000_900 }], {
      mine: { address: "bc1qdest", status: "MEMPOOL" },
    })
    expect(await observeCash(flight({}), lookups, ["mine"])).toEqual({
      observation: { kind: "none" },
    })
  })

  it("follows a known transaction by its id", async () => {
    const lookups = cash([], { tx1: { status: "CONFIRMED" } })
    expect(await observeCash(flight({ paymentId: "tx1" }), lookups, [])).toEqual({
      observation: { kind: "success" },
      patch: { paymentId: "tx1" },
    })
    expect(lookups.recentOnChain).not.toHaveBeenCalled()
  })

  it("counts a matched receive as received", async () => {
    const lookups = cash([{ id: "in", createdAt: 1_000_100 }], {
      in: { address: "bc1qmine" },
    })
    const receive = flight({ kind: "cash-receive", address: "bc1qmine", stage: -1 })
    expect(await observeCash(receive, lookups, [])).toEqual({
      observation: { kind: "success" },
      patch: { paymentId: "in" },
    })
    expect(lookups.recentOnChain).toHaveBeenCalledWith("RECEIVE")
  })
})

describe("observeSparkSend", () => {
  it("takes the newest on-chain send since the start, preferring the same amount", async () => {
    const lookups = spark([
      payment({ id: "ln", onchain: false, timestampMs: 1_000_500 }),
      payment({ id: "before", timestampMs: 1_000_000 - 3 * 60 * 1000 }),
      payment({ id: "other-amount", sats: 1, timestampMs: 1_000_800 }),
      payment({ id: "mine", timestampMs: 1_000_400 }),
    ])
    expect(
      await observeSparkSend(flight({ kind: "btc-send", sats: 50_000 }), lookups, []),
    ).toEqual({ observation: { kind: "stage", stage: 0 }, patch: { paymentId: "mine" } })
  })

  it("follows a known payment to success or failure", async () => {
    const done = spark([payment({ id: "mine", status: 0 })])
    expect(
      await observeSparkSend(flight({ kind: "btc-send", paymentId: "mine" }), done, []),
    ).toEqual({ observation: { kind: "success" }, patch: { paymentId: "mine" } })
    const failed = spark([payment({ id: "mine", status: 2 })])
    expect(
      (
        await observeSparkSend(
          flight({ kind: "btc-send", paymentId: "mine" }),
          failed,
          [],
        )
      ).observation,
    ).toEqual({ kind: "failure" })
  })
})

describe("observeSparkReceive", () => {
  const receive = (over: Partial<Flight> = {}) =>
    flight({ kind: "btc-receive", stage: -1, baseline: ["old:0"], ...over })
  const deposit = (id: string, isMature: boolean, claimFailed = false) => ({
    id,
    txid: id.split(":")[0],
    sats: 20_000,
    isMature,
    claimFailed,
  })

  it("ignores deposits that were waiting before it started", async () => {
    const lookups = spark([], [deposit("old:0", true)])
    expect(await observeSparkReceive(receive(), lookups, [])).toEqual({
      observation: { kind: "none" },
    })
  })

  it("picks up a new deposit, then follows it to its claim", async () => {
    const seen = spark([], [deposit("old:0", true), deposit("new:1", false)])
    expect(await observeSparkReceive(receive(), seen, [])).toEqual({
      observation: { kind: "stage", stage: 1 },
      patch: { depositId: "new:1" },
    })
    const claimed = spark([payment({ id: "pay", send: false, status: 0, txId: "new" })])
    expect(
      await observeSparkReceive(receive({ depositId: "new:1" }), claimed, []),
    ).toEqual({
      observation: { kind: "success" },
      patch: { paymentId: "pay" },
    })
  })

  it("ends as needing a claim when the claim failed", async () => {
    const lookups = spark([], [deposit("new:1", true, true)])
    expect(
      (await observeSparkReceive(receive({ depositId: "new:1" }), lookups, []))
        .observation,
    ).toEqual({ kind: "failure" })
  })
})

describe("checkFlights", () => {
  const track = jest.fn(() => Promise.resolve(""))
  beforeEach(async () => {
    await AsyncStorage.clear()
    track.mockClear()
    NativeModules.PaymentFlight = { track, isEnabled: () => Promise.resolve(true) }
  })

  it("moves each flight on, and a failed look still lets it time out", async () => {
    await startFlight({
      kind: "cash-send",
      address: "bc1qdest",
      attributes,
      ask: false,
      now: 0,
    })
    await startFlight({
      kind: "btc-receive",
      address: "bc1qmine",
      baseline: [],
      attributes,
      ask: false,
      now: 0,
    })
    const lookups: FlightLookups = {
      cash: cash([{ id: "mine", createdAt: 10 }], {
        mine: { address: "bc1qdest", status: "BLOCKCHAIN" },
      }),
      spark: {
        payments: () => Promise.reject(new Error("wallet off")),
        unclaimed: () => Promise.reject(new Error("wallet off")),
      },
    }
    const first = await checkFlights(lookups, 1_000)
    expect(first.map((f) => [f.kind, f.stage, f.outcome])).toEqual([
      ["cash-send", 2, 0],
      ["btc-receive", -1, 0],
    ])
    const later = await checkFlights(lookups, 60 * 60 * 1000)
    expect(later.map((f) => [f.kind, f.outcome])).toEqual([
      ["cash-send", 0],
      ["btc-receive", 3],
    ])
    expect((await readFlights()).map((f) => f.kind)).toEqual(["cash-send"])
  })
})
