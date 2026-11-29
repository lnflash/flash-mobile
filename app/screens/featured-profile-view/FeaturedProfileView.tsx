/**
 * Featured Profile View
 *
 * WebView-backed screen that loads the configured destination URL when a
 * featured Nostr profile is matched in chat search or reached via the
 * long-press entry on the version component. Includes a short fade-in
 * intro, offline/error handling, and persisted view tracking.
 */

import React, { useEffect, useRef, useState } from "react"
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { WebView } from "react-native-webview"
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import NetInfo from "@react-native-community/netinfo"
import ReactNativeHapticFeedback from "react-native-haptic-feedback"
import Icon from "react-native-vector-icons/Ionicons"

import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { FEATURED_PROFILE } from "@app/constants/featured-profile"
import { logFeaturedViewOpened } from "@app/utils/analytics"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { FocusedStatusBar } from "@app/components/themed-status-bar"
import { statusBarTintFor } from "@app/utils/status-bar-tint"
import { Surface } from "@app/components/style-guide/surface"
import { obsidian } from "@app/rne-theme/style-guide"

type FeaturedProfileViewRouteProp = RouteProp<RootStackParamList, "FeaturedProfileView">
type FeaturedProfileViewNavigationProp = StackNavigationProp<
  RootStackParamList,
  "FeaturedProfileView"
>

// This view always paints a dark field (the destination page is dark, and the
// status-bar tint is taken from the field), so it uses Obsidian's values in
// both theme modes.
const sg = obsidian

