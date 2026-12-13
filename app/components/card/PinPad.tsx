import React from "react"
import { TextStyle, TouchableOpacity, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"

import { Surface } from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  onDigit: (digit: string) => void
  onBackspace: () => void
  /** Without it the bottom-left cell stays empty, as on the app's PIN lock. */
  onClear?: () => void
}

/**
 * A numeric pad for the card PIN, ported from flash-pos's `PinPad` so the two
 * apps ask for the PIN the same way. Self-contained: the caller renders the
 * masked entry and owns the confirm.
 *
 * Each key keeps its whole cell as its touch target; the round face drawn in
 * it is the style guide's secondary button surface, so the keys read the same
 * on Porcelain and Obsidian. A press fades the key; there is no Android
 * ripple, which ignores the round face and draws a square.
 *
 * The app's own PIN lock (pin-screen.tsx) uses it too, without Clear.
 */
export const PinPad: React.FC<Props> = ({ onDigit, onBackspace, onClear }) => {
  const styles = useStyles()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()

  // A plain testID: `testProps` would label each key with its id, and a
  // screen reader would say "pin-1". A digit is read as itself.
  const key = ({ id, label, spoken, onPress }: KeySpec) => (
    <TouchableOpacity
      key={id}
      style={styles.key}
      onPress={onPress}
      testID={`pin-${id}`}
      accessibilityRole="button"
      accessibilityLabel={spoken}
    >
      <Surface
        look={guide.secondaryButton.surface}
        style={styles.face}
        contentStyle={styles.faceContent}
      >
        <Text type="h02" style={styles.label}>
          {label}
        </Text>
      </Surface>
    </TouchableOpacity>
  )
  const digit = (d: string) =>
    key({ id: d, label: d, spoken: d, onPress: () => onDigit(d) })

  return (
    <View style={styles.pad}>
      <View style={styles.row}>{["1", "2", "3"].map(digit)}</View>
      <View style={styles.row}>{["4", "5", "6"].map(digit)}</View>
      <View style={styles.row}>{["7", "8", "9"].map(digit)}</View>
      <View style={styles.row}>
        {onClear ? (
          key({
            id: "clear",
            label: "C",
            spoken: LL.FlashcardV2.pinPadClear(),
            onPress: onClear,
          })
        ) : (
          <View style={styles.key} testID="pin-empty" />
        )}
        {digit("0")}
        {key({
          id: "backspace",
          label: "⌫",
          spoken: LL.FlashcardV2.pinPadDelete(),
          onPress: onBackspace,
        })}
      </View>
    </View>
  )
}

type KeySpec = {
  /** `pin-<id>` is the key's testID. */
  id: string
  /** What the key shows. */
  label: string
  /** What a screen reader says for it. */
  spoken: string
  onPress: () => void
}

/** Equal-width digits (style guide rule 8). */
const TABULAR_NUMS: TextStyle["fontVariant"] = ["tabular-nums"]

const useStyles = makeStyles(({ mode }) => {
  const guide = styleGuideFor(mode)
  return {
    pad: {
      marginHorizontal: guide.space.page,
    },
    row: {
      flexDirection: "row",
      justifyContent: "space-between",
    },
    key: {
      flex: 1,
      height: 72,
      alignItems: "center",
      justifyContent: "center",
    },
    // A round face inside the key's cell: the cell, not the face, takes the
    // touch, so the pad's hit areas are as they were.
    face: {
      width: guide.size.actionHeight,
      height: guide.size.actionHeight,
    },
    faceContent: {
      alignItems: "center",
      justifyContent: "center",
    },
    label: {
      color: guide.secondaryButton.text,
      fontFamily: guide.font[guide.secondaryButton.weight],
      fontVariant: TABULAR_NUMS,
    },
  }
})
