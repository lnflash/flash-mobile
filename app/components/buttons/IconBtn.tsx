import React from "react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "../style-guide/surface"
import { StyleSheet, Text, TouchableOpacity, View } from "react-native"

// assets
import ArrowUp from "@app/assets/icons/arrow-up.svg"
import ArrowDown from "@app/assets/icons/arrow-down.svg"
import Swap from "@app/assets/icons/swap.svg"
import QR from "@app/assets/icons/qr-code-new.svg"
import Setting from "@app/assets/icons/setting.svg"
import CardRemove from "@app/assets/icons/card-remove.svg"
import Dollar from "@app/assets/icons/dollar-new.svg"
import ArrowUpDown from "@app/assets/icons/arrow-up-down.svg"
import LockOpen from "@app/assets/icons/lock-open.svg"

const icons = {
  up: ArrowUp,
  down: ArrowDown,
  swap: Swap,
  qr: QR,
  setting: Setting,
  cardRemove: CardRemove,
  dollar: Dollar,
  upDown: ArrowUpDown,
  lockOpen: LockOpen,
}

type IconNamesType = keyof typeof icons

type Props = {
  type?: "solid" | "outline" | "clear"
  icon: IconNamesType
  label: string
  onPress: () => void
  /** A plain testID on the button, for e2e flows; the label stays what a screen reader says. */
  testID?: string
}

const IconBtn: React.FC<Props> = ({ type = "solid", icon, label, onPress, testID }) => {
  const guide = useStyleGuide()
  const look = type === "solid" ? guide.primaryButton : guide.secondaryButton
  const Icon = icons[icon]

  return (
    <View
      style={[
        styles.container,
        { marginHorizontal: guide.space.sm, paddingHorizontal: guide.space.sm },
      ]}
    >
      <TouchableOpacity
        style={[
          styles.button,
          {
            height: guide.size.actionHeight,
            width: guide.size.actionHeight,
            marginBottom: guide.space.xs,
          },
        ]}
        onPress={onPress}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={testID}
      >
        {type !== "clear" && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Surface look={look.surface} style={styles.face} />
          </View>
        )}
        <Icon
          color={look.icon.color}
          width={guide.size.icon.action}
          height={guide.size.icon.action}
        />
      </TouchableOpacity>
      <Text
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[
          styles.label,
          {
            color: guide.color.text,
            fontFamily: guide.font.medium,
            fontSize: guide.type.label.size,
          },
        ]}
      >
        {label}
      </Text>
    </View>
  )
}

export default IconBtn

const styles = StyleSheet.create({
  container: { alignItems: "center", justifyContent: "center" },
  button: { alignItems: "center", justifyContent: "center" },
  face: { flex: 1 },
  label: { textAlign: "center" },
})
