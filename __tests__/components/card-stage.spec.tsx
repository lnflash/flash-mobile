import React from "react"
import { StyleProp, StyleSheet, ViewStyle } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen, within } from "@testing-library/react-native"

import { CardStage, CardStageProps } from "../../app/components/card"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { obsidian, porcelain } from "../../app/rne-theme/style-guide"

loadLocale("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const renderStage = (mode: "light" | "dark", props: Partial<CardStageProps> = {}) =>
  render(
    <ThemeProvider theme={createTheme({ mode })}>
      <CardStage accessibilityLabel="eCash Card" testID="stage" {...props} />
    </ThemeProvider>,
  )

const flat = (style: unknown): ViewStyle =>
  StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {}

describe("CardStage", () => {
  it("shows the amount on the card face", () => {
    renderStage("light", { amount: "$10.00" })
    expect(within(screen.getByTestId("stage-amount")).getByText(/10/)).toBeTruthy()
  })

  it("draws no chip without an amount", () => {
    renderStage("light")
    expect(screen.queryByTestId("stage-amount")).toBeNull()
  })

  it("a pressed amount calls onPressAmount", () => {
    const onPressAmount = jest.fn()
    renderStage("light", { amount: "$10.00", onPressAmount })
    fireEvent.press(screen.getByTestId("stage-amount"))
    expect(onPressAmount).toHaveBeenCalledTimes(1)
  })

  it("focus rings the chip in the accent, in both modes", () => {
    const light = renderStage("light", { amount: "$10.00", state: "focus" })
    expect(flat(screen.getByTestId("stage-ring").props.style).borderColor).toBe(
      porcelain.color.accent,
    )
    light.unmount()

    renderStage("dark", { amount: "$10.00", state: "focus" })
    expect(flat(screen.getByTestId("stage-ring").props.style).borderColor).toBe(
      obsidian.color.accent,
    )
  })

  it("done shows the check badge and idle does not", () => {
    const done = renderStage("light", { state: "done" })
    expect(screen.getByTestId("stage-done")).toBeTruthy()
    expect(screen.getByTestId("sg-icon-check")).toBeTruthy()
    done.unmount()

    renderStage("light", { state: "idle" })
    expect(screen.queryByTestId("stage-done")).toBeNull()
  })

  it("the card keeps its accessibility label", () => {
    renderStage("light")
    expect(screen.getByTestId("stage").props.accessibilityLabel).toBe("eCash Card")
    expect(screen.getByTestId("stage-card").props.accessibilityLabel).toBe("eCash Card")
  })
})
