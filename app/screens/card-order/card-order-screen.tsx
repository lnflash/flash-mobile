import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { ActivityIndicator, BackHandler, Linking, Platform, View } from "react-native"
import { useFocusEffect } from "@react-navigation/native"
import { StackScreenProps } from "@react-navigation/stack"
import { HeaderBackButton } from "@react-navigation/elements"
import { Text, makeStyles, useTheme } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { WebView, WebViewMessageEvent } from "react-native-webview"

import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import {
  INJECT_BACK,
  INJECT_POLL,
  buildCardOrderUrl,
  parseCardOrderMessage,
  routeNavigation,
} from "./card-order-bridge"
import { readStagingLogin, StagingLogin } from "./staging-login"
import { applyPaidReturn, useCardOrderPay } from "./use-card-order-pay"

type Props = StackScreenProps<RootStackParamList, "CardOrder">

const CardOrderScreen: React.FC<Props> = ({ navigation, route }) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { theme } = useTheme()
  const { colors } = theme
  const themeMode = theme.mode
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  const { appConfig } = useAppConfig()
  const stagingInstance = appConfig.galoyInstance.id !== "Main"
  const webViewRef = useRef<WebView>(null)
  const isNavigating = useRef(false)
  // Set by the page's "paid" message. The app's own paid mark comes from the
  // send flow's return (see applyPaidReturn), not from the page.
  const paidRef = useRef<string | null>(null)

  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(false)
  const [canGoBack, setCanGoBack] = useState(false)
  const [orderId, setOrderId] = useState<string | undefined>(undefined)
  const [pageUrl, setPageUrl] = useState<string>(() =>
    buildCardOrderUrl({ theme: themeMode }),
  )
  const [reloadKey, setReloadKey] = useState(0)
  const [stagingLogin, setStagingLogin] = useState<StagingLogin | undefined>(undefined)
  const [stagingLoginRead, setStagingLoginRead] = useState(!stagingInstance)

  // Staging is behind basic auth; Main is not and never touches the Keychain.
  // The WebView waits for the read so it starts with the credential or none.
  useEffect(() => {
    if (!stagingInstance) return undefined
    let cancelled = false
    const read = async () => {
      const login = await readStagingLogin().catch(() => undefined)
      if (cancelled) return
      setStagingLogin(login)
      setStagingLoginRead(true)
    }
    read()
    return () => {
      cancelled = true
    }
  }, [stagingInstance])

  const safeGoBack = useCallback(() => {
    if (isNavigating.current) return
    isNavigating.current = true
    navigation.goBack()
  }, [navigation])

  // "Pay" hands the invoice to the app's own send flow; nothing is paid here.
  const { onPay, markPaid } = useCardOrderPay(navigation)

  // Back from a payment: Done on the success screen navigated here with
  // { paid: true }. The page stays as it was and is asked to check the order.
  const paidParam = route.params?.paid
  useEffect(() => {
    applyPaidReturn({
      paid: paidParam,
      markPaid,
      clearParam: () => navigation.setParams({ paid: undefined }),
      poll: () => webViewRef.current?.injectJavaScript(INJECT_POLL),
    })
  }, [paidParam, markPaid, navigation])

  const handleRoute = useCallback(
    (url: string, isTopFrame: boolean): boolean => {
      const route = routeNavigation(url, isTopFrame)
      switch (route.kind) {
        case "load":
          return true
        case "external":
          Linking.openURL(route.url)
          return false
        case "pay":
          onPay(route.invoice)
          return false
        case "block":
          return false
        default:
          return false
      }
    },
    [onPay],
  )

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const { url, data } = event.nativeEvent
      const message = parseCardOrderMessage(url, data)
      if (!message) return
      switch (message.type) {
        case "nav":
          setCanGoBack(message.canGoBack)
          break
        case "order":
          setOrderId(message.orderId)
          break
        case "pay":
          onPay(message.invoice)
          break
        case "paid":
          paidRef.current = message.orderId
          break
        case "close":
          safeGoBack()
          break
      }
    },
    [onPay, safeGoBack],
  )

  const onBack = useCallback(() => {
    if (canGoBack) {
      webViewRef.current?.injectJavaScript(INJECT_BACK)
    } else {
      safeGoBack()
    }
  }, [canGoBack, safeGoBack])

  useLayoutEffect(() => {
    navigation.setOptions({
      gestureEnabled: !canGoBack,
      headerLeft: () => <HeaderBackButton onPress={onBack} />,
    })
  }, [navigation, canGoBack, onBack])

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return undefined
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        onBack()
        return true
      })
      return () => subscription.remove()
    }, [onBack]),
  )

  const handleRetry = useCallback(() => {
    setError(false)
    setIsLoading(true)
    setPageUrl(buildCardOrderUrl({ theme: themeMode, orderId }))
    setReloadKey((key) => key + 1)
  }, [themeMode, orderId])

  if (error) {
    return (
      <Screen backgroundColor={sg.color.page}>
        <View style={styles.centerContainer}>
          <Surface
            look={sg.list.surface}
            style={styles.notice}
            contentStyle={styles.noticeContent}
          >
            <Text type="h2" style={[styles.errorText, { color: colors.error }]}>
              {LL.CardOrderScreen.error()}
            </Text>
          </Surface>
          <PrimaryBtn
            label={LL.CardOrderScreen.retry()}
            onPress={handleRetry}
            btnStyle={styles.retryButton}
          />
        </View>
      </Screen>
    )
  }

  return (
    <Screen backgroundColor={sg.color.page}>
      <View style={[styles.container, { paddingBottom: insets.bottom }]}>
        {(isLoading || !stagingLoginRead) && (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={sg.color.textMuted} />
            <Text type="p1" style={styles.loadingText}>
              {LL.CardOrderScreen.loading()}
            </Text>
          </View>
        )}
        {stagingLoginRead && (
          <WebView
            key={reloadKey}
            ref={webViewRef}
            source={{ uri: pageUrl }}
            basicAuthCredential={stagingLogin}
            originWhitelist={["https://*"]}
            onShouldStartLoadWithRequest={({ url, isTopFrame }) =>
              handleRoute(url, isTopFrame ?? true)
            }
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            onOpenWindow={({ nativeEvent }) => {
              handleRoute(nativeEvent.targetUrl, true)
            }}
            javaScriptEnabled
            domStorageEnabled
            allowFileAccess={false}
            allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never"
            allowsBackForwardNavigationGestures={false}
            allowsLinkPreview={false}
            injectedJavaScriptForMainFrameOnly
            webviewDebuggingEnabled={__DEV__}
            startInLoadingState
            onLoadEnd={() => {
              setIsLoading(false)
              setError(false)
            }}
            onError={() => {
              setIsLoading(false)
              setError(true)
            }}
            onHttpError={({ nativeEvent }) => {
              if (nativeEvent.statusCode >= 400) {
                setIsLoading(false)
                setError(true)
              }
            }}
            onMessage={handleMessage}
            style={styles.webView}
          />
        )}
      </View>
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)
  return {
    container: { flex: 1, backgroundColor: sg.color.page },
    centerContainer: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: sg.space.page,
    },
    notice: { alignSelf: "stretch" },
    noticeContent: {
      alignItems: "center",
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.page + sg.space.xs,
    },
    loadingContainer: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: sg.color.page,
      zIndex: 1,
    },
    loadingText: {
      marginTop: sg.space.xl,
      textAlign: "center",
      color: sg.color.textMuted,
    },
    errorText: { textAlign: "center", fontFamily: sg.font.bold },
    retryButton: { marginTop: sg.space.page + sg.space.xs },
    webView: { flex: 1 },
  }
})

export { CardOrderScreen }
export default CardOrderScreen
