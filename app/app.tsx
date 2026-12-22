// Welcome to the main entry point of the app.
//
// In this file, we'll be kicking off our app

// language related import
import "intl-pluralrules"
import "./i18n/mapping"

// for URL; need a polyfill on react native
import "react-native-url-polyfill/auto"

import "react-native-reanimated"

import "@react-native-firebase/crashlytics"
import { ThemeProvider } from "@rneui/themed"
import "node-libs-react-native/globals" // needed for Buffer?
import * as React from "react"
import ErrorBoundary from "react-native-error-boundary"
import { RootSiblingParent } from "react-native-root-siblings"
import { GaloyToast } from "./components/galoy-toast"
import { PushNotificationComponent } from "./components/push-notification"
import { startDirectoryRefresh } from "./components/map-screen/world-directory"
import { UsdtWalletScope } from "./screens/usdt-receive/usdt-wallet-scope"
import { PaymentFlightWatcher } from "./live-status/flight-watcher"
import { DepositWatcher } from "./live-status/deposit-watcher"
import { ThemedStatusBar } from "./components/themed-status-bar"
import { GaloyClient } from "./graphql/client"
import TypesafeI18n from "./i18n/i18n-react"
import { loadLocale } from "./i18n/load-locale"
import { AppStateWrapper } from "./navigation/app-state"
import {
  NavigationContainerWrapper,
  useAuthenticationContext,
} from "./navigation/navigation-container-wrapper"
import { RootStack } from "./navigation/root-navigator"
import { InviteDeepLinkHandler } from "./screens/invite-friend/InviteDeepLinkHandler"
import theme from "./rne-theme/theme"
import { ErrorScreen } from "./screens/error-screen"
import {
  PersistentStateProvider,
  startLoadingPersistentState,
} from "./store/persistent-state"
import { detectDefaultLocale } from "./utils/locale-detector"
import { ThemeSyncGraphql } from "./utils/theme-sync"
import NostrKeyEnsurer from "./components/nostr-key-ensurer"
import { NetworkErrorComponent } from "./graphql/network-error-component"
import { FeatureFlagContextProvider } from "./config/feature-flags-context"
import "./utils/logs"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { Provider } from "react-redux"
import { persistor, store } from "./store/redux"
import PolyfillCrypto from "react-native-webview-crypto"
import { ActivityIndicatorProvider } from "./contexts/ActivityIndicatorContext"
import { BreezProvider } from "./contexts/BreezContext"
import { ChatContextProvider } from "./screens/chat/chatContext"
import { AppUpdateBoundary } from "./components/app-update/app-update-boundary"
import { NotificationsProvider } from "./components/notification"
import { RootSafeAreaProvider } from "./components/root-safe-area-provider"
import { FlashcardProvider } from "./contexts/Flashcard"
import { useTopUpMinter } from "./hooks/use-card-top-up"
import { DevLinks } from "./components/dev-links"
import { PersistGate } from "redux-persist/integration/react"
import { useEffect } from "react"
import { nostrRuntime } from "./nostr/runtime/NostrRuntime"
import { reportOnDeviceModelCoverage } from "./utils/on-device-model-coverage"
import { AppState } from "react-native"

// English is what every other language falls back to. A language picked in
// settings loads when it is switched to (LanguageSync, graphql/client.tsx).
loadLocale("en")

// Read now, so it is ready when the store below has loaded.
startLoadingPersistentState()

/**
 * Mints a paid Cashu card top-up without the card, while the mint still
 * issues it (ENG-616): see `useTopUpMinter`.
 */
const CardTopUpMinter = () => {
  useTopUpMinter()
  return null
}

// GaloyClient configures network reachability before mounting its children.
// After the unlock: a refresh that is due must not hold up the PIN screen.
const MerchantDirectoryUpdates = () => {
  const { isAppLocked } = useAuthenticationContext()
  useEffect(() => (isAppLocked ? undefined : startDirectoryRefresh()), [isAppLocked])
  return null
}