const FeaturedProfileView: React.FC = () => {
  const navigation = useNavigation<FeaturedProfileViewNavigationProp>()
  const route = useRoute<FeaturedProfileViewRouteProp>()
  const { entryPoint } = route.params

  const { persistentState, updateState } = usePersistentStateContext()

  // Capture first-access detection at mount time so the log effect doesn't
  // depend on persistentState (which would re-fire on every state update).
  const isFirstAccessRef = useRef(!persistentState?.featuredProfile?.hasViewedProfile)
  const hasLoggedRef = useRef(false)

  // Animation states
  const overlayOpacity = useRef(new Animated.Value(1)).current
  const textOpacity = useRef(new Animated.Value(0)).current
  const [showOverlay, setShowOverlay] = useState(true)
  const [showWebView, setShowWebView] = useState(false)

  // WebView states
  const webViewRef = useRef<WebView>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isOffline, setIsOffline] = useState(false)
  const [hasError, setHasError] = useState(false)

  // Check network status
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOffline(!state.isConnected)
    })
    return () => unsubscribe()
  }, [])

  // Track analytics and update persistent state (mount-only).
  useEffect(() => {
    if (hasLoggedRef.current) return
    hasLoggedRef.current = true

    logFeaturedViewOpened({
      entryPoint,
      isFirstAccess: isFirstAccessRef.current,
    })

    updateState((currentState) => {
      if (!currentState) return currentState
      return {
        ...currentState,
        featuredProfile: {
          hasViewedProfile: true,
          firstViewedAt:
            currentState.featuredProfile?.firstViewedAt || new Date().toISOString(),
          viewCount: (currentState.featuredProfile?.viewCount || 0) + 1,
        },
      }
    })
  }, [entryPoint, updateState])

  // Run entry animation (mount-only; refs hold the Animated.Values).
  useEffect(() => {
    ReactNativeHapticFeedback.trigger("notificationSuccess", {
      enableVibrateFallback: true,
      ignoreAndroidSystemSettings: false,
    })

    Animated.timing(textOpacity, {
      toValue: 1,
      duration: 400,
      useNativeDriver: true,
    }).start()

    const timer = setTimeout(() => {
      setShowWebView(true)

      Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: FEATURED_PROFILE.TRANSITION_DURATION_MS,
        useNativeDriver: true,
      }).start(() => {
        setShowOverlay(false)
      })
    }, 1000)

    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleGoBack = () => {
    navigation.goBack()
  }

  const handleRetry = () => {
    setHasError(false)
    setIsLoading(true)
    webViewRef.current?.reload()
  }

  const handleWebViewError = () => {
    setHasError(true)
    setIsLoading(false)
  }

  return (
    <View style={styles.container}>
      {/* Focus-scoped, not a bare StatusBar: the entry would otherwise outlive
          this route and tint the status bar of anything pushed over it — e.g. a
          push-notification deep link — leaving light icons on a white screen
          (ENG-609). This screen paints its own near-black field, so the tint
          comes from that rather than from the theme mode. There is no `Screen`
          here to hang the `statusBar` prop on: the WebView is full-bleed and the
          header is an absolutely positioned SafeAreaView over it. */}
      <FocusedStatusBar
        barStyle={statusBarTintFor(sg.color.page)}
        backgroundColor={sg.color.page}
      />

      {/* WebView - rendered behind overlay */}
      {showWebView && !isOffline && !hasError && (
        <WebView
          ref={webViewRef}
          source={{ uri: FEATURED_PROFILE.DESTINATION_URL }}
          style={styles.webView}
          onLoadStart={() => setIsLoading(true)}
          onLoadEnd={() => setIsLoading(false)}
          onError={handleWebViewError}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          startInLoadingState={false}
          allowsBackForwardNavigationGestures={false}
        />
      )}

      {/* Loading indicator */}
      {isLoading && showWebView && !isOffline && !hasError && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={sg.color.textMuted} />
          <Text style={styles.loadingText}>{FEATURED_PROFILE.UI_TEXT.LOADING}</Text>
        </View>
      )}

      {/* Offline / Error View */}
      {(isOffline || hasError) && showWebView && (
        <View style={styles.offlineContainer}>
          <Surface
            look={sg.list.surface}
            style={styles.offlinePanel}
            contentStyle={styles.offlineContent}
          >
            <Icon
              name="cloud-offline-outline"
              size={sg.size.headerButton}
              color={sg.color.textMuted}
            />
            <Text style={styles.offlineTitle} accessibilityRole="header">
              {isOffline
                ? FEATURED_PROFILE.UI_TEXT.OFFLINE_TITLE
                : FEATURED_PROFILE.UI_TEXT.ERROR_TITLE}
            </Text>
            <Text style={styles.offlineText}>
              {isOffline
                ? FEATURED_PROFILE.UI_TEXT.OFFLINE_MSG
                : FEATURED_PROFILE.UI_TEXT.ERROR_MSG}
            </Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={handleRetry}
              accessibilityRole="button"
            >
              <Surface
                look={sg.primaryButton.surface}
                contentStyle={styles.retryButtonContent}
              >
                <Icon
                  name="refresh"
                  size={sg.size.icon.seeAll}
                  color={sg.primaryButton.icon.color}
                />
                <Text style={styles.retryButtonText}>
                  {FEATURED_PROFILE.UI_TEXT.RETRY}
                </Text>
              </Surface>
            </TouchableOpacity>
          </Surface>
        </View>
      )}

      {/* Custom Header */}
      <SafeAreaView style={styles.headerContainer}>
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={handleGoBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Surface look={sg.headerButton} contentStyle={styles.backButtonContent}>
              <Icon
                name="arrow-back"
                size={sg.size.icon.header}
                color={sg.headerIcon.color}
              />
            </Surface>
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Icon
              name="key"
              size={sg.size.icon.row}
              color={sg.headerIcon.color}
              style={styles.keyIcon}
            />
            <Text style={styles.headerTitle} accessibilityRole="header">
              {FEATURED_PROFILE.UI_TEXT.HEADER_TITLE}
            </Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>
      </SafeAreaView>

      {/* Transition Overlay */}
      {showOverlay && (
        <Animated.View style={[styles.overlay, { opacity: overlayOpacity }]}>
          <Animated.View style={[styles.overlayContent, { opacity: textOpacity }]}>
            <Icon name="key" size={sg.size.headerButton} color={sg.color.text} />
            <Text style={styles.overlayText}>
              {FEATURED_PROFILE.UI_TEXT.OVERLAY_TEXT}
            </Text>
            <View style={styles.cursorContainer}>
              <Text style={styles.cursor}>_</Text>
            </View>
          </Animated.View>
        </Animated.View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: sg.color.page,
  },
  webView: {
    flex: 1,
    backgroundColor: sg.color.page,
  },
  headerContainer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: sg.color.page,
    zIndex: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: sg.size.headerHeight,
    paddingHorizontal: sg.space.page,
    // The status-bar offset comes from the SafeAreaView above (context
    // SafeAreaView pads on Android too); adding StatusBar.currentHeight here
    // as well double-padded under edge-to-edge.
    paddingVertical: sg.space.sm,
  },
  backButton: {
    borderRadius: sg.headerButton.radius,
  },
  backButtonContent: {
    width: sg.size.headerButton,
    height: sg.size.headerButton,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleContainer: {
    flexDirection: "row",
    alignItems: "center",
  },
  keyIcon: {
    marginRight: sg.space.sm,
  },
  headerTitle: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.button.size,
    color: sg.color.text,
  },
  headerSpacer: {
    width: sg.size.headerButton,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: sg.color.page,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 100,
  },
  overlayContent: {
    alignItems: "center",
  },
  overlayText: {
    fontFamily: sg.font.medium,
    fontSize: sg.nameCard.label.size,
    color: sg.color.text,
    marginTop: sg.space.page + sg.space.xs,
    letterSpacing: sg.space.xs / 2,
  },
  cursorContainer: {
    marginTop: sg.space.sm,
  },
  cursor: {
    fontFamily: sg.font.medium,
    fontSize: sg.nameCard.label.size,
    color: sg.color.textMuted,
  },
  loadingContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: sg.color.page,
    paddingTop: sg.size.headerHeight,
  },
  loadingText: {
    marginTop: sg.space.xl,
    fontFamily: sg.font.regular,
    fontSize: sg.type.rowTitle.size,
    color: sg.color.textMuted,
  },
  offlineContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    backgroundColor: sg.color.page,
    paddingHorizontal: sg.space.page,
  },
  offlinePanel: {
    alignSelf: "stretch",
  },
  offlineContent: {
    alignItems: "center",
    padding: sg.space.page + sg.space.xs,
    gap: sg.space.lg,
  },
  offlineTitle: {
    fontFamily: sg.font.semibold,
    fontSize: sg.nameCard.label.size,
    color: sg.color.text,
    textAlign: "center",
  },
  offlineText: {
    fontFamily: sg.font.regular,
    fontSize: sg.type.rowTitle.size,
    lineHeight: sg.type.rowTitle.lineHeight + sg.space.xs / 2,
    color: sg.color.textMuted,
    textAlign: "center",
  },
  retryButton: {
    alignSelf: "stretch",
    marginTop: sg.space.sm,
    borderRadius: sg.primaryButton.surface.radius,
  },
  retryButtonContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: sg.size.actionHeight,
    gap: sg.space.sm,
  },
  retryButtonText: {
    fontFamily: sg.font[sg.primaryButton.weight],
    fontSize: sg.type.button.size,
    color: sg.primaryButton.text,
  },
})

export default FeaturedProfileView
