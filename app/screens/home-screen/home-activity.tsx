import React from "react"
import { ActivityIndicator } from "react-native"
import moment from "moment"
import { PaymentStatus } from "@breeztech/breez-sdk-spark-react-native"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { ActivityRow } from "@app/components/style-guide"
import { TransactionEdge, useHideBalanceQuery } from "@app/graphql/generated"
import { useDisplayCurrency } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { toBtcMoneyAmount, toWalletAmount } from "@app/types/amounts"
import {
  getFlashCounterpartyUsername,
  getTransactionId,
  getTransactionRoute,
  isReceiveTransaction,
  getTransactionMemo,
  getTransactionTimestamp,
  isBreezTransaction,
  isIbexTransaction,
} from "@app/types/transactions"

import { ActivityMemory, ActivityPanel, ActivityRooms } from "./activity-panel"
import { useRecentActivity } from "./use-recent-activity"

type Props = ActivityRooms & {
  loadingAuthed: boolean
  transactionsEdges: TransactionEdge[]
  refreshTriggered: boolean
}

/**
 * Whether the panel is open. It starts closed each time the app starts and
 * keeps the user's choice for the rest of the run, across visits to Home.
 */
export const homeActivityMemory: ActivityMemory = { open: false }

/** A row's time: the clock time today, the day and month before. */
export const activityTime = (
  timestamp: number,
  now: moment.Moment = moment(),
): string => {
  const at = moment.unix(timestamp)
  return at.isSame(now, "day") ? at.format("H:mm") : at.format("DD/MM")
}

/**
 * The recent activity panel docked at the bottom of Home: the three latest
 * payments, and a way to all of them. While none has loaded yet it shows the
 * loading indicator in its place, as before.
 */
export const HomeActivity: React.FC<Props> = (props) => {
  const sg = useStyleGuide()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { LL } = useI18nContext()
  const { persistentState } = usePersistentStateContext()
  const { moneyAmountToDisplayCurrencyString } = useDisplayCurrency()
  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()
  const { loadingAuthed, transactionsEdges, refreshTriggered, room, fallbackRoom } = props
  const { transactions, loading } = useRecentActivity({
    loadingAuthed,
    transactionsEdges,
    refreshTriggered,
  })

  if (transactions.length === 0) {
    return <ActivityIndicator animating={loading} size="large" color={sg.color.accent} />
  }

  const seeAll = () =>
    navigation.navigate(
      persistentState.isAdvanceMode ? "TransactionHistoryTabs" : "USDTransactionHistory",
    )

  const rows = transactions.map((tx) => ({
    key: getTransactionId(tx),
    render: (guard: (act: () => void) => () => void) => {
      const incoming = isReceiveTransaction(tx)
      const pending = isBreezTransaction(tx)
        ? tx.payment.status === PaymentStatus.Pending
        : tx.transaction.status === "PENDING"
      const moneyAmount = isBreezTransaction(tx)
        ? toBtcMoneyAmount(Number(tx.payment.amount))
        : toWalletAmount({
            amount: Math.abs(tx.transaction.settlementAmount),
            currency: tx.transaction.settlementCurrency,
          })
      const username = isIbexTransaction(tx)
        ? getFlashCounterpartyUsername(tx.transaction)
        : undefined
      const flashTitle = username
        ? incoming
          ? LL.HomeScreen.receivedFrom({ username })
          : LL.HomeScreen.sentTo({ username })
        : undefined
      const title =
        flashTitle ||
        getTransactionMemo(tx) ||
        (incoming ? LL.HomeScreen.received() : LL.HomeScreen.sent())
      const open = () =>
        isIbexTransaction(tx)
          ? navigation.navigate("transactionDetail", { tx: tx.transaction })
          : navigation.navigate("breezTransactionDetail", { payment: tx.payment })
      return (
        <ActivityRow
          route={getTransactionRoute(tx)}
          direction={incoming ? "in" : "out"}
          title={title}
          subtitle={
            pending ? LL.HomeScreen.pending() : activityTime(getTransactionTimestamp(tx))
          }
          amount={moneyAmountToDisplayCurrencyString({ moneyAmount }) ?? ""}
          hidden={hideBalance}
          onPress={guard(open)}
          testID={`home-activity-${getTransactionId(tx)}`}
        />
      )
    },
  }))

  return (
    <ActivityPanel
      title={LL.HomeScreen.recentActivity()}
      seeAllLabel={LL.HomeScreen.seeAllActivity()}
      onSeeAll={seeAll}
      rows={rows}
      memory={homeActivityMemory}
      room={room}
      fallbackRoom={fallbackRoom}
      testID="home-activity"
    />
  )
}
