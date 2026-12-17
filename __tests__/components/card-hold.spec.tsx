import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"

import { CardHold, CardHoldProps } from "../../app/components/card"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"

loadLocale("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const LL = i18nObject("en")

const renderHold = ({
  line = LL.FlashcardV2.cardHold(),
  busy = false,
  action,
  testID = "hold",
}: Partial<CardHoldProps> = {}) =>
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <CardHold line={line} busy={busy} action={action} testID={testID} />
    </ThemeProvider>,
  )

describe("CardHold", () => {
  it("shows the line and no button by default", () => {
    renderHold()
    const line = screen.getByTestId("hold-line")
    expect(line.props.children).toBe(LL.FlashcardV2.cardHold())
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("busy says keep holding", () => {
    renderHold({ busy: true })
    const line = screen.getByTestId("hold-line")
    expect(line.props.children).toBe(LL.FlashcardV2.cardKeepHolding())
  })

  it("retry shows one Try again button that calls back", () => {
    const onPress = jest.fn()
    renderHold({ action: { kind: "retry", onPress } })
    expect(screen.getAllByRole("button")).toHaveLength(1)
    expect(screen.getByText(LL.FlashcardV2.cardTryAgain())).toBeTruthy()
    fireEvent.press(screen.getByTestId("hold-retry"))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it("nfc-off says NFC is off and offers to turn it on", () => {
    const onPress = jest.fn()
    renderHold({ action: { kind: "nfc-off", onPress } })
    const line = screen.getByTestId("hold-line")
    expect(line.props.children).toBe(LL.FlashcardV2.nfcOff())
    expect(screen.getByTestId("sg-icon-alert")).toBeTruthy()
    fireEvent.press(screen.getByTestId("hold-nfc"))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it("no button while busy, even with an action", () => {
    renderHold({ busy: true, action: { kind: "retry", onPress: jest.fn() } })
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.queryByTestId("hold-retry")).toBeNull()
  })
})
