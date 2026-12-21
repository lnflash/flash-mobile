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

export type FlightKind =
  | "cash-send"
  | "cash-receive"
  | "btc-send"
  | "btc-receive"
  /** A Bitcoin Account deposit Flash found by itself (deposit-watcher.tsx). */
  | "btc-deposit"
  /** A Cash Account on-chain receive the server told the app about (server-flights.ts). */
  | "cash-deposit"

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
  /** Deposits: the two choices a fee over the limit offers, "Claim now" and "Wait". */
  choiceLabels?: string[]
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
  /** A line under the title that can change, such as the claim fee. */
  note?: string
  /** Show the Claim now / Wait choice. */
  choice?: boolean
}

export type FlightPatch = Partial<Pick<Flight, "paymentId" | "depositId">>

export type FollowResult = "following" | "off" | "unavailable"

type NativePaymentFlight = {
  track: (
    key: string,
    attributes: FlightAttributes,
    stage: number,
    outcome: number,
    note: string,
    choice: boolean,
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
    await native.track(
      flight.key,
      flight.attributes,
      flight.stage,
      flight.outcome,
      flight.outcome === FlightOutcomes.Live ? flight.note ?? "" : "",
      flight.outcome === FlightOutcomes.Live && Boolean(flight.choice),
    )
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
  /** btc-deposit: the deposit followed, as "txid:vout". */
  depositId?: string
  /** btc-deposit, cash-deposit: where the deposit already is (1 seen, 2 in a block). */
  stage?: FlightStage
  /** cash-deposit: the server's one-way key for the receive. */
  key?: string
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
    const deposit = input.kind === "btc-deposit" || input.kind === "cash-deposit"
    if (input.kind === "btc-deposit" && !input.depositId) return "unavailable"
    if (input.kind === "cash-deposit" && !/^[a-f0-9]{64}$/.test(input.key ?? "")) {
      return "unavailable"
    }
    const flights = await readFlights()
    if (input.key && flights.some((f) => f.key === input.key)) return "following"
    // A deposit is followed once, whichever flight holds it.
    if (
      input.kind === "btc-deposit" &&
      flights.some((f) => f.depositId === input.depositId)
    ) {
      return "following"
    }
    // A receive address is followed once: a second follow of the same one
    // would wait for a payment the first already holds, then time out.
    const followed = flights.some(
      (f) => f.kind === input.kind && f.address === input.address,
    )
    if (receive && followed) return "following"
    const startedAt = input.now ?? Date.now()
    const stage: FlightStage = deposit ? (input.stage === 2 ? 2 : 1) : receive ? -1 : 0
    const flight: Flight = {
      key:
        input.key ?? flightKey(input.kind, input.depositId ?? input.address, startedAt),
      kind: input.kind,
      address: input.address,
      sats: input.sats,
      startedAt,
      pushedAt: startedAt,
      baseline: input.baseline,
      depositId: input.depositId,
      attributes: input.attributes,
      stage,
      outcome: FlightOutcomes.Live,
    }
    if (!(await pushToNative(flight))) {
      // iOS starts a Live Activity only while Flash is in the foreground. A
      // server status that arrives in the background is kept, and told
      // again (pushedAt 0) the next time the app is open and checks it.
      if (input.kind !== "cash-deposit") return "unavailable"
      await writeFlights([...flights, { ...flight, pushedAt: 0 }])
      return "unavailable"
    }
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
    const merged: Flight = { ...prev, ...patch, ...next }
    // A status the native side did not take (iOS in the background) is told
    // again on the next look.
    const told = push && (await pushToNative(merged))
    const updated: Flight = { ...merged, pushedAt: told ? now : prev.pushedAt }
    const ended = updated.outcome !== FlightOutcomes.Live
    await writeFlights(
      ended
        ? flights.filter((f) => f.key !== key)
        : flights.map((f) => (f.key === key ? updated : f)),
    )
    return updated
  })
/* eslint-enable max-params */

/**
 * Changes the line under a live flight's title and whether it offers the
 * Claim now / Wait choice. An ended or unknown flight is left alone.
 */
/* eslint-disable max-params -- key, the note, the choice, and the clock */
export const setFlightNote = (
  key: string,
  note: string | undefined,
  choice: boolean,
  now: number = Date.now(),
): Promise<Flight | undefined> =>
  serially(async () => {
    const flights = await readFlights()
    const prev = flights.find((f) => f.key === key)
    if (!prev || prev.outcome !== FlightOutcomes.Live) return undefined
    if ((prev.note ?? "") === (note ?? "") && Boolean(prev.choice) === choice) return prev
    const updated: Flight = { ...prev, note, choice, pushedAt: now }
    await pushToNative(updated)
    await writeFlights(flights.map((f) => (f.key === key ? updated : f)))
    return updated
  })
/* eslint-enable max-params */

/**
 * A receive the person follows from the receive screen, still waiting for
 * its payment, takes a new deposit as its own, so one deposit never gets two
 * live statuses. Returns that flight's key, or undefined if none was waiting.
 */
export const bindWaitingReceive = (depositId: string): Promise<string | undefined> =>
  serially(async () => {
    const flights = await readFlights()
    if (flights.some((f) => f.depositId === depositId)) {
      return flights.find((f) => f.depositId === depositId)?.key
    }
    const waiting = flights.find(
      (f) =>
        f.kind === "btc-receive" &&
        f.outcome === FlightOutcomes.Live &&
        !f.depositId &&
        !(f.baseline ?? []).includes(depositId),
    )
    if (!waiting) return undefined
    await writeFlights(
      flights.map((f) => (f.key === waiting.key ? { ...f, depositId } : f)),
    )
    return waiting.key
  })
