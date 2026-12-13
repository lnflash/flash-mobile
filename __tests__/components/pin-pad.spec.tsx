/**
 * The PIN pad, shared by the eCash card PIN screen and the app's own PIN lock
 * (ENG-934). Every key fades on press: no library Button, no native feedback
 * touchable, no Android ripple, which ignores the round face and paints a
 * square. Every key has a face in both themes, and Clear shows only where the
 * caller asks for it.
 */
import * as React from "react"
import { StyleSheet, TouchableNativeFeedback, TouchableOpacity } from "react-native"
import { Button } from "@rneui/base"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"
import type { ReactTestInstance } from "react-test-renderer"

import { PinPad } from "../../app/components/card/PinPad"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { styleGuideFor } from "../../app/rne-theme/style-guide"
import appTheme from "../../app/rne-theme/theme"

loadLocale("en")
const LL = i18nObject("en")

jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../app/i18n/i18n-util").i18nObject("en") }),
}))

type Mode = "light" | "dark"
const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]

const themed = (children: React.ReactElement, mode: Mode = "light") => (
  <ThemeProvider
    theme={createTheme({
      mode,
      lightColors: appTheme.lightColors,
      darkColors: appTheme.darkColors,
    })}
  >
    {children}
  </ThemeProvider>
)

const renderPad = (withClear: boolean, mode: Mode = "light") => {
  const handlers = {
    onDigit: jest.fn(),
    onBackspace: jest.fn(),
    onClear: withClear ? jest.fn() : undefined,
  }
  render(themed(<PinPad {...handlers} />, mode))
  return handlers
}

/** The colours a key's round face is painted with: its gradient, or its fill. */
const faceColours = (key: ReactTestInstance): string[] => {
  const gradient = key.findAll((n) => Array.isArray(n.props.colors))
  if (gradient.length > 0) return gradient[0].props.colors
  return key
    .findAll((n) => Boolean(StyleSheet.flatten(n.props.style)?.backgroundColor))
    .map((n) => StyleSheet.flatten(n.props.style).backgroundColor as string)
}

/** What the style guide says a secondary button's face is painted with. */
const expectedFace = (mode: Mode): string[] => {
  const look = styleGuideFor(mode).secondaryButton.surface
  return look.fill ? [look.fill] : look.gradient?.colors ?? []
}

describe("PinPad", () => {
  it("every key fades on press: no library Button, no native feedback, no ripple", () => {
    renderPad(true)

    expect(screen.UNSAFE_queryAllByType(Button)).toHaveLength(0)
    expect(screen.UNSAFE_queryAllByType(TouchableNativeFeedback)).toHaveLength(0)
    expect(
      screen.UNSAFE_root.findAll((n) => n.props.android_ripple !== undefined),
    ).toHaveLength(0)
    const touchables = screen.UNSAFE_getAllByType(TouchableOpacity)
    expect(touchables.map((t) => t.props.testID).sort()).toEqual(
      [...DIGITS, "clear", "backspace"].map((id) => `pin-${id}`).sort(),
    )
  })
  ;(["light", "dark"] as const).forEach((mode) => {
    it(`every key has a face in ${mode} mode`, () => {
      renderPad(true, mode)
      const expected = expectedFace(mode)
      expect(expected.length).toBeGreaterThan(0)
      ;[...DIGITS, "clear", "backspace"].forEach((id) => {
        const colours = faceColours(screen.getByTestId(`pin-${id}`))
        expect(colours).toEqual(expected)
        for (const c of colours) expect(c).toMatch(/^(#|rgb)/)
      })
    })
  })

  it("the light and dark faces differ, so neither theme draws a blank key", () => {
    expect(expectedFace("light")).not.toEqual(expectedFace("dark"))
  })

  it("on the eCash card pad, Clear still shows and each key calls its handler", () => {
    const { onDigit, onBackspace, onClear } = renderPad(true)

    expect(screen.queryByTestId("pin-empty")).toBeNull()
    const clear = screen.getByTestId("pin-clear")
    expect(clear.props.accessibilityLabel).toBe(LL.FlashcardV2.pinPadClear())
    expect(screen.getByText("C")).toBeTruthy()

    DIGITS.forEach((d) => fireEvent.press(screen.getByTestId(`pin-${d}`)))
    expect(onDigit.mock.calls.map(([d]) => d)).toEqual(DIGITS)
    fireEvent.press(clear)
    expect(onClear).toHaveBeenCalledTimes(1)
    fireEvent.press(screen.getByTestId("pin-backspace"))
    expect(onBackspace).toHaveBeenCalledTimes(1)
  })

  it("without onClear the bottom-left cell is empty and not a button", () => {
    const { onBackspace } = renderPad(false)

    expect(screen.queryByTestId("pin-clear")).toBeNull()
    expect(screen.queryByText("C")).toBeNull()
    const empty = screen.getByTestId("pin-empty")
    expect(empty.props.accessibilityRole).toBeUndefined()
    expect(empty.children).toHaveLength(0)

    const back = screen.getByTestId("pin-backspace")
    expect(back.props.accessibilityLabel).toBe("Delete")
    expect(screen.getByText("⌫")).toBeTruthy()
    fireEvent.press(back)
    expect(onBackspace).toHaveBeenCalledTimes(1)
  })
})
