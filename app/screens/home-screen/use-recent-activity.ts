import { useEffect, useState } from "react"
// eslint-disable-next-line camelcase -- mirrors the SDK's generated enum name
import { Payment, SdkEvent, SdkEvent_Tags } from "@breeztech/breez-sdk-spark-react-native"

import { TransactionEdge } from "@app/graphql/generated"
import { useBreez, usePriceConversion } from "@app/hooks"
import { useCounterpartyNames } from "@app/screens/transaction-history/use-counterparty-names"
import { usePersistentStateContext } from "@app/store/persistent-state"
import {
  addEventListener,
  breezSDKInitialized,
  listPaymentsBreezSDK,
  removeEventListener,
} from "@app/utils/breez-sdk"
import { formatBreezPayments } from "@app/utils/transactions"
import {
  getTransactionTimestamp,
  IbexTransaction,
  UnifiedTransaction,
} from "@app/types/transactions"

// As many payments as the Home query asks for.
const HOME_PAYMENTS = 3

type Args = {
  loadingAuthed: boolean
  transactionsEdges: TransactionEdge[]
  refreshTriggered: boolean
}

/**
 * The three latest payments across the Cash wallet and, in advanced mode, the
 * Bitcoin wallet: the old home Transactions list's logic, moved whole.
 */
export const useRecentActivity = ({
  loadingAuthed,
  transactionsEdges,
  refreshTriggered,
}: Args) => {
  const { persistentState } = usePersistentStateContext()
  const { convertMoneyAmount } = usePriceConversion()
  const { refreshBreez } = useBreez()
  const nameCounterparties = useCounterpartyNames()

  const [breezListenerId, setBreezListenerId] = useState<string>()
  const [breezTxsLoading, setBreezTxsLoading] = useState(false)
  const [breezPayments, setBreezPayments] = useState<Payment[]>([])
  const [mergedTransactions, setMergedTransactions] = useState<UnifiedTransaction[]>([])

  useEffect(() => {
    if (persistentState.isAdvanceMode && breezSDKInitialized) {
      fetchPaymentsBreez()
    }
  }, [refreshTriggered, breezSDKInitialized, persistentState.isAdvanceMode])

  useEffect(() => {
    // Saved Cash payments show while fresh ones load. In advanced mode the
    // Bitcoin wallet's payments join them as soon as they are read.
    if (transactionsEdges.length > 0 || (!loadingAuthed && !breezTxsLoading)) {
      mergeTransactions(breezPayments)
    }
  }, [transactionsEdges, breezPayments, loadingAuthed, breezTxsLoading])

  useEffect(() => {
    if (persistentState.isAdvanceMode && breezSDKInitialized && !breezListenerId) {
      addBreezEventListener()
    } else if (!persistentState.isAdvanceMode) {
      setBreezPayments([])
      setBreezListenerId(undefined)
    }
    return removeBreezEventListener
  }, [persistentState.isAdvanceMode, breezSDKInitialized, breezListenerId])

  // Only for the server's answer: saved payments may be missing newer names.
  useEffect(() => {
    if (loadingAuthed) return
    nameCounterparties(
      transactionsEdges.map(({ node }) => node),
      { first: HOME_PAYMENTS },
    )
  }, [loadingAuthed, transactionsEdges, nameCounterparties])

  const addBreezEventListener = async () => {
    const listenerId = await addEventListener((e: SdkEvent) => {
      // eslint-disable-next-line camelcase -- mirrors the SDK's generated enum name
      if (e.tag !== SdkEvent_Tags.Synced && e.tag !== SdkEvent_Tags.AutoOptimization) {
        fetchPaymentsBreez()
      }
    })
    setBreezListenerId(listenerId)
  }

  const removeBreezEventListener = () => {
    if (breezListenerId) {
      removeEventListener(breezListenerId)
      setBreezListenerId(undefined)
    }
  }

  const fetchPaymentsBreez = async () => {
    try {
      if (!breezTxsLoading) {
        setBreezTxsLoading(true)
        refreshBreez()
        const payments = await listPaymentsBreezSDK(0, 3)
        setBreezPayments(payments)
        setBreezTxsLoading(false)
      }
    } catch (err) {
      console.log("listPaymentsBreezSDK ERROR:", err)
    }
  }

  const mergeTransactions = (breezTxs: Payment[]) => {
    if (!convertMoneyAmount) return

    const ibexTxs: IbexTransaction[] = transactionsEdges.map((edge) => ({
      source: "ibex" as const,
      transaction: edge.node,
    }))
    const breezTransactions = formatBreezPayments({
      payments: breezTxs,
      convertMoneyAmount,
    })
    // Newest first.
    const merged: UnifiedTransaction[] = [...ibexTxs, ...breezTransactions].sort(
      (a, b) => getTransactionTimestamp(b) - getTransactionTimestamp(a),
    )
    if (merged.length > 0) {
      setMergedTransactions(merged.slice(0, 3))
    }
  }

  return {
    transactions: mergedTransactions,
    loading: breezTxsLoading || loadingAuthed,
  }
}
