import { useApolloClient } from "@apollo/client"
import {
  HomeAuthedDocument,
  NostrKeyCheckDocument,
  WalletOverviewScreenDocument,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { logEnterBackground, logEnterForeground } from "@app/utils/analytics"
import React, { useCallback, useEffect } from "react"
import { AppState, AppStateStatus } from "react-native"

export const AppStateWrapper: React.FC = () => {
  const isAuthed = useIsAuthed()
  const appState = React.useRef(AppState.currentState)
  const client = useApolloClient()

  const handleAppStateChange = useCallback(
    async (nextAppState: AppStateStatus) => {
      // Only background -> active is a return to the foreground. On iOS, React
      // Native reports leaving as active -> inactive -> background and coming
      // back as background -> active; inactive -> active is Control Center, a
      // notification or a system prompt closing, so it is left out (ENG-488).
      if (appState.current.match(/background/) && nextAppState === "active") {
        // Home's balance comes from the WalletOverviewScreen query, so it is
        // refetched by name rather than through the HomeAuthed wallets it
        // shares. A failed refetch leaves the cache, and the screen, as it was.
        // The chat key check is here for a launch that had no signal: it runs
        // once per account, on the first answer.
        if (isAuthed) {
          client
            .refetchQueries({
              include: [
                HomeAuthedDocument,
                WalletOverviewScreenDocument,
                NostrKeyCheckDocument,
              ],
            })
            .catch((err: unknown) => {
              console.warn("Foreground refetch failed", err)
            })
        }

        console.info("App has come to the foreground!")
        logEnterForeground()
      }

      if (appState.current.match(/active/) && nextAppState === "background") {
        logEnterBackground()
      }

      appState.current = nextAppState
    },
    [client, isAuthed],
  )

  useEffect(() => {
    const subscription = AppState.addEventListener("change", handleAppStateChange)
    return () => subscription.remove()
  }, [handleAppStateChange])

  return <></>
}
