import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  View,
} from "react-native"
import { useFocusEffect } from "@react-navigation/native"
import { StackScreenProps } from "@react-navigation/stack"
import { HeaderBackButton, HeaderBackButtonProps } from "@react-navigation/elements"
import { Text, makeStyles, useTheme } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { WebView, WebViewMessageEvent, WebViewNavigation } from "react-native-webview"
import * as RNLocalize from "react-native-localize"

import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide"
import { useAuthQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAppConfig } from "@app/hooks/use-app-config"
import { Animated, useKeyboardPaddingStyle } from "@app/hooks/use-keyboard-padding"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import {
  INJECT_BACK,
  INJECT_POLL,
  buildCardOrderUrl,
  cardOrderRoutingProps,
  isAllowedPageUrl,
  isOrderPageUrl,
  parseCardOrderMessage,
} from "./card-order-bridge"
import { cardOrderPrefill, prefillScript } from "./card-order-checks"
import { readSavedOrders, saveOrder } from "./card-order-history"
import { readStagingLogin, StagingLogin } from "./staging-login"
import { applyPaymentReturn, useCardOrderPay } from "./use-card-order-pay"

type Props = StackScreenProps<RootStackParamList, "CardOrder">

// How long Back waits for the page to answer fcEmbed.back() with a "nav"
// message before it leaves the screen instead.
export const BACK_ANSWER_MS = 600

