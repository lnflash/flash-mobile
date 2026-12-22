import React, { createContext, useEffect, useMemo, useRef, useState } from "react"
import {
  useAccountUpdateDefaultWalletIdMutation,
  useSetDefaultWalletScreenQuery,
  useUpdateExternalWalletMutation,
  WalletCurrency,
} from "@app/graphql/generated"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { usePersistentStateContext, useSavedBalances } from "@app/store/persistent-state"
import { Alert, Platform } from "react-native"
import { v4 as uuidv4 } from "uuid"
import {
  initializeBreezSDK,
  markBreezSDKSwitchedOff,
  markBreezSDKSwitchedOn,
  registerLightningAddress,
  getLightningAddress,
} from "@app/utils/breez-sdk"
import { readBreezWallet } from "@app/payments/btc-rail"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useStableCallback } from "@app/hooks/use-stable-callback"
import { useAddressScreenQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import {
  selectUsdtBalance,
  type UnverifiedSparkUsdtWallet,
} from "@app/utils/breez-sdk/token-balances"

export type BtcWallet = {
  id: string
  walletCurrency: WalletCurrency
  balance: number
  isExternal: boolean
}

/**
 * Exported and consumed directly by `useBreez()`. Do not re-declare this shape
 * at the hook: a hand-copied duplicate silently erases every field it forgets,
 * which is how `sparkUsdtWallet` shipped provided-but-unreachable.
 */
export interface BreezInterface {
  refreshBreez: () => void
  retryExternalWalletRegistration: () => Promise<void>
  loading: boolean
  externalWalletLoading: boolean
  externalWalletError?: string
  btcWallet: BtcWallet
  /**
   * USDT held as a token on Spark — self-custodial, and a different thing from
   * the account's custodial `WalletCurrency.Usdt` wallet on the Flash backend.
   * Deliberately kept out of the `WalletCurrency` vocabulary so nothing can
   * find it with a `walletCurrency === "USDT"` lookup and spend or display the
   * wrong balance. `undefined` means no such token is held (ENG-473).
   */
  sparkUsdtWallet?: UnverifiedSparkUsdtWallet
}

export const BreezContext = createContext<BreezInterface>({
  refreshBreez: () => {},
  retryExternalWalletRegistration: async () => {},
  loading: false,
  externalWalletLoading: false,
  externalWalletError: undefined,
  btcWallet: {
    id: "",
    walletCurrency: "BTC",
    balance: 0,
    isExternal: true,
  },
  sparkUsdtWallet: undefined,
})

type Props = {
  children: React.ReactNode
}

export const BreezProvider = ({ children }: Props) => {
  const { persistentState, updateState } = usePersistentStateContext()
  const { breezBalance } = useSavedBalances()
  const { appConfig } = useAppConfig()
  const isAuthed = useIsAuthed()
  const { data: meData } = useAddressScreenQuery({
    fetchPolicy: "cache-first",
    skip: !isAuthed,
  })
  const [updateExternalWallet] = useUpdateExternalWalletMutation()
  const [updateDefaultWalletId] = useAccountUpdateDefaultWalletIdMutation()
  const { data: defaultWalletData } = useSetDefaultWalletScreenQuery({
    fetchPolicy: "cache-first",
    skip: !isAuthed,
  })
  const resettingDefaultRef = useRef(false)

  // The server pays Lightning address payments into the stored default
  // account, which can be the Bitcoin account, but that account is hidden
  // while it is off. The server always reports Cash as the default, so the
  // app can't see a stored Bitcoin choice: while the Bitcoin account is off,
  // it sets Cash once, and again after each Bitcoin choice.
  useEffect(() => {
    if (persistentState.isAdvanceMode || persistentState.serverDefaultIsCash) return
    const cash = getCashWallet(defaultWalletData?.me?.defaultAccount?.wallets)
    if (!cash?.id || resettingDefaultRef.current) return
    resettingDefaultRef.current = true
    updateDefaultWalletId({ variables: { input: { walletId: cash.id } } })
      .then(({ data }) => {
        const saved = data?.accountUpdateDefaultWalletId
        if (!saved?.account || saved.errors.length) return
        updateState((state) =>
          state ? { ...state, serverDefaultIsCash: true } : undefined,
        )
      })
      .catch((err) => console.warn("Could not reset the default account to Cash:", err))
      .finally(() => {
        resettingDefaultRef.current = false
      })
  }, [
    persistentState.isAdvanceMode,
    persistentState.serverDefaultIsCash,
    defaultWalletData,
  ])

  const [loading, setLoading] = useState(false)
  const [btcWallet, setBtcWallet] = useState<BtcWallet>({
    id: "",
    walletCurrency: "BTC",
    balance: breezBalance || 0,
    isExternal: true,
  })
  // In-memory only: unlike breezBalance this is not mirrored into persistent
  // state, so it is absent until the first getInfo() rather than showing a
  // stale figure on cold start. Persisting it means a bigint-safe
  // persistent-state schema change, which is its own PR.
  const [sparkUsdtWallet, setSparkUsdtWallet] = useState<
    UnverifiedSparkUsdtWallet | undefined
  >()
  const initializingRef = useRef(false)
  const updatingBalanceRef = useRef(false)
  const registeringExternalWalletRef = useRef(false)
  const [externalWalletLoading, setExternalWalletLoading] = useState(false)
  const [externalWalletError, setExternalWalletError] = useState<string | undefined>()
  const [breezReady, setBreezReady] = useState(false)

  useEffect(() => {
    if (Platform.OS === "ios" && Number(Platform.Version) < 13) {
      updateState((state: any) => {
        if (state)
          return {
            ...state,
            isAdvanceMode: false,
          }
        return undefined
      })
    } else {
      if (persistentState.isAdvanceMode) {
        getBreezInfo()
      } else {
        // The user switched the BTC wallet off. Nothing stops the SDK, and a
        // start may still be retrying, so the BTC rail's reads go by this
        // switch: they answer `disabled` from now on, as the screens hide the
        // wallet, and a start that gives up later reads as off (ENG-687).
        markBreezSDKSwitchedOff()
        setBtcWallet({
          id: "",
          walletCurrency: "BTC",
          balance: 0,
          isExternal: true,
        })
        setSparkUsdtWallet(undefined)
        setExternalWalletError(undefined)
      }
    }
  }, [persistentState.isAdvanceMode])

  const updateBalance = async () => {
    if (updatingBalanceRef.current) return
    updatingBalanceRef.current = true
    try {
      // One BTC balance source (ENG-687): the balance is read and converted
      // by the same function as breezBtcRail.getBalanceSats, so the home
      // screen and the assistant cannot report different sats for one answer
      // from the SDK. No sync timeout: the provider waits for the synced read
      // however long it takes, as it always has.
      const wallet = await readBreezWallet()
      // The SDK stopped, or never started, between the caller's check and
      // this read: there is no figure, so keep the last one rather than
      // writing a zero over it.
      if (wallet.state !== "ok") return
      const { sats, info: walletInfo } = wallet
      setBtcWallet((prev) => (prev.balance === sats ? prev : { ...prev, balance: sats }))
      updateState((state: any) => {
        if (state)
          return {
            ...state,
            breezBalance: sats,
          }
        return undefined
      })
      // Same round-trip as the sat balance, so it refreshes on the same cadence
      // at no extra call — but LAST, and caught.
      //
      // This runs inside a try/finally with no catch: a throw here would
      // reject updateBalance(), which on the init path lands in getBreezInfo's
      // catch and leaves `loading` true for the whole session with the
      // Lightning-address registration skipped, and on refresh is an uncaught
      // rejection on every pull-to-refresh. An additive, best-effort,
      // not-yet-consumed balance must never be able to take the sat wallet
      // down with it.
      try {
        setSparkUsdtWallet(selectUsdtBalance(walletInfo.tokenBalances))
      } catch (err) {
        console.warn("[breez] USDT selection failed", err)
        setSparkUsdtWallet(undefined)
      }
    } finally {
      updatingBalanceRef.current = false
    }
  }

  const updateExternalWalletLnurlp = async (lnurlp: string) => {
    const externalWalletRes = await updateExternalWallet({
      variables: { input: { lnurlp } },
    })
    console.log("Update External Wallet Response: ", externalWalletRes)
    const errors = externalWalletRes.data?.updateExternalWallet.errors
    if (errors?.length) {
      throw new Error(errors.map((error) => error.message).join(", "))
    }

    const walletId = externalWalletRes.data?.updateExternalWallet.walletId
    if (walletId) {
      setBtcWallet((prev) => ({
        ...prev,
        id: walletId,
      }))
    }

    return walletId
  }

  const ensureLightningAddress = async () => {
    const username = meData?.me?.username
    if (registeringExternalWalletRef.current || btcWallet.id) return
    if (!username) return

    registeringExternalWalletRef.current = true
    setExternalWalletLoading(true)
    setExternalWalletError(undefined)

    try {
      const existing = await getLightningAddress()
      console.log("BREEZ LIGHTNING ADDRESS: ", existing)

      if (existing) {
        const walletId = await updateExternalWalletLnurlp(existing.lnurl.bech32)
        if (!walletId) {
          throw new Error("External wallet registration returned no wallet id")
        }
        return
      }

      // Register with username as the Lightning address
      const lightningAddress = username + uuidv4()
      const res = await registerLightningAddress(
        lightningAddress,
        `Pay to ${username}@${appConfig.galoyInstance.lnAddressHostname}`,
      )
      console.log("BREEZ LIGHTNING ADDRESS RES: ", res)

      if (res) {
        const walletId = await updateExternalWalletLnurlp(res.lnurl.bech32)
        if (!walletId) {
          throw new Error("External wallet registration returned no wallet id")
        }
        return
      }

      throw new Error("Breez lightning address registration returned no address")
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setExternalWalletError(message)
      console.warn("Failed to register Lightning address:", message)
    } finally {
      setExternalWalletLoading(false)
      registeringExternalWalletRef.current = false
    }
  }

  useEffect(() => {
    if (Platform.OS === "ios" && Number(Platform.Version) < 13) return
    if (!persistentState.isAdvanceMode) return
    if (!breezReady) return
    if (!meData?.me?.username) return
    if (btcWallet.id) return

    ensureLightningAddress()
  }, [persistentState.isAdvanceMode, breezReady, meData?.me?.username, btcWallet.id])

  const getBreezInfo = async () => {
    // Switched on before anything starts the SDK, so the rail reads it again.
    // Ahead of the in-flight check: advance mode turned off and on while a
    // start is still connecting must switch the wallet back on too (ENG-687).
    markBreezSDKSwitchedOn()
    if (initializingRef.current) return
    initializingRef.current = true
    try {
      setLoading(true)
      await initializeBreezSDK()
      setBreezReady(true)
      await updateBalance()
      setLoading(false)

      // Register Lightning address
      await ensureLightningAddress()
    } catch (err: any) {
      Alert.alert("BTC wallet initialization failed", err.toString())
    } finally {
      initializingRef.current = false
    }
  }

  const refreshBreez = async () => {
    if (persistentState.isAdvanceMode) {
      await updateBalance()
    }
  }

  const stableRefresh = useStableCallback(refreshBreez)
  const stableRetry = useStableCallback(ensureLightningAddress)
  const value = useMemo(
    () => ({
      btcWallet,
      sparkUsdtWallet,
      loading,
      externalWalletLoading,
      externalWalletError,
      refreshBreez: stableRefresh,
      retryExternalWalletRegistration: stableRetry,
    }),
    [
      btcWallet,
      sparkUsdtWallet,
      loading,
      externalWalletLoading,
      externalWalletError,
      stableRefresh,
      stableRetry,
    ],
  )

  return <BreezContext.Provider value={value}>{children}</BreezContext.Provider>
}
