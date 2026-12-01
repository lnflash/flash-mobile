// The live status of one on-chain payment: the stages it can show, how an
// observation moves it, and when it ends. Pure, so it runs under plain jest.
// The native side (PaymentFlight on iOS and Android) applies the same rule
// again: a stage never goes back and an ended flight never changes.

/** -1 waiting for a payment (receive only), 0 sent, 1 seen, 2 in a block, 3 done. */
export type FlightStage = -1 | 0 | 1 | 2 | 3

/** 0 live, 1 success, 2 failure, 3 timeout. Anything but 0 is terminal. */
export type FlightOutcome = 0 | 1 | 2 | 3

export const FlightOutcomes = {
  Live: 0,
  Success: 1,
  Failure: 2,
  Timeout: 3,
} as const

export type FlightSnapshot = { stage: FlightStage; outcome: FlightOutcome }

/** What one look at the payment found. */
export type FlightObservation =
  | { kind: "stage"; stage: FlightStage }
  | { kind: "success" }
  | { kind: "failure" }
  | { kind: "none" }

export const NO_OBSERVATION: FlightObservation = { kind: "none" }

/** A receive nobody paid ends after an hour. */
export const WAITING_TIMEOUT_MS = 60 * 60 * 1000
/** Anything else ends after 8 hours: ActivityKit ends an activity then. */
export const FOLLOW_TIMEOUT_MS = 8 * 60 * 60 * 1000
/** A finished status stays this long on the lock screen. */
export const FINISHED_STAYS_S = 300
/** Without a fresh look for this long, the status says to open Flash. */
export const STALE_AFTER_MS = 15 * 60 * 1000

/**
 * The next snapshot. An ended flight never changes, so a late or repeated
 * notice cannot turn a failure into a success or the reverse. A stage at or
 * below the current one changes nothing. Stage 3 is a success.
 */
export const advanceFlight = (
  prev: FlightSnapshot,
  observation: FlightObservation,
): FlightSnapshot => {
  if (prev.outcome !== FlightOutcomes.Live) return prev
  switch (observation.kind) {
    case "success":
      return { stage: 3, outcome: FlightOutcomes.Success }
    case "failure":
      return { stage: prev.stage, outcome: FlightOutcomes.Failure }
    case "stage":
      if (observation.stage <= prev.stage) return prev
      if (observation.stage === 3) return { stage: 3, outcome: FlightOutcomes.Success }
      return { stage: observation.stage, outcome: FlightOutcomes.Live }
    default:
      return prev
  }
}

/** Ends a live flight that has run past its time. */
export const expireFlight = (
  prev: FlightSnapshot,
  startedAt: number,
  now: number,
): FlightSnapshot => {
  if (prev.outcome !== FlightOutcomes.Live) return prev
  const limit = prev.stage < 0 ? WAITING_TIMEOUT_MS : FOLLOW_TIMEOUT_MS
  if (now - startedAt < limit) return prev
  return { stage: prev.stage, outcome: FlightOutcomes.Timeout }
}

export const sameSnapshot = (a: FlightSnapshot, b: FlightSnapshot): boolean =>
  a.stage === b.stage && a.outcome === b.outcome

/**
 * A Cash Account on-chain send, from IBEX's transaction details: INITIATED,
 * MEMPOOL, BLOCKCHAIN, CONFIRMED or FAILED (the server's own list in
 * src/services/ibex/DomainAdaptor.ts). An unknown status falls back to the
 * confirmation count, and with none, changes nothing.
 */
export const observeIbexSend = (
  details?: { status?: string | null; confirmations?: number | null } | null,
): FlightObservation => {
  if (!details) return NO_OBSERVATION
  const status = (details.status ?? "").toUpperCase()
  if (status === "FAILED") return { kind: "failure" }
  if (status === "CONFIRMED") return { kind: "success" }
  if (status === "BLOCKCHAIN") return { kind: "stage", stage: 2 }
  if (typeof details.confirmations === "number" && details.confirmations >= 1) {
    return { kind: "stage", stage: 2 }
  }
  if (status === "MEMPOOL") return { kind: "stage", stage: 1 }
  if (status === "INITIATED") return { kind: "stage", stage: 0 }
  return NO_OBSERVATION
}

/** A Bitcoin Account payment's Spark status: 0 completed, 1 pending, 2 failed. */
export const observeSparkPayment = (status?: number | null): FlightObservation => {
  if (status === 0) return { kind: "success" }
  if (status === 1) return { kind: "stage", stage: 0 }
  if (status === 2) return { kind: "failure" }
  return NO_OBSERVATION
}

/**
 * A Bitcoin Account deposit not yet claimed. A deposit whose claim failed
 * needs the person to claim it in Flash: the flight ends there, as a failure
 * whose line says so.
 */
export const observeSparkDeposit = (deposit: {
  isMature: boolean
  claimFailed: boolean
}): FlightObservation => {
  if (deposit.claimFailed) return { kind: "failure" }
  return { kind: "stage", stage: deposit.isMature ? 2 : 1 }
}
