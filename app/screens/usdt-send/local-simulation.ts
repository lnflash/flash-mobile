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
 * Follows build/R/orders/send-contract.md so the screens can be checked on a
 * phone before any server runs USDT_SEND_MODE=simulated. It exists only in
 * builds that honour USDT_SEND_SIMULATION (or __DEV__); store builds refuse
 * that key (scripts/ci/check-store-env.sh). Each account opts in separately
 * from the Developer screen. Every quote and send it makes says
 * `simulated: true`, and the screens label it on every step.
 *
 * The cents of the amount pick the outcome, so a tester reaches each one
 * through the normal screens:
 *
 *   x.13  submit accepted, then FAILED (provider refused, nothing moved)
 *   x.23  submit's answer is lost; the send exists and completes (retry/reopen)
 *   x.33  UNCERTAIN: provider outcome unknown, stays that way
 *   x.43  quote expires 15 s after it is shown (approve late -> new quote)
 *   x.53  quote refused: INSUFFICIENT_BALANCE
 *   other PENDING, then COMPLETED 20 s after approval (no network hash)
 */
export const simulationInThisBuild = (): boolean =>
  (typeof __DEV__ !== "undefined" && __DEV__ === true) || USDT_SEND_SIMULATION === "true"

export const SIM_FEE = "1.50"
export const SIM_MIN = "1.00"
export const SIM_MAX = "1000.00"
const QUOTE_MS = 60_000
const SHORT_QUOTE_MS = 15_000
const COMPLETE_MS = 20_000

interface SimSend {
  send: Omit<Send, "status" | "updatedAt">
  key: string
  outcome: "complete" | "fail" | "uncertain"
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

function microToString(n: number) {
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
    let status: SendStatus = "PENDING"
    let updated = created
    if (s.outcome === "fail") status = "FAILED"
    else if (s.outcome === "uncertain") status = "UNCERTAIN"
    else if (now() >= created + COMPLETE_MS) {
      status = "COMPLETED"
      updated = created + COMPLETE_MS
    }
    return {
      ...s.send,
      status,
      updatedAt: new Date(updated).toISOString(),
      failureReason: status === "FAILED" ? "SIMULATED_PROVIDER_REFUSAL" : null,
    }
  }

  return {
    async capability(): Promise<Capability> {
      return {
        mode: "SIMULATED",
        simulated: true,
        walletId,
        minAmount: SIM_MIN,
        maxAmount: SIM_MAX,
        unavailableReason: null,
      }
    },

    async quote(wallet, address, amount) {
      if (wallet !== walletId) throw new SendRefused("NOT_YOUR_WALLET")
      const c = cents(amount)
      if (c === 53) throw new SendRefused("INSUFFICIENT_BALANCE")
      const total = (micro(amount) as number) + (micro(SIM_FEE) as number)
      const quote: Quote = {
        id: "simq-" + newId(),
        simulated: true,
        network: "ethereum",
        asset: "USDT",
        address: address.toLowerCase(),
        amount,
        fee: SIM_FEE,
        total: microToString(total),
        expiresAt: new Date(now() + (c === 43 ? SHORT_QUOTE_MS : QUOTE_MS)).toISOString(),
      }
      const state = await load()
      await file.write({ ...state, quotes: [quote, ...state.quotes].slice(0, 50) })
      return quote
    },

    async submit(quoteId, key) {
      const state = await load()
      const byKey = state.sends.find((s) => s.key === key)
      if (byKey) return view(byKey) // same key -> same send, always
      const byQuote = state.sends.find((s) => s.send.quoteId === quoteId)
      if (byQuote) return view(byQuote) // a quote is submitted once
      const quote = state.quotes.find((q) => q.id === quoteId)
      if (!quote) throw new SendRefused("NOT_FOUND")
      if (Date.parse(quote.expiresAt) <= now()) throw new SendRefused("QUOTE_EXPIRED")
      const c = cents(quote.amount)
      const at = new Date(now()).toISOString()
      const sim: SimSend = {
        key,
        outcome: c === 13 ? "fail" : c === 33 ? "uncertain" : "complete",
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
          createdAt: at,
          txHash: null,
          failureReason: null,
        },
      }
      await file.write({ ...state, sends: [sim, ...state.sends].slice(0, 100) })
      if (c === 23) throw new Error("Simulated lost response")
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
