import React from "react"
import { StyleProp, ViewStyle } from "react-native"
import Animated, { FadeInDown } from "react-native-reanimated"
import { TEXT_DELAY_MS } from "./config"

export const SuccessTextAnimation = ({
  children,
  style,
}: {
  children: React.ReactNode
  /** Size and placement of the animated wrapper, such as `alignSelf: "stretch"`. */
  style?: StyleProp<ViewStyle>
}) => {
  return (
    <Animated.View style={style} entering={FadeInDown.duration(280).delay(TEXT_DELAY_MS)}>
      {children}
    </Animated.View>
  )
}
