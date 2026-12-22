import { Platform } from "react-native"
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from "react-native-reanimated"

const IS_ANDROID = Platform.OS === "android"

/**
 * The app draws edge-to-edge on every Android version (`edgeToEdgeEnabled` in
 * android/gradle.properties), so the hook always asks reanimated for the
 * edge-to-edge (translucent) mode there.
 */
const EDGE_TO_EDGE = IS_ANDROID

/**
 * Bottom padding that keeps input-at-bottom content above the Android
 * keyboard, given the bottom safe-area inset an ancestor already applies.
 *
 * Edge-to-edge, the height is the IME inset measured from the physical window
 * edge, so it includes the navigation-bar band. Any inset already padded by an
 * ancestor (`Screen`'s SafeAreaView, or a sheet's own `insets.bottom`) sits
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
 * Animated bottom padding that keeps input-at-bottom content (chat composer,
 * bottom-sheet form) above the Android keyboard -- including Gboard's
 * suggestion strip.
 *
 * Why not Keyboard.addListener: Android 15+ enforces edge-to-edge for
 * targetSdk 35 (and Android 16 removes the opt-out for targetSdk 36), which
 * makes the manifest's `adjustResize` a no-op. The first attempt padded by
 * `keyboardDidShow`'s endCoordinates.height, which was close but wrong twice
 * over -- the suggestion strip appears AFTER the show event without firing
 * another one, so the IME grows ~50px and the composer ends up underneath the
 * strip (found on a Pixel during #716 device testing).
 *
 * Reanimated's useAnimatedKeyboard reads the IME window insets continuously
 * on the UI thread, so the padding tracks every keyboard height change,
 * suggestion strip included.
 *
 * Window mode (ENG-570): when the last subscriber unmounts, reanimated sets
 * `decorFitsSystemWindows` back to true only if neither translucent flag was
 * set. Both are set, so the window stays edge-to-edge as React Native left it.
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
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: EDGE_TO_EDGE,
    isNavigationBarTranslucentAndroid: EDGE_TO_EDGE,
  })

  return useAnimatedStyle(() => {
    if (!IS_ANDROID) return { paddingBottom: 0 }
    return {
      paddingBottom: keyboardPaddingFor(keyboard.height.value, appliedBottomInset),
    }
  })
}

export { Animated }
