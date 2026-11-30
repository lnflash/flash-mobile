import { styleGuideFor } from "@app/rne-theme/style-guide"
import { Text, makeStyles } from "@rneui/themed"
import React from "react"
import { Pressable, Switch, View } from "react-native"

type Props = {
  /** The row's name, read by screen readers and shown on the left. */
  label: string
  /** A short line under the label, read by screen readers and shown in muted text. */
  description?: string
  value: boolean
  onValueChange: (value: boolean) => void
  disabled?: boolean
  testID?: string
}

/**
 * A settings row that is one accessible switch: the whole row toggles the
 * value, while the native switch is only its picture. The switch's own
 * pointer and accessibility handling are off, so a tap or a screen-reader
 * activation fires the row exactly once.
 */
export const SettingsSwitchRow: React.FC<Props> = ({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
  testID,
}) => {
  const styles = useStyles()

  const toggle = () => {
    if (disabled) return
    onValueChange(!value)
  }

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      accessibilityHint={description}
      disabled={disabled}
      onPress={toggle}
      testID={testID}
      style={({ pressed }) => [
        styles.row,
        disabled ? styles.disabled : null,
        pressed && !disabled ? styles.pressed : null,
      ]}
    >
      <View style={styles.labels}>
        <Text style={styles.label}>{label}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.switch}
      >
        <Switch
          value={value}
          disabled={disabled}
          accessibilityRole="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no"
          pointerEvents="none"
        />
      </View>
    </Pressable>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    row: {
      minHeight: g.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      columnGap: g.space.xl,
      paddingVertical: g.space.sm,
    },
    disabled: {
      opacity: g.disabledOpacity,
    },
    pressed: {
      backgroundColor: g.row.avatarFill,
    },
    labels: {
      flex: 1,
      flexShrink: 1,
      gap: g.space.xs,
    },
    label: {
      fontFamily: g.font.medium,
      fontSize: g.type.rowTitle.size,
      lineHeight: g.type.rowTitle.lineHeight,
      color: g.color.text,
    },
    description: {
      fontFamily: g.font.regular,
      fontSize: g.type.caption.size,
      lineHeight: g.type.caption.lineHeight,
      color: g.color.textMuted,
    },
    switch: {
      flexShrink: 0,
    },
  }
})
