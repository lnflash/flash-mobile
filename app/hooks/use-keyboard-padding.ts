import * as React from "react"
import { Keyboard, Platform } from "react-native"
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

const IS_ANDROID = Platform.OS === "android"

/** Close to how long the Android keyboard itself takes to slide. */
const SLIDE_MS = 200

/**
 * Bottom padding that keeps input-at-bottom content above the Android
 * keyboard, given the bottom safe-area inset an ancestor already applies.
 *
 * The app draws edge-to-edge on every Android version (`edgeToEdgeEnabled` in
 * android/gradle.properties), so the height is measured from the physical
 * window edge and includes the navigation-bar band. Any inset already padded by
 * an ancestor (`Screen`'s SafeAreaView, or a sheet's own `insets.bottom`) sits
 * inside that band and is subtracted, or the two would stack.
 *
 * Clamped at 0 so a closed keyboard contributes nothing and the ancestor's
 * inset alone remains. Pure so the arithmetic can be unit-tested without a
 * worklet runtime.
 */
export const keyboardPaddingFor = (
  keyboardHeight: number,
  appliedBottomInset: number,
): number => {
  "worklet"
  return Math.max(keyboardHeight - appliedBottomInset, 0)
}

/**
 * The keyboard's height from the window edge. React Native reports it without
 * the navigation-bar band, so the band is added back while the keyboard is open.
 */
const heightFromWindowEdge = (reportedHeight: number, navigationBar: number): number =>
  reportedHeight > 0 ? reportedHeight + navigationBar : 0

/**
 * Animated bottom padding that keeps input-at-bottom content (chat composer,
 * bottom-sheet form) above the Android keyboard -- including Gboard's
 * suggestion strip. The window does not resize for the keyboard when it is
 * drawn edge-to-edge, so the manifest's `adjustResize` does nothing.
 *
 * It follows React Native's own keyboard events. Since 0.88 `keyboardDidShow`
 * is sent again when an open keyboard changes height, which the suggestion strip
 * does (it appears after the first event). `Keyboard` also listens from the
 * start of the app, so a screen that opens under an open keyboard starts with
 * the right padding.
 *
 * Do not go back to reanimated's `useAnimatedKeyboard`. It only knows about the
 * keyboard while something is subscribed: a screen opened under an open keyboard
 * starts at 0, and one closed with the keyboard open leaves its last height
 * behind for the next subscriber.
 *
 * iOS deliberately contributes nothing: the Screen wrapper's
 * KeyboardAvoidingView behavior="padding" already moves content there, and
 * stacking both would double-shift.
 *
 * @param appliedBottomInset Bottom safe-area inset an ancestor already pads
 *   for. Inside `Screen` that is `useSafeAreaInsets().bottom` (Screen's
 *   SafeAreaView applies it on both platforms). See `keyboardPaddingFor`.
 */
export const useKeyboardPaddingStyle = (appliedBottomInset: number) => {
  const navigationBar = useSafeAreaInsets().bottom
  const height = useSharedValue(
    heightFromWindowEdge(Keyboard.metrics()?.height ?? 0, navigationBar),
  )

  React.useEffect(() => {
    if (!IS_ANDROID) return undefined

    const slideTo = (reportedHeight: number) => {
      height.value = withTiming(heightFromWindowEdge(reportedHeight, navigationBar), {
        duration: SLIDE_MS,
      })
    }
    // The keyboard may have moved between the first render and this effect.
    slideTo(Keyboard.metrics()?.height ?? 0)
    const subscriptions = [
      Keyboard.addListener("keyboardDidShow", (event) =>
        slideTo(event.endCoordinates.height),
      ),
      Keyboard.addListener("keyboardDidHide", () => slideTo(0)),
    ]
    return () => subscriptions.forEach((subscription) => subscription.remove())
  }, [height, navigationBar])

  return useAnimatedStyle(() => {
    if (!IS_ANDROID) return { paddingBottom: 0 }
    return { paddingBottom: keyboardPaddingFor(height.value, appliedBottomInset) }
  })
}

export { Animated }
