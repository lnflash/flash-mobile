import React from "react"
import { StyleProp, ViewStyle } from "react-native"
import Svg, { Path } from "react-native-svg"

import type { GlintLook } from "@app/rne-theme/style-guide"

/** The four-point star. At most three show on a screen (docs/style-guide.md). */
const STAR =
  "M12 0C12.7 7.6 16.4 11.3 24 12C16.4 12.7 12.7 16.4 12 24C11.3 16.4 7.6 12.7 0 12C7.6 11.3 11.3 7.6 12 0Z"

type Props = {
  size: number
  look: GlintLook
  style?: StyleProp<ViewStyle>
  testID?: string
}

/** A glint of light: decoration only, hidden from screen readers. */
export const Glint: React.FC<Props> = ({ size, look, style, testID }) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    style={style}
    pointerEvents="none"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    testID={testID}
  >
    <Path
      d={STAR}
      fill={look.fill}
      stroke={look.stroke ?? "none"}
      strokeWidth={look.stroke ? 0.8 : 0}
    />
  </Svg>
)
