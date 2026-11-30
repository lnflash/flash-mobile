import React, { useCallback, useEffect, useMemo, useState } from "react"
import { ActivityIndicator, StyleSheet, View } from "react-native"
import { Text } from "@rneui/themed"
import { ApolloClient, type NormalizedCacheObject, useApolloClient } from "@apollo/client"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useWalletsQuery, useHideBalanceQuery } from "@app/graphql/generated"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { PrimaryBtn } from "@app/components/buttons"
import { checkoutTransport, walletReceiver } from "./connected"
import { UsdtReceivePanel } from "./usdt-receive-panel"
import {
  stopUsdtLockScreen,
  updateUsdtLockScreen,
  setUsdtWalletScope,
} from "./usdt-lock-screen"
import type { Receipt } from "./usdt-engine"

export default function UsdtReceiveScreen() {
  const authed = useIsAuthed()
  const { appConfig } = useAppConfig()
  const endpoint = appConfig.galoyInstance.graphqlUri
  const { data, loading, error, refetch } = useWalletsQuery({
    skip: !authed,
    fetchPolicy: "network-only",
  })
  const { data: display } = useHideBalanceQuery()
  const wallet = authed ? getCashWallet(data?.me?.defaultAccount.wallets)?.id : undefined
  const client = useApolloClient() as ApolloClient<NormalizedCacheObject>
  const transport = useMemo(() => checkoutTransport(client), [client])
  const receiver = useMemo(
    () => (wallet ? walletReceiver(wallet, endpoint, transport) : undefined),
    [transport, wallet, endpoint],
  )
  const identity = endpoint + "/" + (wallet ?? "")
  const [support, setSupport] = useState<{
    identity: string
    eligible?: boolean
    error?: boolean
  }>()
  const [attempt, setAttempt] = useState(0)
  const sg = useStyleGuide()
  useEffect(() => {
    let current = true
    if (wallet) {
      setSupport(undefined)
      setUsdtWalletScope(endpoint, wallet)
        .then(() => transport.supported(wallet))
        .then((eligible) => {
          if (current) setSupport({ identity, eligible })
        })
        .catch(() => {
          if (current) setSupport({ identity, error: true })
        })
    }
    return () => {
      current = false
    }
  }, [identity, wallet, endpoint, transport, attempt])
  const follow = useCallback(
    (r: Receipt, h: boolean, ask: boolean) => updateUsdtLockScreen(endpoint, r, h, ask),
    [endpoint],
  )
  const stop = useCallback((r: Receipt) => stopUsdtLockScreen(endpoint, r.id), [endpoint])
  if (receiver && support?.identity === identity && support.eligible) {
    return (
      <UsdtReceivePanel
        key={identity}
        receiver={receiver}
        hideAmount={Boolean(display?.hideBalance)}
        onFollow={follow}
        onStop={stop}
      />
    )
  }
  const checking =
    authed && (loading || (Boolean(wallet) && support?.identity !== identity))
  const failed = Boolean(error) || support?.error
  return (
    <View
      style={[
        layout.center,
        {
          backgroundColor: sg.color.page,
          padding: sg.space.page,
          gap: sg.space.lg,
        },
      ]}
    >
      {checking ? (
        <ActivityIndicator color={sg.color.accent} />
      ) : (
        <Text style={[layout.text, { color: sg.color.text }]}>
          {authed
            ? failed
              ? "Couldn’t check your receiving wallet."
              : "USDT is unavailable for this wallet."
            : "Sign in to receive USDT."}
        </Text>
      )}
      {failed && !checking && (
        <PrimaryBtn
          label="Try again"
          onPress={() => {
            if (wallet) setAttempt((n) => n + 1)
            else refetch().catch(() => {})
          }}
        />
      )}
    </View>
  )
}

const layout = StyleSheet.create({
  center: { flex: 1, justifyContent: "center" },
  text: { textAlign: "center" },
})
