import React, { useEffect } from "react"
import { AppState, Modal, Pressable, StyleSheet, Text, View } from "react-native"
import { WebView } from "react-native-webview"
import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes"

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

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      testID="visa-card-sheet"
    >
      <View style={[styles.fill, { backgroundColor: sg.color.page }]}>
        <WebView
          source={{ uri: url }}
          style={styles.fill}
          javaScriptEnabled
          cacheEnabled={false}
          incognito
          // Every URL passes the library's whitelist so that none is handed to
          // the system browser (the library opens anything it rejects there);
          // `allowNavigation` is the real gate and refuses all but https.
          originWhitelist={["*"]}
          onShouldStartLoadWithRequest={(request) =>
            allowNavigation(mode, origin, request)
          }
          setSupportMultipleWindows={false}
        />
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={LL.VisaCard.close()}
          testID="visa-card-sheet-close"
          hitSlop={12}
          style={[
            styles.close,
            {
              backgroundColor: sg.sheet.surface.fill ?? sg.color.page,
              borderColor: sg.color.divider,
            },
          ]}
        >
          <Text
            style={{
              color: sg.color.text,
              fontFamily: sg.font.medium,
              fontSize: sg.type.caption.size,
            }}
          >
            {LL.VisaCard.close()}
          </Text>
        </Pressable>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  close: {
    position: "absolute",
    top: 12,
    right: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
})
