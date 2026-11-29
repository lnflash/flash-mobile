import {
  advanceFlight,
  expireFlight,
  FlightOutcomes,
  FOLLOW_TIMEOUT_MS,
  observeIbexSend,
  observeSparkDeposit,
  observeSparkPayment,
  WAITING_TIMEOUT_MS,
  type FlightSnapshot,
} from "@app/live-status/flight-state"

const live = (stage: FlightSnapshot["stage"]): FlightSnapshot => ({
  stage,
  outcome: FlightOutcomes.Live,
})

describe("advanceFlight", () => {
  it("moves forward one stage at a time or several", () => {
    expect(advanceFlight(live(0), { kind: "stage", stage: 1 })).toEqual(live(1))
    expect(advanceFlight(live(-1), { kind: "stage", stage: 2 })).toEqual(live(2))
  })

  it("ignores a repeated or an older stage", () => {
    expect(advanceFlight(live(2), { kind: "stage", stage: 2 })).toEqual(live(2))
    expect(advanceFlight(live(2), { kind: "stage", stage: 1 })).toEqual(live(2))
    expect(advanceFlight(live(2), { kind: "none" })).toEqual(live(2))
  })

  it("treats stage 3 as a success", () => {
    expect(advanceFlight(live(1), { kind: "stage", stage: 3 })).toEqual({
      stage: 3,
      outcome: FlightOutcomes.Success,
    })
  })

  it("ends on success and on failure, keeping the stage on failure", () => {
    expect(advanceFlight(live(0), { kind: "success" })).toEqual({
      stage: 3,
      outcome: FlightOutcomes.Success,
    })
    expect(advanceFlight(live(1), { kind: "failure" })).toEqual({
      stage: 1,
      outcome: FlightOutcomes.Failure,
    })
  })

  it("never changes an ended flight, whatever arrives late", () => {
    const failed: FlightSnapshot = { stage: 1, outcome: FlightOutcomes.Failure }
    const done: FlightSnapshot = { stage: 3, outcome: FlightOutcomes.Success }
    const timedOut: FlightSnapshot = { stage: -1, outcome: FlightOutcomes.Timeout }
    expect(advanceFlight(failed, { kind: "success" })).toBe(failed)
    expect(advanceFlight(done, { kind: "failure" })).toBe(done)
    expect(advanceFlight(timedOut, { kind: "stage", stage: 2 })).toBe(timedOut)
  })
})

describe("expireFlight", () => {
  it("ends an unpaid receive after the waiting time", () => {
    expect(expireFlight(live(-1), 0, WAITING_TIMEOUT_MS - 1)).toEqual(live(-1))
    expect(expireFlight(live(-1), 0, WAITING_TIMEOUT_MS)).toEqual({
      stage: -1,
      outcome: FlightOutcomes.Timeout,
    })
  })

  it("ends a payment under way after the follow time, not the waiting time", () => {
    expect(expireFlight(live(1), 0, WAITING_TIMEOUT_MS)).toEqual(live(1))
    expect(expireFlight(live(1), 0, FOLLOW_TIMEOUT_MS)).toEqual({
      stage: 1,
      outcome: FlightOutcomes.Timeout,
    })
  })

  it("leaves an ended flight alone", () => {
    const done: FlightSnapshot = { stage: 3, outcome: FlightOutcomes.Success }
    expect(expireFlight(done, 0, FOLLOW_TIMEOUT_MS * 2)).toBe(done)
  })
})

describe("observeIbexSend", () => {
  it("maps IBEX's on-chain statuses", () => {
    expect(observeIbexSend({ status: "INITIATED" })).toEqual({ kind: "stage", stage: 0 })
    expect(observeIbexSend({ status: "mempool" })).toEqual({ kind: "stage", stage: 1 })
    expect(observeIbexSend({ status: "BLOCKCHAIN" })).toEqual({ kind: "stage", stage: 2 })
    expect(observeIbexSend({ status: "CONFIRMED" })).toEqual({ kind: "success" })
    expect(observeIbexSend({ status: "FAILED" })).toEqual({ kind: "failure" })
  })

  it("falls back to the confirmation count, and else to nothing", () => {
    expect(observeIbexSend({ status: "MEMPOOL", confirmations: 1 })).toEqual({
      kind: "stage",
      stage: 2,
    })
    expect(observeIbexSend({ status: "SOMETHING", confirmations: 0 })).toEqual({
      kind: "none",
    })
    expect(observeIbexSend(null)).toEqual({ kind: "none" })
  })
})

describe("observeSparkPayment and observeSparkDeposit", () => {
  it("maps Spark's payment status", () => {
    expect(observeSparkPayment(0)).toEqual({ kind: "success" })
    expect(observeSparkPayment(1)).toEqual({ kind: "stage", stage: 0 })
    expect(observeSparkPayment(2)).toEqual({ kind: "failure" })
    expect(observeSparkPayment(undefined)).toEqual({ kind: "none" })
  })

  it("maps a deposit: seen, mature, or needing a claim", () => {
    expect(observeSparkDeposit({ isMature: false, claimFailed: false })).toEqual({
      kind: "stage",
      stage: 1,
    })
    expect(observeSparkDeposit({ isMature: true, claimFailed: false })).toEqual({
      kind: "stage",
      stage: 2,
    })
    expect(observeSparkDeposit({ isMature: true, claimFailed: true })).toEqual({
      kind: "failure",
    })
  })
})
