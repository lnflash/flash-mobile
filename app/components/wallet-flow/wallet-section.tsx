import React from "react"
import { StyleSheet, StyleProp, ViewStyle } from "react-native"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  children: React.ReactNode
  style?: StyleProp<ViewStyle>
  testID?: string
  sheet?: boolean
}

/** A section in a wallet form or account sheet. Keep its original placement
 * outside the guide's surface and its field/row layout inside the edge. */
export function WalletSection({ children, style, testID, sheet }: Props) {
  const guide = useStyleGuide()
  const {
    margin, marginTop, marginRight, marginBottom, marginLeft,
    marginHorizontal, marginVertical, marginStart, marginEnd,
    flex, flexGrow, flexShrink, flexBasis, alignSelf, width, maxWidth, minWidth, height, minHeight, maxHeight,
    backgroundColor, borderWidth, borderColor, borderRadius, shadowColor, shadowRadius,
    shadowOffset, shadowOpacity, elevation, overflow, ...layout
  } = StyleSheet.flatten(style) || {}

  return (
    <Surface
      look={sheet ? guide.sheet.surface : guide.list.surface}
      testID={testID}
      style={{
        margin, marginTop, marginRight, marginBottom, marginLeft,
        marginHorizontal, marginVertical, marginStart, marginEnd,
        flex, flexGrow, flexShrink, flexBasis, alignSelf, width, maxWidth, minWidth, height, minHeight, maxHeight,
      }}
      contentStyle={[{ padding: guide.space.xl }, layout]}
    >
      {children}
    </Surface>
  )
}
