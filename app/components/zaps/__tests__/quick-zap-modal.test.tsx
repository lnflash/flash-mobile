/**
 * The zap sheet in a chat. It must always be possible to leave it without
 * zapping: by its close button and by the Android back button.
 */
import React from "react"
import { Modal } from "react-native"
import { fireEvent, render } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import { QuickZapModal } from "../quick-zap-modal"

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  jest.requireActual("@app/i18n/i18n-util.sync").loadLocale("en")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})

const show = (onClose: () => void, onZap = jest.fn()) =>
  render(
    <ThemeProvider theme={theme}>
      <QuickZapModal visible recipientName="Bob" onClose={onClose} onZap={onZap} />
    </ThemeProvider>,
  )

describe("QuickZapModal", () => {
  it("closes from its close button without zapping", () => {
    const onClose = jest.fn()
    const onZap = jest.fn()
    const screen = show(onClose, onZap)
    fireEvent.press(screen.getByTestId("quick-zap-close"))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onZap).not.toHaveBeenCalled()
  })

  it("closes on the Android back button", () => {
    const onClose = jest.fn()
    const screen = show(onClose)
    screen.UNSAFE_getByType(Modal).props.onRequestClose()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
