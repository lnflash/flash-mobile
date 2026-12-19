import { StyleProp, StyleSheet, ViewStyle } from "react-native"

/**
 * All screen keyboard offsets.
 */
export const offsets = {
  none: 0,
  navigationHeader: 100,
}

/**
 * The variations of keyboard offsets.
 */
export type KeyboardOffsets = keyof typeof offsets

/**
 * All the variations of screens.
 */
export const presets = {
  /**
   * No scrolling. Suitable for full-screen carousels and components
   * which have built-in scrolling like FlatList.
   */
  fixed: {
    outer: {
      flex: 1,
      height: "100%",
    } as ViewStyle,
    inner: {
      justifyContent: "flex-start",
      alignItems: "stretch",
      height: "100%",
      width: "100%",
    } as ViewStyle,
  },

  /**
   * Scrolls. Suitable for forms or other things requiring a keyboard.
   *
   * Pick this one if you don't know which one you want yet.
   */
  scroll: {
    outer: {
      flex: 1,
      height: "100%",
    } as ViewStyle,
    inner: { justifyContent: "flex-start", alignItems: "stretch" } as ViewStyle,
  },
}

/**
 * The variations of screens.
 */
export type ScreenPresets = keyof typeof presets | undefined

/**
 * Is this preset a non-scrolling one?
 *
 * @param preset The preset to check
 */
export function isNonScrolling(preset: ScreenPresets): boolean {
  // any of these things will make you scroll
  return !preset || !preset.length || !presets[preset] || preset === "fixed"
}

/**
 * Makes a style safe to use as a ScrollView's content container.
 *
 * A content container with `flex: 1` or a fixed `height` is pinned to the
 * height of the viewport. Content taller than that still draws past the
 * bottom edge, but the ScrollView measures its content as exactly one
 * viewport tall, so there is nothing to scroll and whatever sits at the end
 * (usually the screen's primary button) cannot be reached. It only shows on
 * the screens and devices where the content outgrows the viewport, which is
 * why it survives testing.
 *
 * What a caller means by `flex: 1` here is "fill the screen when the content
 * is short", and `flexGrow` / `minHeight` say that without capping the
 * height. So translate rather than reject: the short-content layout is
 * unchanged and the tall-content layout scrolls.
 */
export function scrollContentStyle(style: StyleProp<ViewStyle>): ViewStyle {
  const { flex, height, ...rest } = StyleSheet.flatten(style) ?? {}
  const safe: ViewStyle = rest
  if (typeof flex === "number" && flex > 0 && safe.flexGrow === undefined) {
    safe.flexGrow = flex
  }
  if (height !== undefined && safe.minHeight === undefined) {
    safe.minHeight = height
  }
  return safe
}
