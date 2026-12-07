import * as React from "react"
import { StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Toast, { BaseToast, BaseToastProps } from "react-native-toast-message"
import { useTheme } from "@rneui/themed"
import { light } from "@app/rne-theme/colors"
import { styleGuideFor } from "@app/rne-theme/style-guide"

import { TOAST_LAYER_Z } from "@app/constants/layers"

const styles = StyleSheet.create({
  card: { width: "90%", maxWidth: 480, height: "auto" },
  title: { fontWeight: "normal" },
  // The host's own layer. Without it, a top toast on iOS is drawn behind any
  // stack screen that shows a navigation header (react-native-screens puts
  // the active screen above a later sibling that has no zIndex), while the
  // same toast on a header-less screen, or at the bottom, shows. Seen on the
  // Flashcard screen after Remove PIN: the title hid under the header. The
  // layer takes no touches itself (box-none), so the toast's own gestures
  // still work and taps fall through to the screen.
  //
  // The forced-update gate (AppUpdateGate) owns a sibling layer one step above
  // this one, so a toast never paints over a hard block — see constants/layers.
  layer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: TOAST_LAYER_Z,
    elevation: TOAST_LAYER_Z,
  },
})

type Status = "success" | "error" | "warning"

const StatusToast = ({ status, ...props }: BaseToastProps & { status: Status }) => {
  const { theme } = useTheme()
  const guide = styleGuideFor(theme?.mode)
  const colors = theme?.colors ?? light
  const surface = guide.list.surface
  const accent = {
    success: guide.color.accentText,
    error: colors.error,
    warning: colors.warning,
  }
  return (
    <BaseToast
      {...props}
      style={[
        styles.card,
        {
          minHeight: guide.size.rowHeight,
          paddingVertical: guide.space.lg,
          backgroundColor:
            surface.fill ?? surface.gradient?.colors[0] ?? guide.color.page,
          borderRadius: guide.space.xl,
          borderLeftColor: accent[status],
        },
      ]}
      text1NumberOfLines={0}
      text2NumberOfLines={0}
      text1Style={[
        styles.title,
        {
          fontFamily: guide.font.semibold,
          color: guide.color.text,
          fontSize: guide.type.button.size,
        },
      ]}
      text2Style={{
        fontFamily: guide.font.regular,
        color: guide.color.textMuted,
        fontSize: guide.type.rowTitle.size,
      }}
    />
  )
}

// Keep each advertised status registered. An unknown type throws in the toast host.
const toastConfig = {
  success: (props: BaseToastProps) => <StatusToast {...props} status="success" />,
  error: (props: BaseToastProps) => <StatusToast {...props} status="error" />,
  warning: (props: BaseToastProps) => <StatusToast {...props} status="warning" />,
}

export const GaloyToast = () => {
  const { top, bottom } = useSafeAreaInsets()

  return (
    <View testID="toast-layer" pointerEvents="box-none" style={styles.layer}>
      <Toast config={toastConfig} topOffset={top + 10} bottomOffset={bottom + 50} />
    </View>
  )
}
