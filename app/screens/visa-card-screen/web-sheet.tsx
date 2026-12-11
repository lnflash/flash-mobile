import React, { useEffect } from "react"
import { AppState, Modal, StyleSheet, View } from "react-native"
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import Svg, { Circle } from "react-native-svg"
import { WebView } from "react-native-webview"
import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes"

import { RoundButton, SgIcon, Surface } from "@app/components/style-guide"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  url: string
  mode: "reveal" | "identity"
  onClose: () => void
}

/**
 * The `https://host[:port]` origin of an https URL, or undefined for any other
 * scheme, a URL with credentials in it, or anything that does not parse.
 */
export const httpsOrigin = (url: string): string | undefined => {
  const match = /^https:\/\/([^/?#\\]+)(?:[/?#]|$)/i.exec(url.trim())
  if (!match || match[1].includes("@")) return undefined
  return `https://${match[1].toLowerCase()}`
}

/**
 * Decides every navigation inside the sheet. A reveal page stays on the origin
 * the server returned; an identity check may hop between https hosts. Frames
 * inside the page must be https. Nothing here ever reaches the system browser.
 */
export const allowNavigation = (
  mode: "reveal" | "identity",
  origin: string,
  request: Pick<ShouldStartLoadRequest, "url" | "isTopFrame">,
): boolean => {
  const target = httpsOrigin(request.url)
  if (!target) return false
  if (request.isTopFrame === false || mode === "identity") return true
  return target === origin
}

/**
 * A hosted page over the card. The URL lives only in the screen's local state:
 * it is never written to Apollo's cache, storage, logs or analytics. Reveal
 * links are one-time and short-lived, so leaving the app or waiting a minute
 * closes them; the identity check may need the camera and stays put.
 */
export const WebSheet: React.FC<Props> = ({ url, mode, onClose }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const origin = httpsOrigin(url)

  // The screen checks the URL before opening the sheet; this is the backstop.
  useEffect(() => {
    if (!origin) onClose()
  }, [origin, onClose])

  useEffect(() => {
    if (mode !== "reveal") return undefined

    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") onClose()
    })
    const timer = setTimeout(onClose, 60_000)

    return () => {
      subscription.remove()
      clearTimeout(timer)
    }
  }, [mode, onClose])

  if (!origin) return null

  const web = (
    <WebView
      source={{ uri: url }}
      style={[
        styles.fill,
        {
          backgroundColor: mode === "reveal" ? sg.visaCard.sheet.frame : sg.color.page,
        },
      ]}
      javaScriptEnabled
      cacheEnabled={false}
      incognito
      // Every URL passes the library's whitelist so that none is handed to
      // the system browser (the library opens anything it rejects there);
      // `allowNavigation` is the real gate and refuses all but https.
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(request) => allowNavigation(mode, origin, request)}
      setSupportMultipleWindows={false}
    />
  )
  const close = (
    <RoundButton
      size="header"
      icon="close"
      accessibilityLabel={LL.VisaCard.close()}
      onPress={onClose}
      testID="visa-card-sheet-close"
    />
  )

  if (mode === "identity") {
    return (
      <Modal
        visible
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={onClose}
        testID="visa-card-sheet"
      >
        <View style={[styles.fill, { backgroundColor: sg.color.page }]}>
          <View
            style={[
              styles.header,
              { paddingHorizontal: sg.space.page, height: sg.size.headerHeight },
            ]}
          >
            <SgIcon name="shield" size={sg.size.icon.more} look={sg.headerIcon} />
            {close}
          </View>
          {web}
        </View>
      </Modal>
    )
  }

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
      testID="visa-card-sheet"
    >
      <View
        style={[
          styles.fill,
          styles.center,
          { backgroundColor: sg.visaCard.sheet.backdrop, padding: sg.space.page },
        ]}
      >
        <RevealPanel>
          <View style={[styles.header, { marginBottom: sg.space.lg }]}>
            <Countdown seconds={60} />
            {close}
          </View>
          <View
            style={[
              styles.frame,
              {
                backgroundColor: sg.visaCard.sheet.frame,
                borderRadius: sg.visaCard.surface.radius,
              },
            ]}
          >
            {web}
          </View>
        </RevealPanel>
      </View>
    </Modal>
  )
}

/** The panel rises a little as it appears. */
const RevealPanel: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const sg = useStyleGuide()
  const reduceMotion = useReduceMotion()
  const enter = useSharedValue(0)
  useEffect(() => {
    enter.value =
      reduceMotion === true
        ? 1
        : withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) })
  }, [enter, reduceMotion])
  const style = useAnimatedStyle(
    () => ({
      opacity: enter.value,
      transform: [
        { translateY: (1 - enter.value) * 24 },
        { scale: 0.97 + 0.03 * enter.value },
      ],
    }),
    [enter],
  )
  return (
    <Animated.View style={[styles.panel, style]}>
      <Surface look={sg.sheet.surface} contentStyle={{ padding: sg.space.xl }}>
        {children}
      </Surface>
    </Animated.View>
  )
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle)

/** The eye in a ring that empties over the minute the number may stay open. */
const Countdown: React.FC<{ seconds: number }> = ({ seconds }) => {
  const sg = useStyleGuide()
  const size = sg.size.headerButton
  const stroke = 3
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const left = useSharedValue(1)
  useEffect(() => {
    left.value = withTiming(0, { duration: seconds * 1000, easing: Easing.linear })
    return () => cancelAnimation(left)
  }, [left, seconds])
  const props = useAnimatedProps(
    () => ({
      strokeDashoffset: circumference * (1 - left.value),
    }),
    [left, circumference],
  )
  return (
    <View style={[styles.center, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} accessible={false}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={sg.visaCard.sheet.track}
          strokeWidth={stroke}
          fill="none"
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={sg.color.text}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circumference} ${circumference}`}
          animatedProps={props}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <SgIcon name="eye" size={sg.size.icon.more} look={sg.headerIcon} />
    </View>
  )
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  panel: {
    alignSelf: "stretch",
  },
  frame: {
    height: 300,
    overflow: "hidden",
    padding: 12,
  },
})
