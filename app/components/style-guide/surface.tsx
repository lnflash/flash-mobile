import React from "react"
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native"
import LinearGradient from "react-native-linear-gradient"

import { gradientPoints, SurfaceLook } from "@app/rne-theme/style-guide"

type Props = {
  look: SurfaceLook
  /**
   * Size and placement of the surface. Padding belongs in `contentStyle`.
   *
   * A surface centred in a column needs its height here, or a row around it:
   * its layers grow to fill, so without one it takes all the height on offer.
   */
  style?: StyleProp<ViewStyle>
  /** Layout of what sits on the surface. */
  contentStyle?: StyleProp<ViewStyle>
  /** Drawn above the fill and below the content, such as a sheen. */
  backdrop?: React.ReactNode
  children?: React.ReactNode
  testID?: string
}

/**
 * The style guide's one surface: a fill or gradient, a 1-point edge, edge
 * highlights drawn inside, and depth from layered shadows outside.
 *
 * Three layers, because a view that clips its content also clips its own
 * shadow, and an inset shadow is painted under a view's children: the outer
 * view casts the shadows, the middle one clips the fill and the content to
 * the corners, and a last view on top draws the edge and its highlights.
 */
export const Surface: React.FC<Props> = ({
  look,
  style,
  contentStyle,
  backdrop,
  children,
  testID,
}) => {
  const radius = { borderRadius: look.radius }
  return (
    <View
      style={[radius, look.shadow ? { boxShadow: look.shadow } : null, style]}
      testID={testID}
    >
      <View
        style={[styles.clip, radius, look.fill ? { backgroundColor: look.fill } : null]}
      >
        {look.gradient && (
          <LinearGradient
            colors={look.gradient.colors}
            locations={look.gradient.locations}
            {...gradientPoints(look.gradient.angle)}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        )}
        {backdrop}
        <View style={[styles.content, contentStyle]}>{children}</View>
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            radius,
            styles.edge,
            { borderColor: look.borderColor },
            look.inset ? { boxShadow: look.inset } : null,
          ]}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  clip: {
    flexGrow: 1,
    overflow: "hidden",
  },
  content: {
    flexGrow: 1,
  },
  edge: {
    borderWidth: 1,
  },
})
