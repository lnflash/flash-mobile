// How each followed payment is looked at. The lookups are passed in, so the
// matching runs under plain jest; flight-watcher.tsx gives the real ones
// (GraphQL for the Cash Account, the Spark SDK for the Bitcoin Account).
import {
  NO_OBSERVATION,
  observeIbexSend,
  observeSparkDeposit,
  observeSparkPayment,
  type FlightObservation,
} from "./flight-state"
import {
  applyObservation,
  readFlights,
  type Flight,
  type FlightPatch,
} from "./payment-flight"

/** A payment made before the flight started can still be its own, by this much. */
export const MATCH_WINDOW_MS = 2 * 60 * 1000
const MAX_CANDIDATES = 5

export type CashDetails = {
  address?: string | null
  status?: string | null
  confirmations?: number | null
}

export type CashLookups = {
  /** The Cash Account's newest on-chain transactions, newest first; createdAt in ms. */
  recentOnChain: (
    direction: "SEND" | "RECEIVE",
  ) => Promise<{ id: string; createdAt: number; status?: string }[]>
  details: (id: string) => Promise<CashDetails | null>
}

export type SparkPaymentView = {
  id: string
  send: boolean
  /** Spark's PaymentStatus: 0 completed, 1 pending, 2 failed. */
  status: number
  sats: number
  timestampMs: number
  /** Withdraw or Deposit: an on-chain payment. */
  onchain: boolean
  txId?: string
}

export type SparkDepositView = {
  /** "txid:vout" */
  id: string
  txid: string
  sats: number
  isMature: boolean
  /** A claim error other than a fee over the limit: the person must act. */
  claimFailed: boolean
  /** The claim fee, in sats, when the SDK held back because it is over the limit. */
  feeSats?: number
}

export type SparkLookups = {
  payments: () => Promise<SparkPaymentView[]>
  unclaimed: () => Promise<SparkDepositView[]>
}

export type FlightLookups = { cash: CashLookups; spark: SparkLookups }

export type Found = { observation: FlightObservation; patch?: FlightPatch }

const NOTHING: Found = { observation: NO_OBSERVATION }

/** Case does not matter for a bech32 address; for base58 a clash is not a real risk. */
export const sameAddress = (a?: string | null, b?: string | null): boolean =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase())

/**
 * A Cash Account flight. IBEX's transaction list carries no address, so each
 * recent on-chain candidate's details are read until one has the flight's
 * address. A receive that is in the list at all has been credited.
 */
export const observeCash = async (
  flight: Flight,
  lookups: CashLookups,
  taken: string[],
): Promise<Found> => {
  const receive = flight.kind === "cash-receive" || flight.kind === "cash-deposit"
  let id = flight.paymentId
  let details: CashDetails | null = null
  let pending = false
  let failed = false
  if (id) {
    details = await lookups.details(id)
  } else {
    const since = flight.startedAt - MATCH_WINDOW_MS
    const candidates = (await lookups.recentOnChain(receive ? "RECEIVE" : "SEND"))
      .filter((tx) => tx.createdAt >= since && !taken.includes(tx.id))
      .slice(0, MAX_CANDIDATES)
    for (const candidate of candidates) {
      const found = await lookups.details(candidate.id)
      if (found && sameAddress(found.address, flight.address)) {
        id = candidate.id
        details = found
        pending = candidate.status === "PENDING"
        failed = candidate.status === "FAILURE"
        break
      }
    }
    if (!id) return NOTHING
  }
  // The history lists a receive IBEX has seen but not confirmed as PENDING:
  // seen, not yet received. Its id is not kept, so a later look finds it again.
  if (receive && pending) return { observation: { kind: "stage", stage: 1 } }
  if (receive && failed)
    return { observation: { kind: "failure" }, patch: { paymentId: id } }
  if (receive) return { observation: { kind: "success" }, patch: { paymentId: id } }
  return { observation: observeIbexSend(details), patch: { paymentId: id } }
}

/** A Bitcoin Account send: the newest on-chain send since the flight began. */
export const observeSparkSend = async (
  flight: Flight,
  lookups: SparkLookups,
  taken: string[],
): Promise<Found> => {
  const payments = await lookups.payments()
  let payment = flight.paymentId
    ? payments.find((p) => p.id === flight.paymentId)
    : undefined
  if (!flight.paymentId) {
    const since = flight.startedAt - MATCH_WINDOW_MS
    const candidates = payments
      .filter((p) => p.send && p.onchain && p.timestampMs >= since)
      .filter((p) => !taken.includes(p.id))
      .sort((a, b) => b.timestampMs - a.timestampMs)
    payment = candidates.find((p) => p.sats === flight.sats) ?? candidates[0]
  }
  if (!payment) return NOTHING
  return {
    observation: observeSparkPayment(payment.status),
    patch: { paymentId: payment.id },
  }
}

/**
 * A Bitcoin Account receive: the first deposit that was not unclaimed when
 * the flight began, followed until Spark records it as a payment.
 */
export const observeSparkReceive = async (
  flight: Flight,
  lookups: SparkLookups,
  taken: string[],
): Promise<Found> => {
  const unclaimed = await lookups.unclaimed()
  const baseline = flight.baseline ?? []
  const deposit = flight.depositId
    ? unclaimed.find((d) => d.id === flight.depositId)
    : unclaimed.find((d) => !baseline.includes(d.id) && !taken.includes(d.id))
  if (deposit) {
    return { observation: observeSparkDeposit(deposit), patch: { depositId: deposit.id } }
  }
  const txid = flight.depositId ? flight.depositId.split(":")[0] : undefined
  const payments = await lookups.payments()
  const claimed = payments.find(
    (p) =>
      !p.send &&
      p.onchain &&
      !taken.includes(p.id) &&
      (txid ? p.txId === txid : p.timestampMs >= flight.startedAt),
  )
  if (!claimed) return NOTHING
  return {
    observation: observeSparkPayment(claimed.status),
    patch: { paymentId: claimed.id },
  }
}

const observe = (
  flight: Flight,
  lookups: FlightLookups,
  taken: string[],
): Promise<Found> => {
  switch (flight.kind) {
    case "cash-send":
    case "cash-receive":
    case "cash-deposit":
      return observeCash(flight, lookups.cash, taken)
    case "btc-send":
      return observeSparkSend(flight, lookups.spark, taken)
    default:
      return observeSparkReceive(flight, lookups.spark, taken)
  }
}

/**
 * One pass over every followed payment. A failed look counts as nothing new,
 * so a flight that cannot be read still times out. A payment another flight
 * already holds is never matched twice.
 */
export const checkFlights = async (
  lookups: FlightLookups,
  now: number = Date.now(),
): Promise<Flight[]> => {
  const flights = await readFlights()
  const updated: Flight[] = []
  for (const flight of flights) {
    const taken = flights
      .filter((f) => f.key !== flight.key)
      .flatMap((f) => [f.paymentId, f.depositId])
      .filter((id): id is string => typeof id === "string")
    let found: Found = NOTHING
    try {
      found = await observe(flight, lookups, taken)
    } catch {
      found = NOTHING
    }
    const next = await applyObservation(flight.key, found.observation, found.patch, now)
    if (next) updated.push(next)
  }
  return updated
}
