// The Cash Account's on-chain receives, followed on the lock screen without
// a tap: the server sends a silent push on each IBEX status (lnflash/flash
// src/domain/notifications/onchain-live-status.ts) and this starts or moves
// the live status. It runs in the app, in its background message handler
// (index.js; on Android also while Flash is closed), and on a push that
// arrives while Flash is open (push-notification.tsx).
import AsyncStorage from "@react-native-async-storage/async-storage"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import type { TranslationFunctions } from "@app/i18n/i18n-types"
import { detectDefaultLocale } from "@app/utils/locale-detector"

import { FlightOutcomes, type FlightObservation, type FlightStage } from "./flight-state"
import { flightAttributes } from "./flight-labels"
import { sameAddress } from "./flight-trackers"
import { applyObservation, readFlights, startFlight } from "./payment-flight"

export const SERVER_STATUS_TYPE = "onchain_receive_status"

export type ServerStatus = {
  key: string
  stage: 1 | 2 | 3
  /** 0 live, 1 success, 2 failure. */
  outcome: 0 | 1 | 2
  currency: string
  amount?: number
  address?: string
}

const KEY = /^[a-f0-9]{64}$/

/** The push's data, if it is a well-formed live status push. */
export const parseServerStatus = (
  data?: { [key: string]: unknown } | null,
): ServerStatus | undefined => {
  if (!data || data.type !== SERVER_STATUS_TYPE) return undefined
  const key = typeof data.key === "string" ? data.key : ""
  const stage = Number(data.stage)
  const outcome = Number(data.outcome)
  if (!KEY.test(key) || ![1, 2, 3].includes(stage) || ![0, 1, 2].includes(outcome)) {
    return undefined
  }
  const amount = Number(data.amount)
  return {
    key,
    stage: stage as 1 | 2 | 3,
    outcome: outcome as 0 | 1 | 2,
    currency: typeof data.currency === "string" ? data.currency : "USD",
    amount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
    address:
      typeof data.address === "string" && data.address.length <= 128
        ? data.address
        : undefined,
  }
}

export const observationOf = (status: ServerStatus): FlightObservation => {
  if (status.outcome === 1) return { kind: "success" }
  if (status.outcome === 2) return { kind: "failure" }
  return { kind: "stage", stage: status.stage }
}

/** "$12.50", or "12.5 USDT". Empty when the push named no amount. */
export const serverAmountText = (status: ServerStatus): string => {
  if (status.amount === undefined) return ""
  if (status.currency === "USD") {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
      status.amount,
    )
  }
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(
    status.amount,
  )} ${status.currency}`
}

/** Keys of server statuses that ended, so a late push cannot restart one.
 * FCM does not keep pushes in order. */
export const SERVER_ENDED_KEY = "flash.liveStatus.serverEnded.v1"
const ENDED_KEEP_MS = 24 * 60 * 60 * 1000
const ENDED_MAX = 50

const readEnded = async (now: number): Promise<Record<string, number>> => {
  try {
    const raw = await AsyncStorage.getItem(SERVER_ENDED_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== "object") return {}
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && now - entry[1] < ENDED_KEEP_MS,
      ),
    )
  } catch {
    return {}
  }
}

const recordEnded = async (key: string, now: number): Promise<void> => {
  const ended = await readEnded(now)
  ended[key] = now
  const kept = Object.entries(ended)
    .sort((a, b) => b[1] - a[1])
    .slice(0, ENDED_MAX)
  await AsyncStorage.setItem(SERVER_ENDED_KEY, JSON.stringify(Object.fromEntries(kept)))
}

let backgroundLL: TranslationFunctions | undefined
/** The strings, outside React: the background handler has no provider. */
const stringsForBackground = (): TranslationFunctions => {
  if (!backgroundLL) {
    const locale = detectDefaultLocale()
    loadLocale(locale)
    backgroundLL = i18nObject(locale)
  }
  return backgroundLL
}

/**
 * Starts or moves the live status a server push describes. A status the
 * person follows already for the same address takes the push. An ended
 * status is never started; a stage never goes back (applyObservation).
 * Never throws.
 */
export const applyServerStatus = async (
  data: { [key: string]: unknown } | undefined | null,
  LL?: TranslationFunctions,
  now: number = Date.now(),
): Promise<boolean> => {
  try {
    const status = parseServerStatus(data)
    if (!status) return false
    if (status.outcome !== 0) await recordEnded(status.key, now)
    const flights = await readFlights()
    const held =
      flights.find((f) => f.key === status.key) ??
      flights.find(
        (f) =>
          f.kind === "cash-receive" &&
          f.outcome === FlightOutcomes.Live &&
          !f.paymentId &&
          sameAddress(f.address, status.address),
      )
    if (held) {
      await applyObservation(held.key, observationOf(status), {}, now)
      return true
    }
    if (status.outcome !== 0) return true
    if ((await readEnded(now))[status.key] !== undefined) return true
    const strings = LL ?? stringsForBackground()
    await startFlight({
      kind: "cash-deposit",
      key: status.key,
      address: status.address ?? status.key,
      stage: status.stage as FlightStage,
      attributes: flightAttributes({
        LL: strings,
        direction: "receive",
        account: "cash",
        amountText: serverAmountText(status),
      }),
      ask: false,
      now,
    })
    return true
  } catch {
    return false
  }
}
