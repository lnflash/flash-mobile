import React from "react"
import { StyleProp, ViewStyle } from "react-native"
import Animated, { ZoomInEasyUp } from "react-native-reanimated"
import { ANIMATION_DELAY, ANIMATION_DURATION } from "./config"

export const SuccessTextAnimation = ({
  children,
  style,
}: {
  children: React.ReactNode
  /** Size and placement of the animated wrapper, such as `alignSelf: "stretch"`. */
  style?: StyleProp<ViewStyle>
}) => {
  return (
    <Animated.View
      style={style}
      entering={ZoomInEasyUp.duration(ANIMATION_DURATION)
        .springify()
        .delay(ANIMATION_DELAY)}
    >
      {children}
    </Animated.View>
  )
}
