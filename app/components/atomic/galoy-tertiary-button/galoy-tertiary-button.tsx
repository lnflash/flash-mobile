import { Text } from "@rneui/themed"
import React from "react"
import {
  Pressable,
  StyleSheet,
  PressableProps,
  StyleProp,
  TextStyle,
  View,
  ViewStyle,
} from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

export type GaloyTertiaryButtonProps = {
  outline?: boolean
  clear?: boolean
  containerStyle?: StyleProp<ViewStyle>
  title: string
  icon?: React.JSX.Element
  titleStyle?: StyleProp<TextStyle>
} & PressableProps

export const GaloyTertiaryButton = (props: GaloyTertiaryButtonProps) => {
  const { outline, clear, containerStyle, title, titleStyle, disabled, icon, ...rest } =
    props
  const guide = useStyleGuide()
  const text = clear
    ? guide.color.accentText
    : outline
    ? guide.color.text
    : guide.primaryButton.text
  const backgroundColor = clear || outline ? "transparent" : guide.color.accent

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      hitSlop={clear ? guide.space.sm : undefined}
      {...rest}
      accessibilityState={{ ...rest.accessibilityState, disabled: Boolean(disabled) }}
      disabled={disabled}
      style={({ pressed }) => [
        {
          minHeight: clear ? undefined : guide.size.headerButton,
          justifyContent: "center",
          backgroundColor,
          borderRadius: guide.secondaryButton.surface.radius,
          borderWidth: outline ? 1 : 0,
          borderColor: guide.row.avatarBorder,
          paddingHorizontal: clear ? 0 : guide.space.xl,
          opacity: disabled ? guide.disabledOpacity : pressed ? 0.75 : 1,
        },
        containerStyle,
      ]}
    >
      <View style={styles.content}>
        <Text
          color={text}
          style={[
            {
              fontFamily: guide.font.semibold,

              fontSize: guide.type.label.size,
            },
            styles.label,
            titleStyle,
          ]}
        >
          {title}
        </Text>
        {icon}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  label: { flexShrink: 1, textAlign: "center", fontWeight: "normal" },
})
