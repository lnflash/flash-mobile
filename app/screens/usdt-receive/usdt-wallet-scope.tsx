import { useEffect, useRef } from "react"
import {
  useApolloClient,
  type ApolloClient,
  type NormalizedCacheObject,
} from "@apollo/client"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useWalletsQuery, useHideBalanceQuery } from "@app/graphql/generated"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { checkoutTransport, walletReceiver } from "./connected"
import {
  setUsdtWalletScope,
  stopAllUsdtLockScreens,
  updateUsdtLockScreen,
} from "./usdt-lock-screen"

/** Account/privacy changes also apply when the Receive screen is closed. */
export function UsdtWalletScope() {
  const { appConfig } = useAppConfig()
  const endpoint = appConfig.galoyInstance.graphqlUri
  const isAuthed = useIsAuthed()
  const { data } = useWalletsQuery({ skip: !isAuthed, fetchPolicy: "cache-only" })
  const wallet = isAuthed
    ? getCashWallet(data?.me?.defaultAccount.wallets)?.id
    : undefined
  const { data: display } = useHideBalanceQuery()
  const hidden = display?.hideBalance
  const priorEndpoint = useRef(endpoint)
  const priorPrivacy = useRef(hidden)
  const client = useApolloClient() as ApolloClient<NormalizedCacheObject>
  useEffect(() => {
    if (priorEndpoint.current !== endpoint) {
      priorEndpoint.current = endpoint
      stopAllUsdtLockScreens().catch(() => undefined)
    }
    if (wallet) setUsdtWalletScope(endpoint, wallet).catch(() => undefined)
  }, [endpoint, wallet])
  useEffect(() => {
    const changed = priorPrivacy.current !== undefined && priorPrivacy.current !== hidden
    priorPrivacy.current = hidden
    if (!changed || hidden === undefined || !wallet) return undefined
    let current = true
    walletReceiver(wallet, endpoint, checkoutTransport(client))
      .restore()
      .then((entry) => {
        if (current && entry?.following && entry.receipt)
          return updateUsdtLockScreen(endpoint, entry.receipt, hidden)
        return undefined
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [wallet, endpoint, client, hidden])
  return null
}
