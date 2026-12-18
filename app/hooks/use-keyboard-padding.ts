import { Platform } from "react-native"
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from "react-native-reanimated"

const IS_ANDROID = Platform.OS === "android"

/**
 * Android 15 (API 35) and newer draw the app edge-to-edge by platform rule at
 * our targetSdk, so the hook asks reanimated for the edge-to-edge (translucent)
 * mode there and only there. Read once at module scope: the API level cannot
 * change while the process runs, and the worklet below captures plain values.
 */
const EDGE_TO_EDGE = IS_ANDROID && Number(Platform.Version) >= 35

/**
 * Bottom padding that keeps input-at-bottom content above the Android
 * keyboard, given the bottom safe-area inset an ancestor already applies.
 *
 * `heightIncludesNavigationBar` is the navigation-bar translucent flag the
 * keyboard height was measured with (reanimated's `Keyboard.updateHeight`):
 *
 * - true (edge-to-edge, Android 15+): the height is the IME inset measured
 *   from the physical window edge, so it includes the navigation-bar band.
 *   Any inset already padded by an ancestor (`Screen`'s SafeAreaView, or a
 *   sheet's own `insets.bottom`) sits inside that band and is subtracted, or
 *   the two would stack.
 * - false (Android 14 and older): reanimated has already taken the whole
 *   navigation-bar band out of the height. Whatever covers that band below
 *   the content (reanimated's own root margin, or the ancestor's inset when
 *   the margin is absent) adds up to exactly that band, so the height is the
 *   padding as it stands; subtracting the ancestor's inset again would leave
 *   the composer under the keyboard by that inset.
 *
 * Clamped at 0 so a closed keyboard contributes nothing and the ancestor's
 * inset alone remains. Pure so the arithmetic can be unit-tested without a
 * worklet runtime.
 */
export const keyboardPaddingFor = (
  keyboardHeight: number,
  appliedBottomInset: number,
  heightIncludesNavigationBar: boolean,
): number => {
  "worklet"
  if (!heightIncludesNavigationBar) return Math.max(keyboardHeight, 0)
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
 * Window mode (ENG-570): while the first subscriber is mounted, reanimated
 * takes over keyboard handling on every Android version
 * (`setDecorFitsSystemWindows(false)`), and when the last one unmounts it
 * sets `decorFitsSystemWindows` back to true only if neither translucent flag
 * was set. So the flags are set only on Android 15+, where the window is
 * edge-to-edge anyway.
 * On Android 14 and older they are false: reanimated keeps the app's content
 * between the system bars with a root margin while a screen using this hook
 * is open, and puts the window back the way it was when the screen closes,
 * so the rest of the app keeps its normal (not edge-to-edge) layout.
 * `keyboardPaddingFor` handles the two height conventions.
 *
 * Reanimated's JS (`src/core.ts`, the `EDGE_TO_EDGE || (flag ?? false)`
 * arguments to `subscribeForKeyboardEvents`) forces both flags true on every
 * API level whenever a native module named `RNEdgeToEdge` is registered, which
 * is what installing the `react-native-edge-to-edge` package does. That would
 * silently bring ENG-570 back, so revisit this API gate before adding that
 * package.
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
      paddingBottom: keyboardPaddingFor(
        keyboard.height.value,
        appliedBottomInset,
        EDGE_TO_EDGE,
      ),
    }
  })
}

export { Animated }
