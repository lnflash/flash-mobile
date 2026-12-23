import React, { useEffect } from "react"
import { Modal, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { WebView } from "react-native-webview"
import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes"

import { RoundButton, SgIcon } from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  url: string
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
 * The hosted identity check, full screen. The URL lives only in the screen's
 * local state: it is never written to Apollo's cache, storage, logs or
 * analytics. The check may need the camera, so it stays open until closed.
 * The card number never comes here: it shows on the card face (card-reveal).
 */
export const WebSheet: React.FC<Props> = ({ url, onClose }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  const origin = httpsOrigin(url)

  // The screen checks the URL before opening the sheet; this is the backstop.
  useEffect(() => {
    if (!origin) onClose()
  }, [origin, onClose])

  if (!origin) return null

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      testID="visa-card-sheet"
    >
      <View
        style={[
          styles.fill,
          // The sheet is a window of its own that reaches under the system bars.
          {
            backgroundColor: sg.color.page,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        <View
          style={[
            styles.header,
            { paddingHorizontal: sg.space.page, height: sg.size.headerHeight },
          ]}
        >
          <SgIcon name="shield" size={sg.size.icon.more} look={sg.headerIcon} />
          <RoundButton
            size="header"
            icon="close"
            accessibilityLabel={LL.VisaCard.close()}
            onPress={onClose}
            testID="visa-card-sheet-close"
          />
        </View>
        <WebView
          source={{ uri: url }}
          style={[styles.fill, { backgroundColor: sg.color.page }]}
          javaScriptEnabled
          cacheEnabled={false}
          incognito
          // Every URL passes the library's whitelist so that none is handed to
          // the system browser (the library opens anything it rejects there);
          // `allowNavigation` is the real gate and refuses all but https.
          originWhitelist={["*"]}
          onShouldStartLoadWithRequest={(request) =>
            allowNavigation("identity", origin, request)
          }
          setSupportMultipleWindows={false}
        />
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
})
