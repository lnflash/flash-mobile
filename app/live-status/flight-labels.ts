// What the live status says, in the person's language, and the two ways a
// live status starts: after an on-chain send, and from the receive screen.
import type { TranslationFunctions } from "@app/i18n/i18n-types"

import { flightColorList } from "./flight-colors"
import {
  startFlight,
  type FlightAttributes,
  type FlightKind,
  type FollowResult,
} from "./payment-flight"

export type FlightAccount = "cash" | "bitcoin"

export type FlightAttributesInput = {
  LL: TranslationFunctions
  direction: "send" | "receive"
  account: FlightAccount
  amountText: string
}

export const flightAttributes = ({
  LL,
  direction,
  account,
  amountText,
}: FlightAttributesInput): FlightAttributes => {
  const s = LL.LiveStatus
  const lines =
    direction === "send"
      ? [
          s.sendSent(),
          s.sendSent(),
          s.sendSeen(),
          s.sendInBlock(),
          s.sendConfirmed(),
          s.sendConfirmed(),
          s.sendFailed(),
          s.sendTimedOut(),
          s.stale(),
        ]
      : [
          s.receiveWaiting(),
          s.receiveSeen(),
          s.receiveSeen(),
          s.receiveInBlock(),
          s.receiveDone(),
          s.receiveDone(),
          s.receiveNeedsAction(),
          s.receiveTimedOut(),
          s.stale(),
        ]
  return {
    direction: direction === "send" ? 0 : 1,
    amountText,
    caption: account === "cash" ? s.captionCash() : s.captionBitcoin(),
    lines,
    colors: flightColorList(),
  }
}

/** The wallet currency of the paying or receiving wallet: BTC is the Bitcoin Account. */
export const flightAccountOf = (currency: string): FlightAccount =>
  currency === "BTC" ? "bitcoin" : "cash"

export type FollowSendInput = {
  LL: TranslationFunctions
  currency: string
  address: string
  /** The settlement amount: sats for the Bitcoin Account, cents for the Cash Account. */
  settlementAmount: number
  amountText: string
}

/** After an on-chain send went out. Never asks for a permission. */
export const followOnChainSend = ({
  LL,
  currency,
  address,
  settlementAmount,
  amountText,
}: FollowSendInput): Promise<FollowResult> =>
  Promise.resolve()
    .then(() => {
      const account = flightAccountOf(currency)
      const kind: FlightKind = account === "bitcoin" ? "btc-send" : "cash-send"
      return startFlight({
        kind,
        address,
        sats: account === "bitcoin" ? settlementAmount : undefined,
        attributes: flightAttributes({ LL, direction: "send", account, amountText }),
        ask: false,
      })
    })
    .catch((): FollowResult => "unavailable")

export type FollowReceiveInput = {
  LL: TranslationFunctions
  currency: string
  address: string
  amountText: string
  /** Bitcoin Account: the deposits already unclaimed, as "txid:vout". */
  baseline?: string[]
}

/** From the receive screen's button. May ask for Android's permission. */
export const followOnChainReceive = ({
  LL,
  currency,
  address,
  amountText,
  baseline,
}: FollowReceiveInput): Promise<FollowResult> =>
  Promise.resolve()
    .then(() => {
      const account = flightAccountOf(currency)
      return startFlight({
        kind: account === "bitcoin" ? "btc-receive" : "cash-receive",
        address,
        baseline: account === "bitcoin" ? baseline ?? [] : undefined,
        attributes: flightAttributes({ LL, direction: "receive", account, amountText }),
        ask: true,
      })
    })
    .catch((): FollowResult => "unavailable")

/** "21,554 sats" */
export const satsText = (LL: TranslationFunctions, sats: number): string =>
  LL.LiveStatus.sats({ amount: new Intl.NumberFormat("en-US").format(sats) })

/** A deposit Flash found by itself, on the Bitcoin Account. */
export const depositAttributes = (
  LL: TranslationFunctions,
  sats: number,
): FlightAttributes => {
  const s = LL.LiveStatus
  return {
    direction: 1,
    amountText: satsText(LL, sats),
    caption: s.captionBitcoin(),
    lines: [
      s.depositSeen(),
      s.depositSeen(),
      s.depositSeen(),
      s.depositInBlock(),
      s.depositDone(),
      s.depositDone(),
      s.depositNeedsAction(),
      s.depositTimedOut(),
      s.stale(),
    ],
    colors: flightColorList(),
    choiceLabels: [s.claimNow(), s.wait()],
  }
}
