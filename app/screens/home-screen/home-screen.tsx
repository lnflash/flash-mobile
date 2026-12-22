import React, { useCallback, useEffect, useState } from "react"
import { useApolloClient } from "@apollo/client"
import { RefreshControl } from "react-native"

// components
import { AppUpdate } from "@app/components/app-update/app-update"
import { SetDefaultAccountModal } from "@app/components/set-default-account-modal"
import { Screen } from "@app/components/screen"
import { AccountCreateModal, Info } from "@app/components/home-screen"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// sections
import { homeActivityMemory } from "./activity-memory"
import { ActivityFrame } from "./activity-panel"
import { HomeActions } from "./home-actions"
import { HomeActivity } from "./home-activity"
import { HomeBalance } from "./home-balance"
import { HomeHeader } from "./home-header"
import { HomePrompt } from "./home-prompt"

// gql
import {
  TransactionEdge,
  useHomeAuthedQuery,
  useLatestAccountUpgradeRequestQuery,
  useRealtimePriceQuery,
  WalletOverviewScreenDocument,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { getDefaultWallet } from "@app/graphql/wallets-utils"

// hooks
import { useConnectivity } from "@app/hooks"

// store
import { useAppDispatch } from "@app/store/redux"
import { setUserData } from "@app/store/redux/slices/userSlice"
import { usePersistentStateContext } from "@app/store/persistent-state"

/**
 * The home screen, built from the style guide (docs/style-guide.md): every
 * colour, size and surface comes from the theme's style guide and the shared
 * components in app/components/style-guide.
 */
export const HomeScreen: React.FC = () => {
  const sg = useStyleGuide()

  const dispatch = useAppDispatch()
  const { persistentState, updateState } = usePersistentStateContext()

  const [modalVisible, setModalVisible] = useState(false)
  const [refreshTriggered, setRefreshTriggered] = useState(false)
  const [defaultAccountModalVisible, setDefaultAccountModalVisible] = useState(false)

  // queries
  const isAuthed = useIsAuthed()
  const client = useApolloClient()
  // The balance card reads its own query; refreshed with Home's, silently (ENG-488).
  const refetchBalance = useCallback(() => {
    client.refetchQueries({ include: [WalletOverviewScreenDocument] }).catch(() => {})
  }, [client])
  const {
    data: dataAuthed,
    loading: loadingAuthed,
    error,
    refetch: refetchAuthed,
  } = useHomeAuthedQuery({
    skip: !isAuthed,
    // The saved activity and username show at once; the fresh answer follows.
    fetchPolicy: "cache-and-network",
    errorPolicy: "all",
  })
  const { refetch: refetchRealtimePrice } = useRealtimePriceQuery({
    skip: !isAuthed,
    fetchPolicy: "network-only",
    nextFetchPolicy: "cache-and-network", // this enables offline mode use-case
  })
  const { refetch: refetchUpgradeRequest } = useLatestAccountUpgradeRequestQuery({
    skip: !isAuthed,
    fetchPolicy: "cache-and-network",
  })

  const transactions = dataAuthed?.me?.defaultAccount.transactions?.edges || []

  // The saved copy will do here: other screens read the user from the store,
  // also after an offline launch.
  useEffect(() => {
    if (dataAuthed?.me) dispatch(setUserData(dataAuthed.me))
  }, [dataAuthed?.me, dispatch])

  // Not on the saved copy that shows while the request is out, or after it
  // failed to arrive: the default wallet kept on the phone may be newer.
  const hasFreshAnswer = !loadingAuthed && !error?.networkError
  useEffect(() => {
    if (dataAuthed?.me && hasFreshAnswer) saveDefaultWallet()
  }, [dataAuthed?.me, hasFreshAnswer])

  const saveDefaultWallet = () => {
    const defaultWallet = getDefaultWallet(
      dataAuthed?.me?.defaultAccount?.wallets,
      dataAuthed?.me?.defaultAccount?.defaultWalletId,
    )
    if (
      !persistentState.defaultWallet ||
      ((persistentState.defaultWallet.walletCurrency === "USD" ||
        persistentState.defaultWallet.walletCurrency === "USDT") &&
        persistentState.defaultWallet.id !== defaultWallet?.id)
    ) {
      updateState((state) => {
        if (state)
          return {
            ...state,
            defaultWallet,
          }
        return undefined
      })
    }
  }

  const refetch = useCallback(() => {
    if (isAuthed) {
      refetchRealtimePrice()
      refetchAuthed()
      refetchBalance()
      refetchUpgradeRequest()
      setRefreshTriggered(true)
      setTimeout(() => setRefreshTriggered(false), 1000)
    }
  }, [
    isAuthed,
    refetchAuthed,
    refetchBalance,
    refetchRealtimePrice,
    refetchUpgradeRequest,
  ])

  // When connectivity returns after an offline period, refresh silently so
  // balances and transactions recover without the user pulling to refresh.
  // These fire on the reconnect edge where the network can still be shaky —
  // a failed silent refresh must stay silent (no unhandled rejection); the
  // next pulse or a manual pull-to-refresh retries it.
  const { justReconnected } = useConnectivity()
  useEffect(() => {
    if (justReconnected && isAuthed) {
      refetchRealtimePrice().catch(() => {})
      refetchAuthed().catch(() => {})
      refetchBalance()
    }
  }, [justReconnected, isAuthed, refetchAuthed, refetchBalance, refetchRealtimePrice])

  const renderRefreshControl = () => (
    <RefreshControl
      refreshing={refreshTriggered}
      onRefresh={refetch}
      colors={[sg.color.accent]} // Android refresh indicator colors
      tintColor={sg.color.accent} // iOS refresh indicator color
    />
  )

  return (
    <Screen backgroundColor={sg.color.page}>
      <HomeHeader username={dataAuthed?.me?.username} />
      <ActivityFrame
        refreshControl={renderRefreshControl()}
        memory={homeActivityMemory}
        hero={<HomeBalance />}
        actions={
          <HomeActions
            setModalVisible={setModalVisible}
            setDefaultAccountModalVisible={setDefaultAccountModalVisible}
          />
        }
        activity={(dock) => (
          <HomeActivity
            refreshTriggered={refreshTriggered}
            loadingAuthed={loadingAuthed}
            transactionsEdges={transactions as TransactionEdge[]}
            {...dock}
          />
        )}
      >
        <HomePrompt />
        <Info refreshTriggered={refreshTriggered} error={error} />
        <AppUpdate />
      </ActivityFrame>
      <SetDefaultAccountModal
        isVisible={defaultAccountModalVisible}
        toggleModal={() => setDefaultAccountModalVisible(!defaultAccountModalVisible)}
      />
      <AccountCreateModal modalVisible={modalVisible} setModalVisible={setModalVisible} />
    </Screen>
  )
}
