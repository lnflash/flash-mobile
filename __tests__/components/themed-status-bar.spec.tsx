import * as React from "react"
import { StatusBar } from "react-native"
import { createTheme, ThemeProvider, ThemeMode, useThemeMode } from "@rneui/themed"
import { act, render } from "@testing-library/react-native"

import appTheme from "../../app/rne-theme/theme"
import { FocusedStatusBar, ThemedStatusBar } from "../../app/components/themed-status-bar"

const renderInMode = (mode: ThemeMode) =>
  render(
    <ThemeProvider
      theme={createTheme({
        mode,
        lightColors: appTheme.lightColors,
        darkColors: appTheme.darkColors,
      })}
    >
      <ThemedStatusBar />
    </ThemeProvider>,
  )

type Tree = ReturnType<typeof render>

const barStyleOf = (tree: Tree) => tree.UNSAFE_getByType(StatusBar).props.barStyle

describe("ThemedStatusBar", () => {
  it("uses dark icons on the light theme, so they stay visible on light screens", () => {
    // ENG-609: this was hard-coded to light-content, which put white icons on
    // white screens once Android 15+ stopped painting the black background.
    expect(barStyleOf(renderInMode("light"))).toBe("dark-content")
  })

  it("uses light icons on the dark theme", () => {
    expect(barStyleOf(renderInMode("dark"))).toBe("light-content")
  })

  it("follows a runtime theme switch without remounting", () => {
    // ThemeSyncGraphql calls setMode when the user flips the theme or the OS
    // scheme changes (app/utils/theme-sync.tsx), which is the path users hit.
    let setMode: ((mode: ThemeMode) => void) | undefined

    const ModeProbe: React.FC = () => {
      setMode = useThemeMode().setMode
      return null
    }

    const tree = render(
      <ThemeProvider theme={appTheme}>
        <ThemedStatusBar />
        <ModeProbe />
      </ThemeProvider>,
    )

    expect(barStyleOf(tree)).toBe("dark-content")

    act(() => setMode?.("dark"))

    expect(barStyleOf(tree)).toBe("light-content")
  })

  it("shouts in dev when mounted outside ThemeProvider", () => {
    // The ENG-609 bug lived at the mount site, not in this component: hoisted
    // above ThemeProvider it reads no theme, dark-mode users get dark icons on a
    // black screen, and every assertion above still passes.
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {})

    try {
      render(<ThemedStatusBar />)

      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining("must be rendered inside ThemeProvider"),
      )
    } finally {
      consoleError.mockRestore()
    }
  })
})

describe("FocusedStatusBar", () => {
  // The in-navigator behaviour is driven against a real stack navigator in
  // __tests__/components/screen-status-bar-focus.spec.tsx. This is the other
  // branch: ErrorScreen renders `Screen` above NavigationContainerWrapper, where
  // `useIsFocused` would throw and there is nothing to leak onto anyway.
  it("falls back to an unscoped entry outside a navigator", () => {
    const tree = render(<FocusedStatusBar barStyle="light-content" />)

    const entry = tree.UNSAFE_getByType(StatusBar)

    expect(entry.props.barStyle).toBe("light-content")
  })

  it("passes every StatusBar prop through, not just barStyle", () => {
    const entry = render(<FocusedStatusBar hidden />).UNSAFE_getByType(StatusBar)

    expect(entry.props.hidden).toBe(true)
    expect(entry.props.barStyle).toBeUndefined()
  })
})
