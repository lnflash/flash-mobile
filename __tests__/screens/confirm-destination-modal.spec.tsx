// The first-payment stop: the address is shown, and one button confirms (no
// tick box first).
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { ConfirmDestinationModal } from "@app/screens/send-bitcoin-screen/confirm-destination-modal"
import { SendBitcoinDestinationState } from "@app/screens/send-bitcoin-screen/send-bitcoin-reducer"

jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "flashapp.me", name: "Flash" } },
  }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("react-native-modal", () => {
  const { View } = jest.requireActual("react-native")
  return {
    __esModule: true,
    default: ({ isVisible, children }: never) =>
      isVisible ? <View>{children}</View> : null,
  }
})

loadLocale("en")
const en = i18nObject("en")

const show = (confirmationType: unknown) => {
  const dispatch = jest.fn()
  const state = {
    unparsedDestination: "jackie",
    destinationState: "requires-confirmation",
    confirmationType,
  } as unknown as SendBitcoinDestinationState
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <ConfirmDestinationModal
        destinationState={state}
        dispatchDestinationStateAction={dispatch}
      />
    </ThemeProvider>,
  )
  return { dispatch, screen }
}

it("shows the whole address and confirms with one press", () => {
  const { dispatch, screen } = show({ type: "new-username", username: "jackie" })
  expect(screen.getByText("jackie@flashapp.me")).toBeTruthy()
  expect(screen.queryByRole("checkbox")).toBeNull()
  expect(dispatch).not.toHaveBeenCalled()
  fireEvent.press(
    screen.getByText(en.SendBitcoinDestinationScreen.confirmModal.confirmButton()),
  )
  expect(dispatch).toHaveBeenCalledTimes(1)
  expect(dispatch).toHaveBeenCalledWith({
    type: "set-confirmed",
    payload: { unparsedDestination: "jackie" },
  })
})

it("shows an outside address the same way", () => {
  const { dispatch, screen } = show({
    type: "external-destination",
    address: "someone@strike.me",
  })
  expect(screen.getByText("someone@strike.me")).toBeTruthy()
  fireEvent.press(
    screen.getByText(en.SendBitcoinDestinationScreen.confirmModal.confirmButton()),
  )
  expect(dispatch).toHaveBeenCalledWith({
    type: "set-confirmed",
    payload: { unparsedDestination: "jackie" },
  })
})

it("Back returns to editing the address and confirms nothing", () => {
  const { dispatch, screen } = show({ type: "new-username", username: "jackie" })
  fireEvent.press(screen.getByText(en.common.back()))
  expect(dispatch).toHaveBeenCalledWith({
    type: "set-unparsed-destination",
    payload: { unparsedDestination: "jackie" },
  })
})
