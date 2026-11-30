import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { SgIcon, SgIconName } from "./sg-icon"
import { Surface } from "./surface"

type Props = {
  icon: SgIconName
  /** A word or two: the symbol carries the meaning. */
  label: string
  /** The full sentence for screen readers. */
  accessibilityLabel: string
  onPress: () => void
  /** When given, the pill ends in a close button that calls it instead of the chevron. */
  onDismiss?: () => void
  dismissLabel?: string
  testID?: string
}

/** The prompt pill: one suggestion, shown only while it applies. */
export const PromptPill: React.FC<Props> = ({
  icon,
  label,
  accessibilityLabel,
  onPress,
  onDismiss,
  dismissLabel,
  testID,
}) => {
  const sg = useStyleGuide()
  const badge = sg.size.promptBadge
  return (
    <Surface look={sg.prompt.surface} style={{ height: sg.size.promptHeight }}>
      <View style={styles.row}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          testID={testID}
          style={({ pressed }) => [
            styles.main,
            { gap: sg.space.lg, paddingLeft: sg.space.md },
            pressed && styles.pressed,
          ]}
        >
          <View
            style={[
              styles.center,
              {
                width: badge,
                height: badge,
                borderRadius: badge / 2,
                borderColor: sg.prompt.badgeBorder,
              },
              styles.badge,
            ]}
          >
            <SgIcon name={icon} size={sg.size.icon.prompt} look={sg.prompt.icon} />
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.label,
              {
                color: sg.color.text,
                fontFamily: sg.font.semibold,
                fontSize: sg.type.label.size,
              },
            ]}
          >
            {label}
          </Text>
          {!onDismiss && (
            <View style={{ paddingRight: sg.space.xl }}>
              <SgIcon
                name="chevron"
                size={sg.size.icon.prompt}
                look={sg.prompt.trailing}
              />
            </View>
          )}
        </Pressable>
        {onDismiss && (
          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel={dismissLabel}
            testID={testID ? `${testID}-dismiss` : undefined}
            style={({ pressed }) => [
              styles.center,
              { width: sg.size.promptHeight, height: sg.size.promptHeight },
              pressed && styles.pressed,
            ]}
          >
            <SgIcon name="close" size={sg.size.icon.prompt} look={sg.prompt.trailing} />
          </Pressable>
        )}
      </View>
    </Surface>
  )
}

const styles = StyleSheet.create({
  row: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  main: {
    flex: 1,
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    borderWidth: 1.5,
  },
  label: {
    flex: 1,
  },
  pressed: {
    opacity: 0.85,
  },
})
