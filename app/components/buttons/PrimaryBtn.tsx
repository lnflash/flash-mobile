import React from "react"
import {
  ActivityIndicator,
  StyleProp,
  StyleSheet,
  Text,
  View,
  TextStyle,
  TouchableOpacity,
  ViewStyle,
} from "react-native"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "../style-guide/surface"

type Props = {
  type?: "solid" | "outline" | "clear"
  label: string
  loading?: boolean
  disabled?: boolean
  btnStyle?: StyleProp<ViewStyle>
  txtStyle?: StyleProp<TextStyle>
  onPress?: () => void
  /** A plain testID on the button, for e2e flows; the label stays what a screen reader says. */
  testID?: string
}

const PrimaryBtn: React.FC<Props> = ({
  type = "solid",
  label,
  loading = false,
  disabled = false,
  btnStyle = {},
  txtStyle = {},
  onPress = () => {},
  testID,
}) => {
  const guide = useStyleGuide()
  const look = type === "solid" ? guide.primaryButton : guide.secondaryButton
  const overrides = StyleSheet.flatten(btnStyle)
  const customFace =
    overrides &&
    Object.keys(overrides).some(
      (key) => key.startsWith("border") || key === "backgroundColor",
    )
  const locked = disabled || loading
  const foreground = StyleSheet.flatten(txtStyle)?.color ?? look.text

  return (
    <TouchableOpacity
      style={[
        styles.base,
        {
          backgroundColor:
            customFace && type !== "clear"
              ? type === "solid"
                ? guide.color.accent
                : guide.sheet.surface.fill ??
                  guide.sheet.surface.gradient?.colors[0] ??
                  guide.color.page
              : "transparent",
          minHeight: guide.size.rowHeight,
          borderRadius: look.surface.radius,
          paddingVertical: guide.space.sm,
          paddingHorizontal: guide.space.lg,
        },
        btnStyle,
        disabled && { opacity: guide.disabledOpacity },
      ]}
      onPress={onPress}
      disabled={locked}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: locked, busy: loading }}
      activeOpacity={0.75}
      testID={testID}
    >
      {type !== "clear" && !customFace && (
        <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
          <Surface look={look.surface} style={styles.face} />
        </View>
      )}
      {loading ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <Text
          style={[
            {
              color: look.text,
              fontFamily: guide.font[look.weight],
              fontSize: guide.type.button.size,
              textAlign: "center",
            },
            txtStyle,
          ]}
        >
          {label}
        </Text>
      )}
    </TouchableOpacity>
  )
}

export default PrimaryBtn

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center" },
  face: { flex: 1 },
})
