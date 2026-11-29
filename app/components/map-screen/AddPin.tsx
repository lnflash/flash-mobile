import React from "react"
import { StyleSheet, Text } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"

import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "@app/components/style-guide/surface"

type Props = {
  visible: boolean
}

/**
 * The instruction shown while the map is armed for pin placement. It floats
 * over the map, so it sits on a quiet prompt surface that stays legible over
 * any tiles.
 */
export const AddPin: React.FC<Props> = ({ visible }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()

  if (visible) {
    return (
      <Surface
        look={sg.prompt.surface}
        style={[styles.addPinContainer, { backgroundColor: sg.nameCard.field.fill }]}
        contentStyle={[
          styles.center,
          {
            paddingVertical: sg.space.lg,
            paddingHorizontal: sg.space.page * 2,
          },
        ]}
      >
        <Text
          style={[
            styles.label,
            {
              color: sg.color.text,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.label.size,
            },
          ]}
        >
          {LL.MapScreen.addPin()}
        </Text>
      </Surface>
    )
  } else {
    return null
  }
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  label: { textAlign: "center" },
  addPinContainer: {
    position: "absolute",
    top: 90,
    zIndex: 1,
    minHeight: 48,
  },
})
