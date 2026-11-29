import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { Glint } from "./glint"
import { Surface } from "./surface"

type Props = {
  /** The picture of the card, drawn at the style guide's card-picture size. */
  picture: React.ReactNode
  /** The card's amount, or a word when there is no amount to show. */
  text: string
  accessibilityLabel: string
  onPress: () => void
  /** Reads the card again. */
  onLongPress?: () => void
  /** Names the long press for screen readers, which offer it as an action. */
  longPressLabel?: string
  testID?: string
}

/** The card pill: the picture of the attached card and what it holds. */
export const CardPill: React.FC<Props> = ({
  picture,
  text,
  accessibilityLabel,
  onPress,
  onLongPress,
  longPressLabel,
  testID,
}) => {
  const sg = useStyleGuide()
  const pic = sg.size.cardPicture
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityActions={
        onLongPress && longPressLabel
          ? [{ name: "refresh", label: longPressLabel }]
          : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "refresh") onLongPress?.()
      }}
      testID={testID}
      style={({ pressed }) => [pressed && styles.pressed]}
    >
      <Surface
        look={sg.cardPill.surface}
        style={{ height: sg.size.cardPillHeight }}
        contentStyle={[
          styles.row,
          { gap: sg.space.md, paddingLeft: sg.space.sm, paddingRight: sg.space.xl },
        ]}
      >
        <View>
          <View
            style={{
              width: pic.width,
              height: pic.height,
              borderRadius: pic.radius,
              boxShadow: sg.cardPill.pictureShadow,
            }}
          >
            <View
              style={[styles.clip, { borderRadius: pic.radius }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {picture}
            </View>
          </View>
          <Glint
            size={sg.size.glint.picture}
            look={sg.cardPill.glint}
            style={styles.glint}
            testID="card-pill-glint"
          />
        </View>
        <Text
          numberOfLines={1}
          style={{
            color: sg.color.text,
            fontFamily: sg.font.semibold,
            fontSize: sg.type.label.size,
            fontVariant: ["tabular-nums"],
          }}
        >
          {text}
        </Text>
      </Surface>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.85,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  clip: {
    flex: 1,
    overflow: "hidden",
  },
  glint: {
    position: "absolute",
    top: -4,
    right: -3,
  },
})
