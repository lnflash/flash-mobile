import React from "react"
import { describe, it } from "@jest/globals"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { Invoice } from "@app/screens/receive-bitcoin-screen/payment/index.types"
import { QRView } from "@app/screens/receive-bitcoin-screen/qr-view"

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

jest.mock("react-native-qrcode-svg", () => {
  const React = require("react")
  const { View } = require("react-native")
  return ({ value }: { value: string }) =>
    React.createElement(View, { testID: "encoded-qr", accessibilityLabel: value })
})

beforeAll(() => loadLocale("en"))

describe.each(["light", "dark"] as const)("Receive QR in %s", (mode) => {
  const show = (overrides: Partial<React.ComponentProps<typeof QRView>> = {}) => {
    const getFullUri = jest.fn(() => "LOCAL-QR-FIXTURE")
    const copyToClipboard = jest.fn()
    const regenerateInvoiceFn = jest.fn()
    const toggleIsSetLightningAddressModalVisible = jest.fn()
    const screen = render(
      <ThemeProvider theme={createTheme({ mode })}>
        <QRView
          type={Invoice.Lightning}
          getFullUri={getFullUri}
          copyToClipboard={copyToClipboard}
          regenerateInvoiceFn={regenerateInvoiceFn}
          toggleIsSetLightningAddressModalVisible={
            toggleIsSetLightningAddressModalVisible
          }
          loading={false}
          completed={false}
          err=""
          expired={false}
          isPayCode={false}
          canUsePayCode
          {...overrides}
        />
      </ThemeProvider>,
    )
    return {
      screen,
      getFullUri,
      copyToClipboard,
      regenerateInvoiceFn,
      toggleIsSetLightningAddressModalVisible,
    }
  }

  it("renders the existing uppercased request and copies only on the live QR", () => {
    const { screen, getFullUri, copyToClipboard } = show()
    expect(getFullUri).toHaveBeenCalledWith({ uppercase: true })
    fireEvent(screen.getByLabelText("LOCAL-QR-FIXTURE"), "pressOut")
    expect(copyToClipboard).toHaveBeenCalledTimes(1)
  })

  it("removes an expired code and keeps regeneration actionable", () => {
    const { screen, getFullUri, regenerateInvoiceFn } = show({ expired: true })
    expect(screen.queryByTestId("encoded-qr")).toBeNull()
    expect(getFullUri).not.toHaveBeenCalled()
    fireEvent.press(screen.getByText("Regenerate Invoice"))
    expect(regenerateInvoiceFn).toHaveBeenCalledTimes(1)
  })

  it("keeps unavailable paycodes out of the scanner and offers username setup", () => {
    const { screen, toggleIsSetLightningAddressModalVisible } = show({
      type: Invoice.PayCode,
      isPayCode: true,
      canUsePayCode: false,
    })
    expect(screen.queryByTestId("encoded-qr")).toBeNull()
    fireEvent.press(screen.getByText("Set Username"))
    expect(toggleIsSetLightningAddressModalVisible).toHaveBeenCalledTimes(1)
  })

  it.each([{ loading: true }, { err: "Local fixture error" }, { completed: true }])(
    "hides the QR while loading, failed, or completed (%o)",
    (state) => {
      const { screen, getFullUri } = show(state)
      expect(screen.queryByTestId("encoded-qr")).toBeNull()
      expect(getFullUri).not.toHaveBeenCalled()
    },
  )
})