/**
 * This is the root component of our app.
 */
export const App = () => {
  // Here and not above: Android mounts App again when the phone's language is
  // changed while the app is open.
  const deviceLocale = detectDefaultLocale()
  loadLocale(deviceLocale)

  useEffect(() => {
    nostrRuntime.start()

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") nostrRuntime.onForeground()
      else nostrRuntime.onBackground()
    })

    return () => {
      sub.remove()
      nostrRuntime.stop()
    }
  }, [])

  // Once per install, whatever the assistant's flag: whether this device
  // could run an on-device model, to size Phase 3 (ENG-689).
  useEffect(() => {
    reportOnDeviceModelCoverage()
  }, [])

  return (
    <RootSafeAreaProvider>
      {/* eslint-disable-next-line react-native/no-inline-styles */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <PolyfillCrypto />
        <Provider store={store}>
          <PersistGate loading={null} persistor={persistor}>
            <PersistentStateProvider>
              <ChatContextProvider>
                {/* NIP-29 group chat is mounted per-group by the chat screen, not globally. */}
                <ActivityIndicatorProvider>
                  <TypesafeI18n locale={deviceLocale}>
                    <ThemeProvider theme={theme}>
                      {/* Inside ThemeProvider: the icon tint follows the
                          theme. See ENG-609. */}
                      <ThemedStatusBar />
                      <GaloyClient>
                        <FeatureFlagContextProvider>
                          <ErrorBoundary FallbackComponent={ErrorScreen}>
                            <NavigationContainerWrapper>
                              <RootSiblingParent>
                                <NotificationsProvider>
                                  {/* One version check for the whole tree — the
                                      home-screen banner inside RootStack reads
                                      it too — and the blocking gate, which the
                                      boundary pins as the last sibling of its
                                      own subtree. Note this provider's own
                                      modal is natively hosted and can still
                                      paint above the gate; see the boundary's
                                      docblock. */}
                                  <AppUpdateBoundary>
                                    <AppStateWrapper />
                                    {/* Inside NavigationContainerWrapper on
                                        purpose: it reads isAppLocked so its
                                        prompts wait for the PIN/biometric
                                        gate. */}
                                    <NostrKeyEnsurer />
                                    <PushNotificationComponent />
                                    <MerchantDirectoryUpdates />
                                    <PaymentFlightWatcher />
                                    <DepositWatcher />
                                    <UsdtWalletScope />
                                    <CardTopUpMinter />
                                    <BreezProvider>
                                      {/* Inside NavigationContainerWrapper on
                                          purpose: the scan sheet only gets
                                          Back before React Navigation from
                                          here. See the sheet in
                                          contexts/Flashcard.tsx. */}
                                      <FlashcardProvider>
                                        <>
                                          {/* The dev links: the e2e flows'
                                              simulated card (ENG-634) and
                                              the assistant's switch
                                              (ENG-689, ENG-734). In every
                                              build, with no condition
                                              around it: each link's gate is
                                              inside
                                              (components/dev-links.tsx). */}
                                          <DevLinks />
                                          <InviteDeepLinkHandler>
                                            <RootStack />
                                          </InviteDeepLinkHandler>
                                        </>
                                      </FlashcardProvider>
                                    </BreezProvider>
                                    <GaloyToast />
                                    <NetworkErrorComponent />
                                  </AppUpdateBoundary>
                                </NotificationsProvider>
                              </RootSiblingParent>
                            </NavigationContainerWrapper>
                          </ErrorBoundary>
                          <ThemeSyncGraphql />
                        </FeatureFlagContextProvider>
                      </GaloyClient>
                    </ThemeProvider>
                  </TypesafeI18n>
                </ActivityIndicatorProvider>
              </ChatContextProvider>
            </PersistentStateProvider>
          </PersistGate>
        </Provider>
      </GestureHandlerRootView>
    </RootSafeAreaProvider>
  )
}
