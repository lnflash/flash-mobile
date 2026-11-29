import React from "react"
import { Pressable, StyleSheet } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"

// hooks
import { AccountLevel, useLevel } from "@app/graphql/level-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "@app/components/style-guide/surface"

// utils
import { toastShow } from "@app/utils/toast"

type Props = {
  handleOnPress: (val: boolean) => void
}

/**
 * The map's one primary action: a round accent button that starts pin
 * placement. It is a symbol-only control, so it carries its action's name for
 * screen readers.
 */
export const AddButton: React.FC<Props> = ({ handleOnPress }) => {
  const { currentLevel: level } = useLevel()
  const { LL } = useI18nContext()
  const sg = useStyleGuide()

  const handleAddPin = () => {
    handleOnPress(true)
    toastShow({
      message: "Press anywhere on the screen to select a location to add.",
      type: "success",
    })
  }

  if (level === AccountLevel.Two || level === AccountLevel.Three) {
    const diameter = sg.size.actionHeight
    return (
      <Pressable
        onPress={handleAddPin}
        accessibilityRole="button"
        accessibilityLabel={LL.MapScreen.addPin()}
        hitSlop={sg.space.sm}
        style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
      >
        <Surface
          look={{ ...sg.primaryButton.surface, radius: diameter / 2 }}
          style={{ width: diameter, height: diameter }}
          contentStyle={styles.center}
        >
          <Icon
            name="add"
            size={sg.size.icon.action}
            color={sg.primaryButton.icon.color}
          />
        </Surface>
      </Pressable>
    )
  } else {
    return null
  }
}

const styles = StyleSheet.create({
  addButton: {
    position: "absolute",
    bottom: 30,
    right: 30,
    zIndex: 1,
  },
  pressed: {
    opacity: 0.85,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
})
