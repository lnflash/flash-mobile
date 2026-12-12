import React from "react"
import { StyleSheet, Text } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

/**
 * A formatted amount split for display: the whole part, and the minor units
 * with their separator and anything after them ("J$24,850" and ".00";
 * "24.850" and ",00 €"). An amount without two-digit minor units, such as
 * "2,100 sats", is all whole.
 */
export const splitAmount = (text: string): { whole: string; fraction: string } => {
  const match = /^(.*\d)([.,]\d{2}\D*)$/.exec(text)
  if (!match) return { whole: text, fraction: "" }
  return { whole: match[1], fraction: match[2] }
}

type Props = {
  /** The amount as the app formats it, currency sign included. */
  text: string
  /** Shown in place of the amount while balances are hidden. */
  hidden?: boolean
  testID?: string
  /** The type at this share of its size, for a screen short of room. */
  scale?: number
}

/** What a hidden amount shows. */
export const HIDDEN_AMOUNT = "••••"

/**
 * The big balance: the whole part large, the minor units smaller and muted,
 * digits of equal width so the amount does not jump as it changes, and one
 * line that shrinks to fit a long amount.
 */
export const BigAmount: React.FC<Props> = ({ text, hidden, testID, scale = 1 }) => {
  const sg = useStyleGuide()
  const { whole, fraction } = splitAmount(text)
  return (
    <Text
      testID={testID}
      numberOfLines={1}
      adjustsFontSizeToFit
      maxFontSizeMultiplier={1.2}
      style={[
        styles.amount,
        {
          color: sg.color.balance,
          fontFamily: sg.font.bold,
          fontSize: sg.type.balance.size * scale,
          letterSpacing: sg.type.balance.tracking * scale,
          lineHeight: sg.type.balance.lineHeight * scale,
        },
      ]}
    >
      {hidden ? HIDDEN_AMOUNT : whole}
      {!hidden && fraction !== "" && (
        <Text
          style={{
            color: sg.color.fraction,
            fontSize: sg.type.balanceFraction.size * scale,
            letterSpacing: sg.type.balanceFraction.tracking * scale,
          }}
        >
          {fraction}
        </Text>
      )}
    </Text>
  )
}

const styles = StyleSheet.create({
  amount: {
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
})
