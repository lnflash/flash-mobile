import React from "react"
import Animated, { ZoomIn } from "react-native-reanimated"
import { ANIMATION_DELAY, ANIMATION_DURATION } from "./config"

/** A quick pop for a success that is not the Flash mark, such as a card's art. */
export const SuccessIconAnimation = ({ children }: { children: React.ReactNode }) => {
  return (
    <Animated.View
      entering={ZoomIn.duration(ANIMATION_DURATION)
        .springify()
        .damping(14)
        .delay(ANIMATION_DELAY)}
    >
      {children}
    </Animated.View>
  )
}
