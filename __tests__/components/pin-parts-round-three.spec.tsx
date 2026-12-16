/**
 * The card PIN parts, round three: the field sits in the middle of the screen
 * and its dots are centred, and the pad can type a decimal point, fit a short
 * phone and show that it is resting.
 */
import React from "react"
import { StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen, within } from "@testing-library/react-native"

import { PinPad } from "../../app/components/card/PinPad"
import { PinDots } from "../../app/components/card/pin-dots"
import { Surface } from "../../app/components/style-guide"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { porcelain } from "../../app/rne-theme/style-guide"

loadLocale("en")

jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../app/i18n/i18n-util").i18nObject("en") }),
}))

const LL = i18nObject("en")

const themed = (children: React.ReactElement) => (
  <ThemeProvider theme={createTheme({ mode: "light" })}>{children}</ThemeProvider>
)

const padHandlers = () => ({
  onDigit: jest.fn(),
  onBackspace: jest.fn(),
  onClear: jest.fn(),
})

describe("PinDots", () => {
  it("the PIN field sits in the middle and its dots are centred", () => {
    render(themed(<PinDots count={2} focused testID="x" />))

    const frame = StyleSheet.flatten(screen.getByTestId("x-focus").props.style)
    expect(frame.alignSelf).toBe("center")

    const surface = screen.UNSAFE_getByType(Surface)
    const content = StyleSheet.flatten(surface.props.contentStyle)
    expect(content.justifyContent).toBe("center")
  })

  it("muted fades the PIN field and it still calls onPress", () => {
    const onPress = jest.fn()
    render(themed(<PinDots count={2} focused muted onPress={onPress} testID="x" />))

    const frame = StyleSheet.flatten(screen.getByTestId("x-focus").props.style)
    expect(frame.opacity).toBe(porcelain.disabledOpacity)

    fireEvent.press(screen.getByTestId("x-focus"))
    expect(onPress).toHaveBeenCalledTimes(1)
  })
})

describe("PinPad", () => {
  it("onDecimal draws a decimal key in place of Clear and calls it", () => {
    const onDecimal = jest.fn()
    const onClear = jest.fn()
    render(
      themed(
        <PinPad
          onDigit={jest.fn()}
          onBackspace={jest.fn()}
          onClear={onClear}
          onDecimal={onDecimal}
        />,
      ),
    )

    expect(screen.getByTestId("pin-decimal")).toBeTruthy()
    expect(screen.queryByTestId("pin-clear")).toBeNull()

    fireEvent.press(screen.getByTestId("pin-decimal"))
    expect(onDecimal).toHaveBeenCalledTimes(1)
    expect(onClear).not.toHaveBeenCalled()
    expect(screen.getByTestId("pin-decimal").props.accessibilityLabel).toBe(
      LL.FlashcardV2.pinPadDecimal(),
    )
  })

  it("keyHeight sets the key cells and keeps the faces apart", () => {
    render(themed(<PinPad {...padHandlers()} keyHeight={48} />))

    const key = screen.getByTestId("pin-1")
    expect(StyleSheet.flatten(key.props.style).height).toBe(48)

    const face = within(key).UNSAFE_getByType(Surface)
    const faceStyle = StyleSheet.flatten(face.props.style)
    expect(faceStyle.width).toBe(48 - porcelain.space.sm)
    expect(faceStyle.height).toBe(48 - porcelain.space.sm)
  })

  it("disabled keys call nothing and the pad is faded", () => {
    const { onDigit, onBackspace, onClear } = padHandlers()
    render(
      themed(
        <PinPad onDigit={onDigit} onBackspace={onBackspace} onClear={onClear} disabled />,
      ),
    )

    fireEvent.press(screen.getByTestId("pin-1"))
    fireEvent.press(screen.getByTestId("pin-clear"))
    fireEvent.press(screen.getByTestId("pin-backspace"))
    expect(onDigit).not.toHaveBeenCalled()
    expect(onClear).not.toHaveBeenCalled()
    expect(onBackspace).not.toHaveBeenCalled()

    const key = screen.getByTestId("pin-1")
    expect(key.props.accessibilityState.disabled).toBe(true)

    let pad = key.parent
    while (
      pad &&
      StyleSheet.flatten(pad.props.style)?.opacity !== porcelain.disabledOpacity
    ) {
      pad = pad.parent
    }
    expect(pad).not.toBeNull()
  })

  it("without the new props the pad is as before", () => {
    render(themed(<PinPad {...padHandlers()} />))

    expect(StyleSheet.flatten(screen.getByTestId("pin-1").props.style).height).toBe(72)
    expect(screen.getByTestId("pin-clear")).toBeTruthy()
  })
})
