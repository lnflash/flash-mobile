import React, { useEffect } from "react"
import { StyleSheet, View } from "react-native"
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import Svg, { Circle } from "react-native-svg"
import { WebView } from "react-native-webview"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { allowNavigation, httpsOrigin } from "./web-sheet"

/** The web view has no ground of its own: the metal shows through the page. */
const CLEAR = "transparent"

/** The number stays on the card for one minute, then the card masks it again. */
export const REVEAL_SECONDS = 60

/**
 * Where the provider's page sits on the card face, as fractions of the card's
 * width, measured from the lower-left corner inside the card's padding. It
 * covers the masked number and expiry and stops short of the VISA word.
 */
export const REVEAL_ZONE = { width: 0.64, height: 0.17 } as const

type FaceProps = {
  url: string
  /** The page has loaded: the digits may resolve. */
  onShown: () => void
  /** The page could not be shown; the card masks the number again. */
  onFail: () => void
}

/**
 * The card provider's own page, laid on the card face over the number zone.
 * The app never sees the number: the page draws it, and the stylesheet set on
 * the card platform (reveal.css) makes it look printed on the metal. Only the
 * origin of the link the server returned may load in the top frame, every
 * frame must be https, nothing goes to the system browser, nothing is injected
 * and nothing is read. The link lives in the screen's state only while the
 * number shows.
 */
export const RevealFace: React.FC<FaceProps> = ({ url, onShown, onFail }) => {
  const origin = httpsOrigin(url)

  // The screen checks the link before it gets here; this is the backstop.
  useEffect(() => {
    if (!origin) onFail()
  }, [origin, onFail])

  if (!origin) return null

  return (
    <WebView
      source={{ uri: url }}
      // Transparent, so the metal shows through the page.
      style={styles.web}
      containerStyle={styles.web}
      textZoom={100}
      javaScriptEnabled
      cacheEnabled={false}
      incognito
      // Every URL passes the library's whitelist so that none is handed to
      // the system browser (the library opens anything it rejects there);
      // `allowNavigation` is the real gate and refuses all but https.
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(request) =>
        allowNavigation("reveal", origin, request)
      }
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      // An array: the native prop is a list on both platforms.
      dataDetectorTypes={["none"]}
      scrollEnabled={false}
      overScrollMode="never"
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      onLoad={onShown}
      onError={onFail}
      onHttpError={onFail}
      testID="visa-card-reveal-face"
    />
  )
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle)

/**
 * The ring around the eye that empties over the minute the number shows. It is
 * the minute itself, not decoration, so it empties under Reduce Motion too; the
 * screen's timer, not the ring, masks the number again.
 */
export const RevealRing: React.FC<{ size: number }> = ({ size }) => {
  const sg = useStyleGuide()
  const stroke = 2.5
  const outer = size + 8
  const radius = (outer - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const left = useSharedValue(1)
  useEffect(() => {
    left.value = withTiming(0, {
      duration: REVEAL_SECONDS * 1000,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.Never,
    })
    return () => cancelAnimation(left)
  }, [left])
  const props = useAnimatedProps(
    () => ({
      strokeDashoffset: circumference * (1 - left.value),
    }),
    [left, circumference],
  )
  return (
    <View
      pointerEvents="none"
      style={[styles.ring, { width: outer, height: outer }]}
      testID="visa-card-reveal-ring"
    >
      <Svg width={outer} height={outer} accessible={false}>
        <Circle
          cx={outer / 2}
          cy={outer / 2}
          r={radius}
          stroke={sg.visaCard.sheet.track}
          strokeWidth={stroke}
          fill="none"
        />
        <AnimatedCircle
          cx={outer / 2}
          cy={outer / 2}
          r={radius}
          stroke={sg.color.text}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circumference} ${circumference}`}
          animatedProps={props}
          transform={`rotate(-90 ${outer / 2} ${outer / 2})`}
        />
      </Svg>
    </View>
  )
}

const styles = StyleSheet.create({
  web: {
    flex: 1,
    backgroundColor: CLEAR,
  },
  ring: {
    position: "absolute",
    top: -4,
    left: -4,
  },
})
