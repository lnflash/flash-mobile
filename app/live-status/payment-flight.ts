// The phone's live status for on-chain payments: a Live Activity on iPhone
// (lock screen and Dynamic Island) and an ongoing notification on Android.
// The same shape as Flash POS's PaymentFlight: the app works out the stage,
// the native module shows it and refuses to move it backwards.
//
// The followed payments are kept in AsyncStorage, so a restart of the app
// picks them up again. They hold an address, an amount and ids, never a
// secret. Every change goes through one queue, so two checks cannot race.
import AsyncStorage from "@react-native-async-storage/async-storage"
// eslint-disable-next-line react-native/split-platform-components -- the permission is gated by Platform.OS
import { NativeModules, PermissionsAndroid, Platform } from "react-native"
import { sha256 } from "js-sha256"

import {
  advanceFlight,
  expireFlight,
  FlightOutcomes,
  sameSnapshot,
  STALE_AFTER_MS,
  type FlightObservation,
  type FlightSnapshot,
  type FlightStage,
} from "./flight-state"

export type FlightKind = "cash-send" | "cash-receive" | "btc-send" | "btc-receive"

/** Fixed for the life of one live status; the stage and outcome move. */
export type FlightAttributes = {
  /** 0 send, 1 receive. */
  direction: 0 | 1
  amountText: string
  caption: string
  /** Nine lines: stage -1, 0, 1, 2, 3, then success, failure, timeout, stale. */
  lines: string[]
  /** #RRGGBB: accent, failure, timeout. */
  colors: string[]
}

export type Flight = FlightSnapshot & {
  key: string
  kind: FlightKind
  /** The send's destination, or the receive's own address. */
  address: string
  /** Bitcoin Account flights: the amount in sats, to find the payment. */
  sats?: number
  startedAt: number
  /** When the native side was last told, to keep it from going stale. */
  pushedAt: number
  /** The IBEX transaction id (Cash Account) or the Spark payment id. */
  paymentId?: string
  /** Bitcoin Account receive: the deposit, as "txid:vout". */
  depositId?: string
  /** Bitcoin Account receive: the deposits already unclaimed when it started. */
  baseline?: string[]
  attributes: FlightAttributes
}

export type FlightPatch = Partial<Pick<Flight, "paymentId" | "depositId">>

export type FollowResult = "following" | "off" | "unavailable"

type NativePaymentFlight = {
  track: (
    key: string,
    attributes: FlightAttributes,
    stage: number,
    outcome: number,
  ) => Promise<string>
  isEnabled: () => Promise<boolean>
}

export const FLIGHT_STORE_KEY = "flash.liveStatus.v1"
export const MAX_FLIGHTS = 6
export const LINE_COUNT = 9

const nativeFlight = (): NativePaymentFlight | undefined =>
  (NativeModules as { PaymentFlight?: NativePaymentFlight }).PaymentFlight

/** A one-way key: the lock screen and any later push see no address or id. */
export const flightKey = (kind: FlightKind, id: string, startedAt: number): string =>
  sha256("flash.mobile.flight.v1\n" + kind + "\n" + id + "\n" + String(startedAt))

const isFlight = (value: unknown): value is Flight => {
  const f = value as Flight
  return (
    typeof f === "object" &&
    f !== null &&
    typeof f.key === "string" &&
    typeof f.kind === "string" &&
    typeof f.address === "string" &&
    typeof f.startedAt === "number" &&
    typeof f.stage === "number" &&
    typeof f.outcome === "number" &&
    typeof f.attributes === "object" &&
    f.attributes !== null &&
    Array.isArray(f.attributes.lines)
  )
}

