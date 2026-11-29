import React from "react"
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  ViewStyle,
} from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { Glint } from "./glint"
import { SgIcon, SgIconName } from "./sg-icon"
import { Surface } from "./surface"

type Props = {
  variant: "primary" | "secondary"
  label: string
  icon: SgIconName
  onPress: () => void
  /** Off: dimmed and not pressable. */
  disabled?: boolean
  /** Busy: a spinner in place of the symbol, and not pressable. */
  loading?: boolean
  /** A glint on the button's top edge; the primary action may carry one. */
  glint?: boolean
  style?: StyleProp<ViewStyle>
  testID?: string
}

/**
 * The pill button: a symbol and one word. Primary is the page's one accent
 * action (Send); secondary is every other (Receive).
 */
export const PillButton: React.FC<Props> = ({
  variant,
  label,
  icon,
  onPress,
  glint,
  disabled = false,
  loading = false,
  style,
  testID,
}) => {
  const sg = useStyleGuide()
  const look = variant === "primary" ? sg.primaryButton : sg.secondaryButton
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      testID={testID}
      style={({ pressed }) => [
        styles.press,
        pressed && styles.pressed,
        disabled && { opacity: sg.disabledOpacity },
        style,
      ]}
    >
      <Surface
        look={look.surface}
        style={{ height: sg.size.actionHeight }}
        contentStyle={[styles.content, { gap: sg.space.md }]}
      >
        {loading ? (
          <ActivityIndicator color={look.text} testID="pill-button-loading" />
        ) : (
          <SgIcon name={icon} size={sg.size.icon.action} look={look.icon} />
        )}
        <Text
          numberOfLines={1}
          style={{
            color: look.text,
            fontFamily: sg.font[look.weight],
            fontSize: sg.type.button.size,
          }}
        >
          {label}
        </Text>
      </Surface>
      {glint && variant === "primary" && (
        <Glint
          size={sg.size.glint.button}
          look={sg.primaryButton.glint}
          style={styles.glint}
          testID="pill-button-glint"
        />
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  press: {
    flex: 1,
  },
  pressed: {
    opacity: 0.85,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  glint: {
    position: "absolute",
    top: -5,
    right: 24,
  },
})
