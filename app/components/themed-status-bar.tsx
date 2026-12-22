import { NavigationContext, useIsFocused } from "@react-navigation/native"
import { useTheme, useThemeMode } from "@rneui/themed"
import * as React from "react"
import { StatusBar, StatusBarProps } from "react-native"

/**
 * A StatusBar entry scoped to the route that owns it (ENG-609).
 *
 * React Native's StatusBar stack is mount-ordered and last-mounted-wins: an
 * entry is pushed on mount and popped only on unmount. The stack navigator keeps
 * routes below the top mounted, so an entry that lives as long as its component
 * leaks onto every screen pushed afterwards — the scanner's `light-content`
 * following you into a white send-details screen, which is the ENG-609 symptom
 * all over again. Rendering only while the route is focused keeps the override
 * scoped to the screen that asked for it.
 *
 * Every per-screen override goes through this, not through a bare `StatusBar`:
 * `Screen`'s `statusBar` prop, and the one screen that pushes its own entry
 * directly because it doesn't route through `Screen`'s props (FeaturedProfileView
 * has no `Screen` at all).
 *
 * `useIsFocused` throws outside a navigator, and ErrorScreen renders `Screen`
 * above NavigationContainerWrapper, so fall back to an unscoped entry when there
 * is no navigation context — there is nothing to leak onto there. Reading the
 * context is also what decides it: `useContext` is unconditional, the hook that
 * throws is behind the branch.
 */
const FocusScopedStatusBar: React.FC<StatusBarProps> = (props) =>
  useIsFocused() ? <StatusBar {...props} /> : null

export const FocusedStatusBar: React.FC<StatusBarProps> = (props) => {
  const isInsideNavigator = React.useContext(NavigationContext) !== undefined

  return isInsideNavigator ? (
    <FocusScopedStatusBar {...props} />
  ) : (
    <StatusBar {...props} />
  )
}

/**
 * Status-bar icon tint, taken from the active theme.
 *
 * The app is edge-to-edge on every Android version (`edgeToEdgeEnabled` in
 * android/gradle.properties), so the bar is always transparent and shows the
 * app's own content underneath: there is no background left to paint, and React
 * Native 0.87 removed the prop that painted it. What remains is the tint, which
 * has to follow the theme or the icons vanish into the page (ENG-609). The same
 * goes for iOS dark mode, where an undefined barStyle gives dark icons on a dark
 * background.
 *
 * FeaturedProfileView owns a dark header (#0a0a0a) and pushes its own
 * light-content entry via FocusedStatusBar, so it is unaffected.
 *
 * Must be rendered inside ThemeProvider — it reads the theme.
 */
export const ThemedStatusBar: React.FC = () => {
  const { theme } = useTheme()
  const { mode } = useThemeMode()

  if (__DEV__ && !theme) {
    // Not a style nit: outside ThemeProvider the rneui context falls back to its
    // default, mode is undefined, and dark-theme users silently get dark icons on
    // a black screen again — exactly the ENG-609 bug, with the unit tests green.
    // eslint-disable-next-line no-console
    console.error(
      "ThemedStatusBar must be rendered inside ThemeProvider — it reads the theme mode (ENG-609).",
    )
  }

  return (
    <StatusBar barStyle={mode === "dark" ? "light-content" : "dark-content"} />
  )
}
