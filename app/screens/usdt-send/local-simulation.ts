import { USDT_SEND_SIMULATION } from "@env"
import {
  SendRefused,
  micro,
  type Capability,
  type Quote,
  type Send,
  type SendStatus,
  type SendTransport,
} from "./usdt-send-engine"

/**
 * SIMULATION ON THIS PHONE: NO FUNDS MOVE, NO NETWORK CALLS.
 *
 * A stand-in for the server simulation (send-contract.md §7) so the screens
 * can be checked on a phone before a server runs USDT_SEND_MODE=simulated.
 * The server simulation is the one that exercises the money path; this one
 * exercises the screens. It exists only in builds that honour
 * USDT_SEND_SIMULATION (or __DEV__), which store builds refuse
 * (scripts/ci/check-store-env.sh), and each account opts in separately from
 * the Developer screen. Every quote and send says `simulated: true`.
 *
 * The cents of the amount pick the outcome, matching the server's table:
 *
 *   x.12  quote fails: FEE_QUOTE_UNAVAILABLE
 *   x.13  submit returns FAILED (PROVIDER_REJECTED)
 *   x.42  UNCERTAIN, then COMPLETED 20 s after approval
 *   x.66  PENDING, then FAILED (PROVIDER_FAILED) after 10 s
 *   x.77  PENDING, then COMPLETED after 10 s
 *   x.99  UNCERTAIN for good
 *   other PENDING, then COMPLETED after 15 s
 *
 * and two that only this simulator can show:
 *
 *   x.23  the submit's answer is lost; the send exists (retry/reopen finds it)
 *   x.43  the quote expires after 15 s instead of 120 s
 *
 * It never invents a network hash: the detail screen says "None — simulated".
 */
export const simulationInThisBuild = (): boolean =>
  (typeof __DEV__ !== "undefined" && __DEV__ === true) || USDT_SEND_SIMULATION === "true"

export const SIM_FEE = "1.25"
export const SIM_MIN = "1.00"
export const SIM_MAX = "1000.00"
const SIM_BALANCE = 500_000_000 // 500.00 USDT in micro-units
const QUOTE_MS = 120_000
const SHORT_QUOTE_MS = 15_000

type Step = { at: number; status: SendStatus; reason?: string }
const plans: Record<number, Step[]> = {
  13: [{ at: 0, status: "FAILED", reason: "PROVIDER_REJECTED" }],
  42: [
    { at: 0, status: "UNCERTAIN" },
    { at: 20_000, status: "COMPLETED" },
  ],
  66: [
    { at: 0, status: "PENDING" },
    { at: 10_000, status: "FAILED", reason: "PROVIDER_FAILED" },
  ],
  77: [
    { at: 0, status: "PENDING" },
    { at: 10_000, status: "COMPLETED" },
  ],
  99: [{ at: 0, status: "UNCERTAIN" }],
}
const usual: Step[] = [
  { at: 0, status: "PENDING" },
  { at: 15_000, status: "COMPLETED" },
]

interface SimSend {
  send: Omit<Send, "status" | "updatedAt" | "failureReason">
  key: string
}
export interface SimState {
  quotes: Quote[]
  sends: SimSend[]
}
export interface SimFile {
  read(): Promise<SimState | null>
  write(state: SimState): Promise<void>
}

const cents = (amount: string) => ((micro(amount) ?? 0) % 1_000_000) / 10_000

function usdt(n: number) {
  const frac = String(n % 1_000_000)
    .padStart(6, "0")
    .replace(/0{1,4}$/, "")
  return String(Math.floor(n / 1_000_000)) + "." + frac.padEnd(2, "0")
}

// eslint-disable-next-line max-params -- wallet, durable state, clock and id source are independent
export function localSimulation(
  walletId: string,
  file: SimFile,
  now: () => number = Date.now,
  newId: () => string = () => Math.random().toString(16).slice(2) + now().toString(16),
): SendTransport & { submissions(): Promise<number> } {
  const load = async (): Promise<SimState> =>
    (await file.read()) ?? { quotes: [], sends: [] }

  function view(s: SimSend): Send {
    const created = Date.parse(s.send.createdAt)
    const plan = plans[cents(s.send.amount)] ?? usual
    const step = plan.filter((p) => now() >= created + p.at).pop() ?? plan[0]
    return {
      ...s.send,
      status: step.status,
      updatedAt: new Date(created + step.at).toISOString(),
      failureReason: step.reason ?? null,
    }
  }

  /** 500.00 less every simulated send that has not failed. */
  const balance = (state: SimState) =>
    state.sends
      .map(view)
      .filter((s) => s.status !== "FAILED")
      .reduce((left, s) => left - (micro(s.total) as number), SIM_BALANCE)

  return {
    async capability(): Promise<Capability> {
      return {
        mode: "SIMULATED",
        simulated: true,
        walletId,
        minAmount: SIM_MIN,
        maxAmount: SIM_MAX,
        simulatedBalance: usdt(Math.max(0, balance(await load()))),
        unavailableReason: null,
      }
    },

    async quote(wallet, address, amount) {
      if (wallet !== walletId) throw new SendRefused("NOT_YOUR_WALLET")
      const c = cents(amount)
      if (c === 12) throw new SendRefused("FEE_QUOTE_UNAVAILABLE")
      const state = await load()
      const total = (micro(amount) as number) + (micro(SIM_FEE) as number)
      if (total > balance(state)) throw new SendRefused("INSUFFICIENT_BALANCE")
      const quote: Quote = {
        id: "simq-" + newId(),
        simulated: true,
        network: "ethereum",
        asset: "USDT",
        address: address.toLowerCase(),
        amount,
        fee: SIM_FEE,
        total: usdt(total),
        expiresAt: new Date(now() + (c === 43 ? SHORT_QUOTE_MS : QUOTE_MS)).toISOString(),
      }
      await file.write({ ...state, quotes: [quote, ...state.quotes].slice(0, 50) })
      return quote
    },

    async submit(quoteId, key) {
      const state = await load()
      const byKey = state.sends.find((s) => s.key === key)
      if (byKey) {
        if (byKey.send.quoteId !== quoteId)
          throw new SendRefused("IDEMPOTENCY_KEY_REUSED")
        return view(byKey) // same key -> same send, even after expiry
      }
      const byQuote = state.sends.find((s) => s.send.quoteId === quoteId)
      if (byQuote) return view(byQuote) // a quote is submitted once
      const quote = state.quotes.find((q) => q.id === quoteId)
      if (!quote) throw new SendRefused("NOT_FOUND")
      if (Date.parse(quote.expiresAt) <= now()) throw new SendRefused("QUOTE_EXPIRED")
      if ((micro(quote.total) as number) > balance(state))
        throw new SendRefused("INSUFFICIENT_BALANCE")
      const sim: SimSend = {
        key,
        send: {
          id: "sims-" + newId(),
          simulated: true,
          network: "ethereum",
          asset: "USDT",
          address: quote.address,
          amount: quote.amount,
          fee: quote.fee,
          total: quote.total,
          quoteId,
          createdAt: new Date(now()).toISOString(),
          txHash: null,
        },
      }
      await file.write({ ...state, sends: [sim, ...state.sends].slice(0, 100) })
      if (cents(quote.amount) === 23) throw new Error("Simulated lost response")
      return view(sim)
    },

    async send(id) {
      const found = (await load()).sends.find((s) => s.send.id === id)
      return found ? view(found) : null
    },

    async sends() {
      return (await load()).sends.map(view)
    },

    async submissions() {
      return (await load()).sends.length
    },
  }
}
