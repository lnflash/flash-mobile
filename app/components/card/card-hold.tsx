import React from "react"
import { StyleSheet, Text, View } from "react-native"

import { PillButton, SgIcon, Surface } from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export type CardHoldAction =
  | { kind: "retry"; onPress: () => void }
  | { kind: "nfc-off"; onPress: () => void }

export type CardHoldProps = {
  /** The line while waiting for the card. */
  line: string
  /** True while the card is being read: the line becomes LL.FlashcardV2.cardKeepHolding(). */
  busy: boolean
  action?: CardHoldAction
  testID: string
}

/**
 * The moment the holder holds the card to the phone: the tap symbol and one
 * line, and only when the screen says so, one button. It never starts a card
 * read; the screen does.
 */
export const CardHold: React.FC<CardHoldProps> = ({ line, busy, action, testID }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const diameter = sg.size.actionHeight
  const look = { ...sg.secondaryButton.surface, radius: diameter / 2 }
  const shownLine =
    action?.kind === "nfc-off"
      ? LL.FlashcardV2.nfcOff()
      : busy
      ? LL.FlashcardV2.cardKeepHolding()
      : line
  const nfcOff = action?.kind === "nfc-off"
  const themed = StyleSheet.create({
    hold: { alignItems: "center", gap: sg.space.xl },
    disc: { height: diameter, width: diameter },
    line: {
      color: sg.color.text,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
      textAlign: "center",
    },
  })

  return (
    <View style={themed.hold} testID={testID}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Surface look={look} style={themed.disc} contentStyle={styles.center}>
          <SgIcon
            name="contactlessCard"
            size={sg.size.icon.more}
            look={sg.secondaryButton.icon}
          />
        </Surface>
      </View>
      <Text
        accessibilityLiveRegion="polite"
        testID={`${testID}-line`}
        style={themed.line}
      >
        {shownLine}
      </Text>
      {!busy && action && (
        <View style={styles.action}>
          <PillButton
            variant="primary"
            glint
            icon={nfcOff ? "alert" : "contactlessCard"}
            label={nfcOff ? LL.FlashcardV2.nfcTurnOn() : LL.FlashcardV2.cardTryAgain()}
            onPress={action.onPress}
            testID={nfcOff ? `${testID}-nfc` : `${testID}-retry`}
          />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  action: { alignSelf: "stretch" },
})
