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

const outerLayout = new Set([
  "flex",
  "flexGrow",
  "flexShrink",
  "flexBasis",
  "alignSelf",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "start",
  "end",
  "zIndex",
  "transform",
  "width",
  "height",
  "minWidth",
  "minHeight",
  "maxWidth",
  "maxHeight",
])
const replacedDecoration = new Set([
  "backgroundColor",
  "borderWidth",
  "borderColor",
  "borderRadius",
  "shadowColor",
  "shadowRadius",
  "shadowOffset",
  "shadowOpacity",
  "elevation",
  "overflow",
])

/** The Home surface supplies the edge and shadow. Keep external placement on
 * its outer frame and the form's padding, row direction and gaps on its contents. */
export function WalletSection({ children, style, testID, sheet }: Props) {
  const guide = useStyleGuide()
  const entries = Object.entries(StyleSheet.flatten(style) ?? {})
  const isPlacement = (key: string) => key.startsWith("margin") || outerLayout.has(key)
  const placement = Object.fromEntries(entries.filter(([key]) => isPlacement(key)))
  const content = Object.fromEntries(
    entries.filter(([key]) => !isPlacement(key) && !replacedDecoration.has(key)),
  )
  return (
    <Surface
      look={sheet ? guide.sheet.surface : guide.list.surface}
      testID={testID}
      style={placement}
      contentStyle={[{ padding: guide.space.xl }, content]}
    >
      {children}
    </Surface>
  )
}
