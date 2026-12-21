import AsyncStorage from "@react-native-async-storage/async-storage"
import { NativeModules, Platform } from "react-native"

import type { TranslationFunctions } from "@app/i18n/i18n-types"
import {
  applyServerStatus,
  parseServerStatus,
  serverAmountText,
} from "@app/live-status/server-flights"
import { readFlights, startFlight } from "@app/live-status/payment-flight"

const strings = new Proxy({}, { get: (_target, name) => () => String(name) })
const LL = { LiveStatus: strings } as unknown as TranslationFunctions

const track = jest.fn(() => Promise.resolve(""))
const original = NativeModules.PaymentFlight
const KEY = "a".repeat(64)

const push = (over: Record<string, string> = {}) => ({
  type: "onchain_receive_status",
  key: KEY,
  status: "MEMPOOL",
  stage: "1",
  outcome: "0",
  walletId: "w",
  currency: "USD",
  amount: "12.5",
  address: "bc1qmine",
  ...over,
})

beforeEach(async () => {
  await AsyncStorage.clear()
  track.mockClear()
  NativeModules.PaymentFlight = { track, isEnabled: () => Promise.resolve(true) }
  Platform.OS = "android"
})

afterAll(() => {
  NativeModules.PaymentFlight = original
})

describe("parseServerStatus", () => {
  it("reads a well-formed push", () => {
    expect(parseServerStatus(push())).toEqual({
      key: KEY,
      stage: 1,
      outcome: 0,
      currency: "USD",
      amount: 12.5,
      address: "bc1qmine",
    })
  })

  it("refuses other pushes and bad values", () => {
    expect(parseServerStatus({ ...push(), type: "lightning_receipt" })).toBeUndefined()
    expect(parseServerStatus(push({ key: "xyz" }))).toBeUndefined()
    expect(parseServerStatus(push({ stage: "7" }))).toBeUndefined()
    expect(parseServerStatus(push({ outcome: "3" }))).toBeUndefined()
    expect(parseServerStatus(null)).toBeUndefined()
  })
})

describe("serverAmountText", () => {
  it("formats dollars, and names other currencies", () => {
    expect(serverAmountText(parseServerStatus(push())!)).toBe("$12.50")
    expect(serverAmountText(parseServerStatus(push({ currency: "USDT" }))!)).toBe(
      "12.5 USDT",
    )
    expect(serverAmountText(parseServerStatus(push({ amount: "" }))!)).toBe("")
  })
})

describe("applyServerStatus", () => {
  it("starts a status on the first push and walks it to received", async () => {
    expect(await applyServerStatus(push(), LL, 1_000)).toBe(true)
    const [flight] = await readFlights()
    expect(flight).toMatchObject({ key: KEY, kind: "cash-deposit", stage: 1, outcome: 0 })
    expect(track).toHaveBeenLastCalledWith(
      KEY,
      expect.objectContaining({ direction: 1, amountText: "$12.50" }),
      1,
      0,
      "",
      false,
    )
    await applyServerStatus(push({ status: "BLOCKCHAIN", stage: "2" }), LL, 2_000)
    expect((await readFlights())[0].stage).toBe(2)
    await applyServerStatus(
      push({ status: "CONFIRMED", stage: "3", outcome: "1" }),
      LL,
      3_000,
    )
    expect(track).toHaveBeenLastCalledWith(KEY, expect.anything(), 3, 1, "", false)
    expect(await readFlights()).toEqual([])
  })

  it("ignores repeats and a late earlier status", async () => {
    await applyServerStatus(push({ stage: "2" }), LL, 1)
    track.mockClear()
    await applyServerStatus(push({ stage: "2" }), LL, 2)
    await applyServerStatus(push({ stage: "1" }), LL, 3)
    expect(track).not.toHaveBeenCalled()
  })

  it("never starts a status that has already ended", async () => {
    await applyServerStatus(push({ stage: "3", outcome: "1" }), LL, 1)
    await applyServerStatus(push({ stage: "1", outcome: "2" }), LL, 2)
    expect(track).not.toHaveBeenCalled()
    expect(await readFlights()).toEqual([])
  })

  it("never restarts a status after a late, out-of-order push", async () => {
    await applyServerStatus(push(), LL, 1)
    await applyServerStatus(
      push({ status: "CONFIRMED", stage: "3", outcome: "1" }),
      LL,
      2,
    )
    track.mockClear()
    await applyServerStatus(push({ status: "BLOCKCHAIN", stage: "2" }), LL, 3)
    await applyServerStatus(push(), LL, 4)
    expect(track).not.toHaveBeenCalled()
    expect(await readFlights()).toEqual([])
  })

  it("keeps a status iOS could not start in the background, and starts it on the next look", async () => {
    track.mockImplementationOnce(() => Promise.reject(new Error("not foreground")))
    await applyServerStatus(push(), LL, 1)
    expect(await readFlights()).toEqual([
      expect.objectContaining({ key: KEY, stage: 1, pushedAt: 0 }),
    ])
    track.mockClear()
    await applyServerStatus(push({ status: "BLOCKCHAIN", stage: "2" }), LL, 5)
    expect(track).toHaveBeenLastCalledWith(KEY, expect.anything(), 2, 0, "", false)
    expect((await readFlights())[0].pushedAt).toBe(5)
  })

  it("moves a status the person already follows for that address", async () => {
    await startFlight({
      kind: "cash-receive",
      address: "BC1QMINE",
      attributes: {
        direction: 1,
        amountText: "",
        caption: "c",
        lines: ["w", "0", "1", "2", "3", "ok", "failed", "late", "stale"],
        colors: ["#007856", "#DC2626", "#F59E0B"],
      },
      ask: false,
      now: 0,
    })
    await applyServerStatus(push(), LL, 1)
    const flights = await readFlights()
    expect(flights).toHaveLength(1)
    expect(flights[0]).toMatchObject({ kind: "cash-receive", stage: 1 })
  })

  it("does nothing for other pushes and never throws", async () => {
    expect(await applyServerStatus({ type: "lightning_receipt" }, LL)).toBe(false)
    NativeModules.PaymentFlight = undefined
    expect(await applyServerStatus(push(), LL)).toBe(true)
    expect(await readFlights()).toEqual([])
  })
})
