import AsyncStorage from "@react-native-async-storage/async-storage"
import { NativeModules, Platform } from "react-native"

import type { TranslationFunctions } from "@app/i18n/i18n-types"
import { followOnChainReceive, followOnChainSend } from "@app/live-status/flight-labels"
import { readFlights, type FollowResult } from "@app/live-status/payment-flight"

const track = jest.fn(() => Promise.resolve(""))
const isEnabled = jest.fn(() => Promise.resolve(true))
const original = NativeModules.PaymentFlight

// Every string is its own name, so a test can see which line went where.
const strings = new Proxy({}, { get: (_target, name) => () => String(name) })
const LL = { LiveStatus: strings } as unknown as TranslationFunctions
const broken = {
  get LiveStatus(): never {
    throw new Error("no strings")
  },
} as unknown as TranslationFunctions

beforeEach(async () => {
  await AsyncStorage.clear()
  track.mockClear()
  NativeModules.PaymentFlight = { track, isEnabled }
  Platform.OS = "ios"
})

afterAll(() => {
  NativeModules.PaymentFlight = original
})

const send = (labels: TranslationFunctions) =>
  followOnChainSend({
    LL: labels,
    currency: "USD",
    address: "bc1qdest",
    settlementAmount: 1000,
    amountText: "$10.00",
  })

describe("followOnChainSend", () => {
  it("follows a Cash Account send with the send lines", async () => {
    expect(await send(LL)).toBe("following")
    expect(track).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ direction: 0, caption: "captionCash" }),
      0,
      0,
      "",
      false,
    )
  })

  it("never throws, even when its strings cannot be read", async () => {
    let result: Promise<FollowResult> | undefined
    expect(() => {
      result = send(broken)
    }).not.toThrow()
    expect(await result).toBe("unavailable")
    expect(track).not.toHaveBeenCalled()
    expect(await readFlights()).toEqual([])
  })
})

describe("followOnChainReceive", () => {
  const follow = (address: string) =>
    followOnChainReceive({ LL, currency: "USD", address, amountText: "" })

  it("follows one receive address once, however often it is tapped", async () => {
    expect(await follow("bc1qmine")).toBe("following")
    expect(await follow("bc1qmine")).toBe("following")
    expect(await readFlights()).toHaveLength(1)
    expect(track).toHaveBeenCalledTimes(1)
  })

  it("still follows a different address", async () => {
    await follow("bc1qmine")
    await follow("bc1qother")
    expect((await readFlights()).map((f) => f.address)).toEqual(["bc1qmine", "bc1qother"])
  })

  it("never throws, even when its strings cannot be read", async () => {
    const result = followOnChainReceive({
      LL: broken,
      currency: "BTC",
      address: "bc1qmine",
      amountText: "",
    })
    expect(await result).toBe("unavailable")
    expect(await readFlights()).toEqual([])
  })
})