export const readFlights = async (): Promise<Flight[]> => {
  try {
    const raw = await AsyncStorage.getItem(FLIGHT_STORE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(isFlight) : []
  } catch {
    return []
  }
}

const writeFlights = (flights: Flight[]): Promise<void> =>
  AsyncStorage.setItem(FLIGHT_STORE_KEY, JSON.stringify(flights.slice(-MAX_FLIGHTS)))

let queue: Promise<unknown> = Promise.resolve()
const serially = <T>(work: () => Promise<T>): Promise<T> => {
  const next = queue.then(work, work)
  queue = next.catch(() => undefined)
  return next
}

const pushToNative = async (flight: Flight): Promise<boolean> => {
  const native = nativeFlight()
  if (!native) return false
  try {
    await native.track(flight.key, flight.attributes, flight.stage, flight.outcome)
    return true
  } catch {
    return false
  }
}

/** Whether this phone shows live status now, asking for Android's permission if `ask`. */
export const liveStatusAllowed = async (ask: boolean): Promise<FollowResult> => {
  const native = nativeFlight()
  if (!native) return "unavailable"
  if (Platform.OS === "android" && Number(Platform.Version) >= 33) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    const granted =
      (await PermissionsAndroid.check(permission)) ||
      (ask &&
        (await PermissionsAndroid.request(permission)) ===
          PermissionsAndroid.RESULTS.GRANTED)
    if (!granted) return "off"
  }
  try {
    return (await native.isEnabled()) ? "following" : "off"
  } catch {
    return "unavailable"
  }
}

export type StartFlightInput = {
  kind: FlightKind
  address: string
  sats?: number
  baseline?: string[]
  attributes: FlightAttributes
  /** Ask for Android's notification permission (only after a tap). */
  ask: boolean
  now?: number
}

/** Starts the live status of one payment. */
export const startFlight = (input: StartFlightInput): Promise<FollowResult> =>
  serially(async () => {
    if (input.attributes.lines.length !== LINE_COUNT || !input.address) {
      return "unavailable"
    }
    const allowed = await liveStatusAllowed(input.ask)
    if (allowed !== "following") return allowed
    const receive = input.kind === "cash-receive" || input.kind === "btc-receive"
    const flights = await readFlights()
    // A receive address is followed once: a second follow of the same one
    // would wait for a payment the first already holds, then time out.
    const followed = flights.some(
      (f) => f.kind === input.kind && f.address === input.address,
    )
    if (receive && followed) return "following"
    const startedAt = input.now ?? Date.now()
    const stage: FlightStage = receive ? -1 : 0
    const flight: Flight = {
      key: flightKey(input.kind, input.address, startedAt),
      kind: input.kind,
      address: input.address,
      sats: input.sats,
      startedAt,
      pushedAt: startedAt,
      baseline: input.baseline,
      attributes: input.attributes,
      stage,
      outcome: FlightOutcomes.Live,
    }
    if (!(await pushToNative(flight))) return "unavailable"
    await writeFlights([...flights, flight])
    return "following"
  })

/**
 * Applies one look at a payment. The native side is told when the snapshot
 * changes, and again at least every STALE_AFTER_MS / 3 so its stale date
 * moves on while the app is open. An ended flight is told once and dropped.
 */
/* eslint-disable max-params -- key, what was seen, what was learned, and the clock */
export const applyObservation = (
  key: string,
  observation: FlightObservation,
  patch: FlightPatch = {},
  now: number = Date.now(),
): Promise<Flight | undefined> =>
  serially(async () => {
    const flights = await readFlights()
    const prev = flights.find((f) => f.key === key)
    if (!prev) return undefined
    const next = expireFlight(advanceFlight(prev, observation), prev.startedAt, now)
    const changed = !sameSnapshot(prev, next)
    const push = changed || now - prev.pushedAt >= STALE_AFTER_MS / 3
    const updated: Flight = {
      ...prev,
      ...patch,
      ...next,
      pushedAt: push ? now : prev.pushedAt,
    }
    if (push) await pushToNative(updated)
    const ended = updated.outcome !== FlightOutcomes.Live
    await writeFlights(
      ended
        ? flights.filter((f) => f.key !== key)
        : flights.map((f) => (f.key === key ? updated : f)),
    )
    return updated
  })
/* eslint-enable max-params */
