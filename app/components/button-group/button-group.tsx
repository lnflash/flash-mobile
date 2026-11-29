import React from "react"
import { StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from "react-native"
import { Text } from "@rneui/themed"
import Icon from "react-native-vector-icons/Ionicons"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { testProps } from "@app/utils/testProps"

type ButtonForButtonGroupProps = {
  id: string
  text: string
  icon?:
    | string
    | {
        selected: React.ReactElement
        normal: React.ReactElement
      }
}

const ButtonForButtonGroup: React.FC<
  ButtonForButtonGroupProps & {
    selected: boolean
    disabled?: boolean
    onPress: () => void
  }
> = ({ text, icon, selected, disabled, onPress }) => {
  const guide = useStyleGuide()
  const color = selected ? guide.color.accentText : guide.color.text
  return (
    <TouchableOpacity
      {...testProps(text)}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.option,
        {
          minHeight: guide.size.headerButton,
          paddingHorizontal: guide.space.lg,
          paddingVertical: guide.space.sm,
          gap: guide.space.tight,
          borderRadius: guide.secondaryButton.surface.radius,

          borderColor: selected ? guide.color.accentText : guide.row.avatarBorder,
          backgroundColor: selected ? guide.tabBar.activeFill : guide.row.avatarFill,
        },
      ]}
      activeOpacity={0.7}
    >
      {icon &&
        (typeof icon === "string" ? (
          <Icon size={guide.size.icon.row} color={color} name={icon} />
        ) : selected ? (
          icon.selected
        ) : (
          icon.normal
        ))}
      <Text
        color={color}
        style={[
          styles.label,
          {
            fontFamily: selected ? guide.font.semibold : guide.font.medium,
            fontSize: guide.type.label.size,
          },
        ]}
      >
        {text}
      </Text>
    </TouchableOpacity>
  )
}

export type ButtonGroupProps = {
  selectedId: string
  buttons: ButtonForButtonGroupProps[]
  style?: StyleProp<ViewStyle>
  disabled?: boolean
  onPress: (id: string) => void
}

export const ButtonGroup: React.FC<ButtonGroupProps> = ({
  buttons,
  selectedId,
  onPress,
  style,
  disabled,
}) => {
  const guide = useStyleGuide()
  const selectedButton = buttons.find(({ id }) => id === selectedId)

  return (
    <View
      accessibilityRole="radiogroup"
      style={[styles.group, { gap: guide.space.sm }, style]}
    >
      {!disabled &&
        buttons.map((props) => (
          <ButtonForButtonGroup
            key={props.id}
            {...props}
            onPress={() => {
              if (selectedId !== props.id) {
                onPress(props.id)
              }
            }}
            selected={selectedId === props.id}
          />
        ))}
      {disabled && selectedButton && (
        <ButtonForButtonGroup {...selectedButton} selected disabled onPress={() => {}} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  option: {
    flexGrow: 1,
    flexBasis: 112,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
  },
  label: { flexShrink: 1, textAlign: "center", fontWeight: "normal" },
  group: { flexDirection: "row", flexWrap: "wrap" },
})
