import React from "react"
import { ActivityIndicator } from "react-native"
import moment from "moment"
import { PaymentStatus, PaymentType } from "@breeztech/breez-sdk-spark-react-native"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { ActivityCard, ActivityRow, SgIconName } from "@app/components/style-guide"
import { TransactionEdge, useHideBalanceQuery } from "@app/graphql/generated"
import { useDisplayCurrency } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { toBtcMoneyAmount, toWalletAmount } from "@app/types/amounts"
import {
  getTransactionId,
  getTransactionMemo,
  getTransactionTimestamp,
  isBreezTransaction,
  isIbexTransaction,
  UnifiedTransaction,
} from "@app/types/transactions"

import { useRecentActivity } from "./use-recent-activity"

type Props = {
  loadingAuthed: boolean
  transactionsEdges: TransactionEdge[]
  refreshTriggered: boolean
}

/** A row's time: the clock time today, the day and month before. */
export const activityTime = (
  timestamp: number,
  now: moment.Moment = moment(),
): string => {
  const at = moment.unix(timestamp)
  return at.isSame(now, "day") ? at.format("H:mm") : at.format("DD/MM")
}

/** Who the payment was with, if the ledger names them. */
const counterparty = (tx: UnifiedTransaction): string | undefined => {
  if (!isIbexTransaction(tx)) return undefined
  const { settlementVia, initiationVia } = tx.transaction
  if (settlementVia.__typename === "SettlementViaIntraLedger") {
    return settlementVia.counterPartyUsername ?? undefined
  }
  if (initiationVia.__typename === "InitiationViaIntraLedger") {
    return initiationVia.counterPartyUsername ?? undefined
  }
  return undefined
}

/** The row's symbol: a person for a Flash user, the bolt for Lightning, a chain for on-chain. */
const activityIcon = (tx: UnifiedTransaction): SgIconName => {
  if (isBreezTransaction(tx)) return "bolt"
  const via = tx.transaction.settlementVia.__typename
  if (via === "SettlementViaLn") return "bolt"
  if (via === "SettlementViaOnChain") return "chain"
  return "person"
}

/**
 * The recent activity card: the three latest payments, and a way to all of
 * them. While none has loaded yet it shows the loading indicator, as before.
 */
export const HomeActivity: React.FC<Props> = (props) => {
  const sg = useStyleGuide()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { LL } = useI18nContext()
  const { persistentState } = usePersistentStateContext()
  const { moneyAmountToDisplayCurrencyString } = useDisplayCurrency()
  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()
  const { transactions, loading } = useRecentActivity(props)

  if (transactions.length === 0) {
    return <ActivityIndicator animating={loading} size="large" color={sg.color.accent} />
  }

  const seeAll = () =>
    navigation.navigate(
      persistentState.isAdvanceMode ? "TransactionHistoryTabs" : "USDTransactionHistory",
    )

  return (
    <ActivityCard
      title={LL.HomeScreen.recentActivity()}
      seeAllLabel={LL.HomeScreen.seeAllActivity()}
      onSeeAll={seeAll}
      testID="home-activity"
    >
      {transactions.map((tx) => {
        const incoming = isBreezTransaction(tx)
          ? tx.payment.paymentType === PaymentType.Receive
          : tx.transaction.direction === "RECEIVE"
        const pending = isBreezTransaction(tx)
          ? tx.payment.status === PaymentStatus.Pending
          : tx.transaction.status === "PENDING"
        const moneyAmount = isBreezTransaction(tx)
          ? toBtcMoneyAmount(Number(tx.payment.amount))
          : toWalletAmount({
              amount: Math.abs(tx.transaction.settlementAmount),
              currency: tx.transaction.settlementCurrency,
            })
        const title =
          counterparty(tx) ||
          getTransactionMemo(tx) ||
          (incoming ? LL.HomeScreen.received() : LL.HomeScreen.sent())
        const open = () =>
          isIbexTransaction(tx)
            ? navigation.navigate("transactionDetail", { tx: tx.transaction })
            : navigation.navigate("breezTransactionDetail", { payment: tx.payment })
        return (
          <ActivityRow
            key={getTransactionId(tx)}
            icon={activityIcon(tx)}
            direction={incoming ? "in" : "out"}
            title={title}
            subtitle={
              pending
                ? LL.HomeScreen.pending()
                : activityTime(getTransactionTimestamp(tx))
            }
            amount={moneyAmountToDisplayCurrencyString({ moneyAmount }) ?? ""}
            hidden={hideBalance}
            onPress={open}
            testID={`home-activity-${getTransactionId(tx)}`}
          />
        )
      })}
    </ActivityCard>
  )
}

