import * as React from "react"
import { View } from "react-native"
import { useIsFocused } from "@react-navigation/native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Animated, useKeyboardPaddingStyle } from "@app/hooks/use-keyboard-padding"

type Props = {
  /** The screen has no safe-area wrapper, so nothing pads the bottom inset. */
  unsafe?: boolean
  children: React.ReactNode
}

const KeyboardFollowingFooter: React.FC<Props> = ({ unsafe, children }) => {
  const insets = useSafeAreaInsets()
  const keyboardPadding = useKeyboardPaddingStyle(unsafe ? 0 : insets.bottom)
  return <Animated.View style={keyboardPadding}>{children}</Animated.View>
}

/**
 * The pinned footer of a scrolling screen. On iOS the KeyboardAvoidingView
 * around the screen lifts it; on Android it pads itself by the keyboard, less
 * the bottom inset the safe-area wrapper already applies.
 *
 * It subscribes to the keyboard only while its screen is focused. The
 * subscription changes how the whole window handles the keyboard (see
 * use-keyboard-padding.ts), and a screen stays mounted under the ones opened
 * above it, which must keep their own keyboard behaviour.
 *
 * Jest swaps this file for a plain View (jest.setup-screen-footer.js): the
 * keyboard subscription needs reanimated's native half.
 */
export const ScreenFooter: React.FC<Props> = ({ unsafe, children }) => {
  const isFocused = useIsFocused()
  if (!isFocused) return <View>{children}</View>
  return <KeyboardFollowingFooter unsafe={unsafe}>{children}</KeyboardFollowingFooter>
}
