import React from "react"
import { Pressable, StyleSheet } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { MoreDots, SgIcon, SgIconName } from "./sg-icon"
import { Surface } from "./surface"

type Props = {
  /** "header" is the 48-point button of a page's top row; "action" sits in the action row. */
  size: "header" | "action"
  /** A line symbol, or "more" for the three dots. */
  icon: SgIconName | "more"
  /** Says what the button does: a round button shows no words. */
  accessibilityLabel: string
  onPress: () => void
  children?: React.ReactNode
  testID?: string
}

/** The round icon button. Its label is for screen readers only. */
export const RoundButton: React.FC<Props> = ({
  size,
  icon,
  accessibilityLabel,
  onPress,
  children,
  testID,
}) => {
  const sg = useStyleGuide()
  const header = size === "header"
  const diameter = header ? sg.size.headerButton : sg.size.actionHeight
  const look = header
    ? { ...sg.headerButton, radius: diameter / 2 }
    : { ...sg.secondaryButton.surface, radius: diameter / 2 }
  const iconLook = header ? sg.headerIcon : sg.secondaryButton.icon
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      hitSlop={4}
      style={({ pressed }) => [pressed && styles.pressed]}
    >
      <Surface
        look={look}
        style={{ width: diameter, height: diameter }}
        contentStyle={styles.center}
      >
        {children ??
          (icon === "more" ? (
            <MoreDots size={sg.size.icon.more} color={iconLook.color} />
          ) : (
            <SgIcon
              name={icon}
              size={header ? sg.size.icon.header : sg.size.icon.more}
              look={iconLook}
            />
          ))}
      </Surface>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.85,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
})
