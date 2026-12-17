import React from "react"
import { StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"

import { PinDots, PinDotsProps } from "../../app/components/card"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { porcelain } from "../../app/rne-theme/style-guide"

loadLocale("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const LL = i18nObject("en")

const renderDots = (props: Partial<PinDotsProps> = {}) =>
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <PinDots count={0} testID="pin" {...props} />
    </ThemeProvider>,
  )

describe("PinDots", () => {
  it("draws typed and open dots as the screens did", () => {
    renderDots({ count: 2 })
    const dots = screen.getByTestId("pin")
    expect(dots.props.children[0]).toBe("●●")
    expect(dots.props.children[1].props.children).toBe("○○")
  })

  it("six typed digits show six dots and no open ones", () => {
    renderDots({ count: 6 })
    const dots = screen.getByTestId("pin")
    expect(dots.props.children[0]).toBe("●●●●●●")
    expect(dots.props.children[1].props.children).toBe("")
  })

  it("focused rings the row in the accent", () => {
    renderDots({ count: 2, focused: true })
    const row = StyleSheet.flatten(screen.getByTestId("pin-focus").props.style)
    expect(row.borderColor).toBe(porcelain.color.accent)
    expect(row.borderWidth).toBe(porcelain.space.xs / 2)
  })

  it("unfocused has no ring", () => {
    renderDots({ count: 2 })
    expect(screen.queryByTestId("pin-focus")).toBeNull()
  })

  it("pressing the row calls onPress", () => {
    const onPress = jest.fn()
    renderDots({ count: 2, onPress })
    fireEvent.press(screen.getByRole("button", { name: LL.FlashcardV2.pinRow() }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it("with no onPress the row is not a button", () => {
    renderDots({ count: 2 })
    expect(screen.queryByRole("button")).toBeNull()
  })
})
