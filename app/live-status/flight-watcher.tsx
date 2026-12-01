// Checks every followed on-chain payment while the app is open: every ten
// seconds and whenever the app comes back to the front, as Flash POS's
// OnChainWatcher does. Mounted once, at the root.
/* eslint-disable camelcase -- PaymentDetails_Tags is the Spark SDK's own name. */
import { useEffect } from "react"
import { AppState } from "react-native"
import {
  useApolloClient,
  type ApolloClient,
  type NormalizedCacheObject,
} from "@apollo/client"
import {
  PaymentDetails_Tags,
  PaymentType,
  type DepositInfo,
  type Payment,
} from "@breeztech/breez-sdk-spark-react-native"

import {
  TransactionDetailsDocument,
  TransactionListForDefaultAccountDocument,
  WalletCurrency,
  type TransactionDetailsQuery,
  type TransactionDetailsQueryVariables,
  type TransactionListForDefaultAccountQuery,
  type TransactionListForDefaultAccountQueryVariables,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { listPaymentsBreezSDK, listUnclaimedDeposits } from "@app/utils/breez-sdk"

import {
  checkFlights,
  type FlightLookups,
  type SparkDepositView,
  type SparkPaymentView,
} from "./flight-trackers"

export const CHECK_EVERY_MS = 10_000

const toPaymentView = (payment: Payment): SparkPaymentView => {
  const details = payment.details
  const txId =
    details?.tag === PaymentDetails_Tags.Withdraw ||
    details?.tag === PaymentDetails_Tags.Deposit
      ? details.inner.txId
      : undefined
  return {
    id: payment.id,
    send: payment.paymentType === PaymentType.Send,
    status: payment.status,
    sats: Number(payment.amount),
    timestampMs: Number(payment.timestamp) * 1000,
    onchain: txId !== undefined,
    txId,
  }
}

export const toDepositView = (deposit: DepositInfo): SparkDepositView => ({
  id: deposit.txid + ":" + String(deposit.vout),
  txid: deposit.txid,
  sats: Number(deposit.amountSats),
  isMature: deposit.isMature,
  claimFailed: deposit.claimError !== undefined,
})

export const flightLookups = (
  client: ApolloClient<NormalizedCacheObject>,
): FlightLookups => ({
  cash: {
    recentOnChain: async (direction) => {
      const { data } = await client.query<
        TransactionListForDefaultAccountQuery,
        TransactionListForDefaultAccountQueryVariables
      >({
        query: TransactionListForDefaultAccountDocument,
        variables: { first: 10 },
        fetchPolicy: "network-only",
      })
      const edges = data?.me?.defaultAccount?.transactions?.edges ?? []
      return edges
        .map((edge) => edge.node)
        .filter(
          (tx) =>
            tx.direction === direction &&
            tx.settlementVia.__typename === "SettlementViaOnChain" &&
            (tx.settlementCurrency === WalletCurrency.Usd ||
              tx.settlementCurrency === WalletCurrency.Usdt),
        )
        .map((tx) => ({ id: tx.id, createdAt: tx.createdAt * 1000 }))
    },
    details: async (id) => {
      const { data } = await client.query<
        TransactionDetailsQuery,
        TransactionDetailsQueryVariables
      >({
        query: TransactionDetailsDocument,
        variables: { input: { transactionId: id } },
        fetchPolicy: "network-only",
      })
      return data?.transactionDetails?.transactionDetails ?? null
    },
  },
  spark: {
    payments: async () => (await listPaymentsBreezSDK(0, 20)).map(toPaymentView),
    unclaimed: async () => ((await listUnclaimedDeposits()) ?? []).map(toDepositView),
  },
})

export const PaymentFlightWatcher = (): null => {
  const client = useApolloClient() as ApolloClient<NormalizedCacheObject>
  const isAuthed = useIsAuthed()

  useEffect(() => {
    if (!isAuthed) return undefined
    let mounted = true
    let busy = false
    const lookups = flightLookups(client)
    const tick = async () => {
      if (busy || !mounted || AppState.currentState !== "active") return
      busy = true
      try {
        await checkFlights(lookups)
      } catch {
        // A failed pass is retried on the next tick.
      } finally {
        // eslint-disable-next-line require-atomic-updates -- a synchronous flag; only this tick sets it
        busy = false
      }
    }
    tick()
    const timer = setInterval(tick, CHECK_EVERY_MS)
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") tick()
    })
    return () => {
      mounted = false
      clearInterval(timer)
      subscription.remove()
    }
  }, [client, isAuthed])

  return null
}
