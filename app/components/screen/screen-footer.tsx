import * as React from "react"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Animated, useKeyboardPaddingStyle } from "@app/hooks/use-keyboard-padding"

type Props = {
  /** The screen has no safe-area wrapper, so nothing pads the bottom inset. */
  unsafe?: boolean
  children: React.ReactNode
}

/**
 * The pinned footer of a scrolling screen. On iOS the KeyboardAvoidingView
 * around the screen lifts it; on Android it pads itself by the keyboard, less
 * the bottom inset the safe-area wrapper already applies. Its own component
 * so that only screens with a footer subscribe to the keyboard (see
 * use-keyboard-padding.ts for what that subscription does to the window).
 *
 * Jest swaps this file for a plain View (jest.setup-screen-footer.js): the
 * keyboard subscription needs reanimated's native half.
 */
export const ScreenFooter: React.FC<Props> = ({ unsafe, children }) => {
  const insets = useSafeAreaInsets()
  const keyboardPadding = useKeyboardPaddingStyle(unsafe ? 0 : insets.bottom)
  return <Animated.View style={keyboardPadding}>{children}</Animated.View>
}
