import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { SgIcon, Surface } from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export type PinDotsProps = {
  /** Digits typed so far. */
  count: number
  focused?: boolean
  /** Drawn faded: the keys type elsewhere just now. Still pressable when `onPress` is given. */
  muted?: boolean
  /** Given: the row is a button that takes the keys. */
  onPress?: () => void
  testID: string
}

/**
 * The card PIN row: the shield, the digits typed as filled dots and the places
 * still open. The dots keep the text structure the screens drew by hand.
 */
export const PinDots: React.FC<PinDotsProps> = ({
  count,
  focused = false,
  muted = false,
  onPress,
  testID,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const ring = sg.space.xs / 2

  const frame = focused ? { borderColor: sg.color.accent, borderWidth: ring } : undefined

  const surface = (
    <Surface
      look={sg.cardPill.surface}
      style={{ height: sg.size.cardPillHeight }}
      contentStyle={[
        styles.content,
        { gap: sg.space.md, paddingHorizontal: sg.space.xl },
      ]}
    >
      <SgIcon name="shield" size={sg.size.icon.more} look={sg.headerIcon} />
      <Text
        testID={testID}
        accessibilityLabel={LL.FlashcardV2.pinEntered({ count })}
        style={{
          color: sg.color.text,
          fontFamily: sg.font.semibold,
          fontSize: sg.type.label.size * 1.6,
          fontVariant: ["tabular-nums"],
          letterSpacing: sg.space.sm,
        }}
      >
        {"●".repeat(count)}
        <Text style={{ color: sg.color.textMuted }}>
          {"○".repeat(Math.max(0, 4 - count))}
        </Text>
      </Text>
    </Surface>
  )

  const frameStyle = [
    styles.row,
    { borderRadius: sg.cardPill.surface.radius + ring },
    frame,
    muted ? { opacity: sg.disabledOpacity } : undefined,
  ]
  const focusID = focused ? `${testID}-focus` : undefined

  if (!onPress) {
    return (
      <View testID={focusID} style={frameStyle}>
        {surface}
      </View>
    )
  }

  return (
    <Pressable
      testID={focusID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={LL.FlashcardV2.pinRow()}
      style={frameStyle}
    >
      {surface}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { alignSelf: "center" },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
})
