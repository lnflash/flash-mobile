import React from "react"
import { Pressable, StyleSheet, Text } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"

import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "@app/components/style-guide/surface"

type Props = {
  onRefresh: () => void
}

/**
 * The map's refresh control. It floats over arbitrary map tiles, so it sits
 * on its own surface rather than on the map's colours, and keeps the visible
 * Refresh word beside its symbol.
 */
export const RefreshButton: React.FC<Props> = ({ onRefresh }) => {
  const sg = useStyleGuide()

  return (
    <Pressable
      onPress={onRefresh}
      accessibilityRole="button"
      accessibilityLabel="Refresh"
      hitSlop={sg.space.sm}
      style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}
    >
      <Surface
        look={sg.secondaryButton.surface}
        style={{ minHeight: sg.size.headerButton }}
        contentStyle={[
          styles.content,
          { gap: sg.space.sm, paddingHorizontal: sg.space.page },
        ]}
      >
        <Icon
          name="refresh"
          size={sg.size.icon.row}
          color={sg.secondaryButton.icon.color}
        />
        <Text
          style={{
            color: sg.secondaryButton.text,
            fontFamily: sg.font.semibold,
            fontSize: sg.type.label.size,
          }}
        >
          Refresh
        </Text>
      </Surface>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  refresh: {
    position: "absolute",
    top: 90,
    zIndex: 1,
  },
  pressed: {
    opacity: 0.85,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
})
