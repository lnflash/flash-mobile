import AsyncStorage from "@react-native-async-storage/async-storage"
import { NativeModules, Platform } from "react-native"

import { FlightOutcomes, STALE_AFTER_MS } from "@app/live-status/flight-state"
import {
  applyObservation,
  FLIGHT_STORE_KEY,
  flightKey,
  MAX_FLIGHTS,
  readFlights,
  setFlightNote,
  startFlight,
  type FlightAttributes,
} from "@app/live-status/payment-flight"

const attributes: FlightAttributes = {
  direction: 0,
  amountText: "$10.00",
  caption: "Bitcoin on-chain · Cash Account",
  lines: ["w", "0", "1", "2", "3", "ok", "failed", "late", "stale"],
  colors: ["#007856", "#DC2626", "#F59E0B"],
}

const track = jest.fn(() => Promise.resolve(""))
const isEnabled = jest.fn(() => Promise.resolve(true))
const original = NativeModules.PaymentFlight

beforeEach(async () => {
  await AsyncStorage.clear()
  track.mockClear()
  isEnabled.mockClear()
  isEnabled.mockImplementation(() => Promise.resolve(true))
  NativeModules.PaymentFlight = { track, isEnabled }
  Platform.OS = "ios"
})

afterAll(() => {
  NativeModules.PaymentFlight = original
})

const start = (now = 1_000) =>
  startFlight({ kind: "cash-send", address: "bc1qdest", attributes, ask: false, now })

describe("startFlight", () => {
  it("starts a send at stage 0 and stores it", async () => {
    expect(await start()).toBe("following")
    const key = flightKey("cash-send", "bc1qdest", 1_000)
    expect(track).toHaveBeenCalledWith(key, attributes, 0, FlightOutcomes.Live, "", false)
    const [flight] = await readFlights()
    expect(flight).toMatchObject({ key, stage: 0, outcome: 0, startedAt: 1_000 })
  })

  it("starts a receive waiting, at stage -1", async () => {
    await startFlight({
      kind: "btc-receive",
      address: "bc1qmine",
      baseline: ["a:0"],
      attributes,
      ask: false,
      now: 5,
    })
    expect(track).toHaveBeenCalledWith(expect.any(String), attributes, -1, 0, "", false)
    expect((await readFlights())[0].baseline).toEqual(["a:0"])
  })

  it("says off when the phone has live status switched off, and stores nothing", async () => {
    isEnabled.mockImplementation(() => Promise.resolve(false))
    expect(await start()).toBe("off")
    expect(track).not.toHaveBeenCalled()
    expect(await readFlights()).toEqual([])
  })

  it("says unavailable without the native module, or with the wrong lines", async () => {
    NativeModules.PaymentFlight = undefined
    expect(await start()).toBe("unavailable")
    NativeModules.PaymentFlight = { track, isEnabled }
    expect(
      await startFlight({
        kind: "cash-send",
        address: "bc1qdest",
        attributes: { ...attributes, lines: ["one"] },
        ask: false,
      }),
    ).toBe("unavailable")
  })

  it("keeps at most MAX_FLIGHTS, dropping the oldest", async () => {
    for (let i = 0; i < MAX_FLIGHTS + 2; i += 1) await start(i)
    const flights = await readFlights()
    expect(flights).toHaveLength(MAX_FLIGHTS)
    expect(flights[0].startedAt).toBe(2)
  })

  it("reads a damaged store as empty", async () => {
    await AsyncStorage.setItem(FLIGHT_STORE_KEY, "{not json")
    expect(await readFlights()).toEqual([])
  })
})

describe("applyObservation", () => {
  it("moves forward and tells the native side once per change", async () => {
    await start()
    const key = flightKey("cash-send", "bc1qdest", 1_000)
    track.mockClear()
    await applyObservation(key, { kind: "stage", stage: 1 }, { paymentId: "tx1" }, 2_000)
    await applyObservation(key, { kind: "stage", stage: 1 }, {}, 3_000)
    await applyObservation(key, { kind: "stage", stage: 0 }, {}, 4_000)
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenLastCalledWith(key, attributes, 1, 0, "", false)
    expect((await readFlights())[0]).toMatchObject({ stage: 1, paymentId: "tx1" })
  })

  it("tells the native side again when it would go stale", async () => {
    await start()
    const key = flightKey("cash-send", "bc1qdest", 1_000)
    track.mockClear()
    await applyObservation(key, { kind: "none" }, {}, 1_000 + STALE_AFTER_MS / 3)
    expect(track).toHaveBeenCalledWith(key, attributes, 0, 0, "", false)
  })

  it("ends on success, drops the flight, and ignores what comes after", async () => {
    await start()
    const key = flightKey("cash-send", "bc1qdest", 1_000)
    const done = await applyObservation(key, { kind: "success" }, {}, 2_000)
    expect(done).toMatchObject({ stage: 3, outcome: FlightOutcomes.Success })
    expect(track).toHaveBeenLastCalledWith(key, attributes, 3, 1, "", false)
    expect(await readFlights()).toEqual([])
    track.mockClear()
    expect(await applyObservation(key, { kind: "failure" }, {}, 3_000)).toBeUndefined()
    expect(track).not.toHaveBeenCalled()
  })

  it("ends on failure and on timeout", async () => {
    await start()
    const key = flightKey("cash-send", "bc1qdest", 1_000)
    expect(await applyObservation(key, { kind: "failure" }, {}, 2_000)).toMatchObject({
      stage: 0,
      outcome: FlightOutcomes.Failure,
    })
    await startFlight({
      kind: "cash-receive",
      address: "bc1qmine",
      attributes,
      ask: false,
      now: 0,
    })
    const waiting = flightKey("cash-receive", "bc1qmine", 0)
    expect(
      await applyObservation(waiting, { kind: "none" }, {}, 60 * 60 * 1000),
    ).toMatchObject({ stage: -1, outcome: FlightOutcomes.Timeout })
    expect(track).toHaveBeenLastCalledWith(waiting, attributes, -1, 3, "", false)
  })
})

describe("setFlightNote", () => {
  it("tells the native side the note and the choice, and clears them at the end", async () => {
    await start()
    const key = flightKey("cash-send", "bc1qdest", 1_000)
    await setFlightNote(key, "Claim fee 3,120 sats", true, 2_000)
    expect(track).toHaveBeenLastCalledWith(
      key,
      attributes,
      0,
      0,
      "Claim fee 3,120 sats",
      true,
    )
    track.mockClear()
    await setFlightNote(key, "Claim fee 3,120 sats", true, 3_000)
    expect(track).not.toHaveBeenCalled()
    await applyObservation(key, { kind: "success" }, {}, 4_000)
    expect(track).toHaveBeenLastCalledWith(key, attributes, 3, 1, "", false)
    expect(await setFlightNote(key, "late", true, 5_000)).toBeUndefined()
  })
})
