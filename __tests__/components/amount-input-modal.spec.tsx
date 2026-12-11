import * as React from "react"
import { Modal, Platform, StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"
import { SafeAreaProvider } from "react-native-safe-area-context"

import { AmountInputModal } from "../../app/components/amount-input/amount-input-modal"
import { WalletCurrency } from "../../app/graphql/generated"

// The keypad screen is its own component: here it shows only that it is up.
jest.mock("../../app/components/amount-input-screen", () => {
  const mockReact = jest.requireActual<typeof React>("react")
  const { View } = jest.requireActual<typeof import("react-native")>("react-native")
  return {
    AmountInputScreen: () => mockReact.createElement(View, { testID: "keypad" }),
  }
})
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("../helpers/safe-area-context-mock").build(),
)

describe("AmountInputModal", () => {
  it("closes on Android's back key, which reaches a core Modal only as onRequestClose", () => {
    const close = jest.fn()
    render(
      <ThemeProvider theme={createTheme({})}>
        <AmountInputModal
          isOpen
          close={close}
          walletCurrency={WalletCurrency.Usd}
          convertMoneyAmount={jest.fn()}
        />
      </ThemeProvider>,
    )
    expect(screen.getByTestId("keypad")).toBeTruthy()

    fireEvent(screen.UNSAFE_getByType(Modal), "requestClose")
    expect(close).toHaveBeenCalledTimes(1)
  })

  // On the Max (iOS 26, 0.9.3) the native SafeAreaView inside the core Modal
  // measured no top inset: the balance pill and the close button sat under
  // the status bar, and the close button could not be tapped.
  describe("top inset", () => {
    const renderUnderNotch = () =>
      render(
        <SafeAreaProvider
          initialMetrics={{
            insets: { top: 47, bottom: 34, left: 0, right: 0 },
            frame: { x: 0, y: 0, width: 428, height: 926 },
          }}
        >
          <ThemeProvider theme={createTheme({})}>
            <AmountInputModal
              isOpen
              close={jest.fn()}
              walletCurrency={WalletCurrency.Usd}
              convertMoneyAmount={jest.fn()}
            />
          </ThemeProvider>
        </SafeAreaProvider>,
      )

    const content = () => screen.getByTestId("amount-input-modal-content")

    afterEach(() => jest.restoreAllMocks())

    it("pads the top by the window inset on iOS, and leaves that edge out of SafeAreaView", () => {
      jest.replaceProperty(Platform, "OS", "ios")
      renderUnderNotch()

      expect(StyleSheet.flatten(content().props.style).paddingTop).toBe(47)
      expect(content().props.edges).toMatchObject({ top: "off", bottom: "additive" })
    })

    it("leaves Android to the dialog root, which already fits the system bars", () => {
      jest.replaceProperty(Platform, "OS", "android")
      renderUnderNotch()

      expect(StyleSheet.flatten(content().props.style).paddingTop).toBeUndefined()
      expect(content().props.edges).toMatchObject({ top: "additive", bottom: "additive" })
    })
  })
})