const CardOrderScreen: React.FC<Props> = ({ navigation, route }) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { theme } = useTheme()
  const { colors } = theme
  const themeMode = theme.mode
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  // Android keyboard avoidance; Screen already pads insets.bottom.
  const keyboardPaddingStyle = useKeyboardPaddingStyle(insets.bottom)
  const { appConfig } = useAppConfig()
  const stagingInstance = appConfig.galoyInstance.id !== "Main"
  const webViewRef = useRef<WebView>(null)
  const isNavigating = useRef(false)
  // The WebView's own address, from its navigation events (load start and
  // end). A message counts only while this is the order page: on Android the
  // message itself carries only its sender's origin (parseCardOrderMessage).
  const currentUrl = useRef<string | null>(null)
  // Set by a failed load (onError, onHttpError); cleared only by Try again.
  // The library calls onLoadEnd right after onError for the same failure.
  const loadFailed = useRef(false)
  // Set when the WebView was sent back to the order page after it showed an
  // address the routing rule refuses; cleared when the order page has loaded.
  const resetPending = useRef(false)
  // Running while Back waits for the page's "nav" answer.
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(false)
  const [canGoBack, setCanGoBack] = useState(false)
  // Opened from My card orders: that order's status page instead of the start page.
  const statusOrderId = route.params?.orderId
  const [orderId, setOrderId] = useState<string | undefined>(statusOrderId)
  const [pageUrl, setPageUrl] = useState<string>(() =>
    buildCardOrderUrl({ theme: themeMode, orderId: statusOrderId }),
  )
  // Whether this phone has any saved order, for the My orders button.
  const [hasSavedOrders, setHasSavedOrders] = useState(false)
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

  const clearBackTimer = useCallback(() => {
    if (backTimer.current !== null) {
      clearTimeout(backTimer.current)
      backTimer.current = null
    }
  }, [])
  useEffect(() => clearBackTimer, [clearBackTimer])
  // A Back still waiting must not leave once another screen is on top: its
  // goBack would close the send flow along with this screen.
  useEffect(
    () => navigation.addListener("blur", clearBackTimer),
    [navigation, clearBackTimer],
  )

  // "Pay" hands the invoice to the app's own send flow; nothing is paid here.
  const { onPay, markHandOffPaid } = useCardOrderPay(navigation, {
    basicAuth: stagingLogin,
  })

  // What the app already knows, so the page does not ask for it again: the
  // account's email and the phone's region. The page fills only empty fields.
  const { data: authData } = useAuthQuery({
    skip: !useIsAuthed(),
    fetchPolicy: "cache-first",
  })
  const prefill = useMemo(
    () =>
      prefillScript({
        ...cardOrderPrefill({
          // Only a verified email: the receipt and the order link go there.
          email: authData?.me?.email?.verified ? authData.me.email.address : undefined,
          country: (() => {
            try {
              return RNLocalize.getCountry()
            } catch {
              return undefined
            }
          })(),
        }),
        // This build keeps each order on the phone (My card orders).
        savesOrders: true,
      }),
    [authData?.me?.email?.address, authData?.me?.email?.verified],
  )
  const injectPrefill = useCallback(() => {
    if (prefill && isOrderPageUrl(currentUrl.current)) {
      webViewRef.current?.injectJavaScript(prefill)
    }
  }, [prefill])
  // The email can arrive after the page: hand it over then too.
  useEffect(() => {
    if (!isLoading) injectPrefill()
  }, [injectPrefill, isLoading])

  // Back from this screen's own payment: Done on the success screen navigated
  // here with { checkOrder: true }. The page stays as it was and is asked to
  // check the order with the order service; only the page shows Paid.
  const checkOrderParam = route.params?.checkOrder
  useEffect(() => {
    const returned = applyPaymentReturn({
      checkOrder: checkOrderParam,
      clearParam: () => navigation.setParams({ checkOrder: undefined }),
      poll: () => webViewRef.current?.injectJavaScript(INJECT_POLL),
    })
    if (returned) markHandOffPaid()
  }, [checkOrderParam, navigation, markHandOffPaid])

  // Every address the WebView may open, whatever its scheme, reaches
  // routeNavigation (cardOrderRoutingProps).
  const routingProps = useMemo(
    () =>
      cardOrderRoutingProps({
        onPay,
        openExternal: (url) => Linking.openURL(url).catch(() => undefined),
      }),
    [onPay],
  )

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const { url, data } = event.nativeEvent
      const message = parseCardOrderMessage(url, currentUrl.current, data)
      if (!message) return
      switch (message.type) {
        case "nav":
          clearBackTimer()
          setCanGoBack(message.canGoBack)
          break
        case "order":
          setOrderId(message.orderId)
          // Kept on this phone so the buyer can find the order again (My card orders).
          saveOrder(message.orderId).then((list) => setHasSavedOrders(list.length > 0))
          break
        case "pay":
          // The send flow or another screen is on top, or the buyer is leaving this
          // screen: not this page's turn.
          if (!navigation.isFocused() || isNavigating.current) return
          clearBackTimer()
          onPay(message.invoice, message.orderId)
          break
        case "close":
          if (!navigation.isFocused()) return
          safeGoBack()
          break
      }
    },
    [clearBackTimer, navigation, onPay, safeGoBack],
  )

  // In the error state, or when the page has nothing to go back to, Back
  // leaves. Otherwise the page is asked to go back, and if it does not answer
  // with a "nav" message in BACK_ANSWER_MS, Back leaves anyway.
  const onBack = useCallback(() => {
    if (error || !canGoBack) {
      clearBackTimer()
      safeGoBack()
      return
    }
    clearBackTimer()
    webViewRef.current?.injectJavaScript(INJECT_BACK)
    backTimer.current = setTimeout(() => {
      backTimer.current = null
      safeGoBack()
    }, BACK_ANSWER_MS)
  }, [error, canGoBack, clearBackTimer, safeGoBack])

  useFocusEffect(
    useCallback(() => {
      let cancelled = false
      readSavedOrders().then((list) => {
        if (!cancelled) setHasSavedOrders(list.length > 0)
      })
      return () => {
        cancelled = true
      }
    }, []),
  )

  const openMyOrders = useCallback(() => {
    if (!navigation.isFocused()) return
    navigation.navigate("CardOrders")
  }, [navigation])

  // Also on an order's own page (and its Pay now invoice): the list is one tap back.
  const showMyOrders = hasSavedOrders
  useLayoutEffect(() => {
    navigation.setOptions({
      gestureEnabled: error || !canGoBack,
      headerLeft: (props: HeaderBackButtonProps) => (
        <HeaderBackButton {...props} onPress={onBack} />
      ),
      headerRight: showMyOrders
        ? () => (
            <Pressable
              accessibilityRole="button"
              onPress={openMyOrders}
              hitSlop={8}
              style={styles.headerAction}
              testID="card-order-my-orders"
            >
              <Text type="p2" style={styles.headerActionText}>
                {LL.CardOrderScreen.myOrders()}
              </Text>
            </Pressable>
          )
        : undefined,
    })
  }, [navigation, canGoBack, error, onBack, showMyOrders, openMyOrders, styles, LL])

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

  const showError = useCallback(() => {
    loadFailed.current = true
    clearBackTimer()
    setIsLoading(false)
    setCanGoBack(false)
    setError(true)
  }, [clearBackTimer])

  // A fresh WebView on the order page (or the order's status page).
  const reloadOrderPage = useCallback(() => {
    clearBackTimer()
    currentUrl.current = null
    setCanGoBack(false)
    setIsLoading(true)
    setPageUrl(buildCardOrderUrl({ theme: themeMode, orderId }))
    setReloadKey((key) => key + 1)
  }, [clearBackTimer, themeMode, orderId])

  const handleRetry = useCallback(() => {
    loadFailed.current = false
    resetPending.current = false
    setError(false)
    reloadOrderPage()
  }, [reloadOrderPage])

  // The routing rule again, after the fact. On Android a load can start
  // without onShouldStartLoadWithRequest's answer (the library allows it after
  // 250 ms, and a POST never asks), so a top-level address the rule refuses
  // is stopped here and the WebView goes back to the order page. If the order
  // page itself fails the rule, or the reload lands somewhere refused again,
  // the error state shows instead of a reload loop.
  const handleNavigationState = useCallback(
    ({ url, loading }: WebViewNavigation) => {
      if (isAllowedPageUrl(url)) {
        currentUrl.current = url
        // The page is alive: a load after Back counts as its answer.
        clearBackTimer()
        if (!loading && !loadFailed.current) resetPending.current = false
        return
      }
      currentUrl.current = null
      webViewRef.current?.stopLoading()
      const orderUrl = buildCardOrderUrl({ theme: themeMode, orderId })
      if (resetPending.current || !isAllowedPageUrl(orderUrl)) {
        showError()
        return
      }
      resetPending.current = true
      reloadOrderPage()
    },
    [clearBackTimer, orderId, reloadOrderPage, showError, themeMode],
  )

  if (error) {
    return (
      <Screen handlesKeyboard backgroundColor={sg.color.page}>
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
    <Screen handlesKeyboard backgroundColor={sg.color.page}>
      <Animated.View style={[styles.container, keyboardPaddingStyle]}>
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
            {...routingProps}
            onNavigationStateChange={handleNavigationState}
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            javaScriptEnabled
            domStorageEnabled
            allowFileAccess={false}
            allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never"
            allowsBackForwardNavigationGestures={false}
            allowsLinkPreview={false}
            hideKeyboardAccessoryView
            injectedJavaScriptForMainFrameOnly
            webviewDebuggingEnabled={__DEV__}
            startInLoadingState
            onLoadEnd={() => {
              setIsLoading(false)
              // Every finished load of the order page is a fresh document: hand it the prefill again.
              if (!loadFailed.current) injectPrefill()
              // onError runs first for a failed load; keep its error state.
              if (!loadFailed.current) setError(false)
            }}
            onError={showError}
            onHttpError={({ nativeEvent }) => {
              if (nativeEvent.statusCode >= 400) showError()
            }}
            onMessage={handleMessage}
            style={styles.webView}
          />
        )}
      </Animated.View>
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
    headerAction: { paddingHorizontal: sg.space.page },
    headerActionText: { color: sg.list.seeAll.color, fontFamily: sg.font.medium },
  }
})

export { CardOrderScreen }
export default CardOrderScreen
