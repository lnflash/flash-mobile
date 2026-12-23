import * as React from "react"
import { NavigationContext, useIsFocused } from "@react-navigation/native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Animated, useKeyboardPaddingStyle } from "@app/hooks/use-keyboard-padding"

type Props = {
  /** The screen has no safe-area wrapper, so nothing pads the bottom inset. */
  unsafe?: boolean
}

const Spacer: React.FC<Props> = ({ unsafe }) => {
  const insets = useSafeAreaInsets()
  const keyboardPadding = useKeyboardPaddingStyle(unsafe ? 0 : insets.bottom)
  return <Animated.View testID="keyboard-spacer" style={keyboardPadding} />
}

const FocusedSpacer: React.FC<Props> = (props) =>
  useIsFocused() ? <Spacer {...props} /> : null

/**
 * Android only: an empty view at the bottom of a screen that grows with the
 * keyboard, so that the content above it shrinks and stays in reach. The window
 * itself no longer resizes when it is drawn edge-to-edge. iOS has the
 * KeyboardAvoidingView around the screen for this.
 *
 * It listens to the keyboard only while its screen is focused, because a screen
 * stays mounted under the ones opened above it. It is a sibling of the content
 * and not a wrapper, so that a change of focus never remounts the content.
 *
 * `useIsFocused` throws outside a navigator, and ErrorScreen renders `Screen`
 * above the navigation container, so the context decides (as FocusedStatusBar
 * does).
 */
export const KeyboardSpacer: React.FC<Props> = (props) => {
  const isInsideNavigator = React.useContext(NavigationContext) !== undefined
  return isInsideNavigator ? <FocusedSpacer {...props} /> : null
}
