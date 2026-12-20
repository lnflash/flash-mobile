// With the Bitcoin Account on, every wallet and payment type is on screen:
// a change is one tap, not a sheet to open and a row to choose.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { WalletReceiveTypeTabs } from "@app/components/receive-screen"
import { PaymentRequestState } from "@app/screens/receive-bitcoin-screen/payment/index.types"

const mockNavigate = jest.fn()
let mockAdvanced = true
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: { isAdvanceMode: mockAdvanced } }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

loadLocale("en")

const show = ({
  currency = "USD",
  type = "Lightning",
  state = PaymentRequestState.Created,
}: { currency?: string; type?: string; state?: string } = {}) => {
  const request = {
    type,
    state,
    receivingWalletDescriptor: { currency },
    setType: jest.fn(),
    setReceivingWallet: jest.fn(),
  }
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <WalletReceiveTypeTabs request={request as never} />
    </ThemeProvider>,
  )
  return { request, screen }
}

beforeEach(() => {
  jest.clearAllMocks()
  mockAdvanced = true
})

it("switches the wallet in one tap", () => {
  const { request, screen } = show({ currency: "USD" })
  fireEvent.press(screen.getByTestId("receive-wallet-bitcoin"))
  expect(request.setReceivingWallet).toHaveBeenCalledWith("BTC")
  fireEvent.press(screen.getByTestId("receive-wallet-cash"))
  expect(request.setReceivingWallet).toHaveBeenCalledWith("USD")
})

it("switches the payment type in one tap", () => {
  const { request, screen } = show()
  fireEvent.press(screen.getByTestId("receive-type-OnChain"))
  expect(request.setType).toHaveBeenCalledWith("OnChain")
  fireEvent.press(screen.getByTestId("receive-type-PayCode"))
  expect(request.setType).toHaveBeenCalledWith("PayCode")
})

it("offers Paycode only for the Cash Account", () => {
  expect(
    show({ currency: "USD" }).screen.queryByTestId("receive-type-PayCode"),
  ).toBeTruthy()
  expect(
    show({ currency: "BTC" }).screen.queryByTestId("receive-type-PayCode"),
  ).toBeNull()
})

it("a Bitcoin Account switching away from Paycode lands on Lightning", () => {
  const { request, screen } = show({ currency: "USD", type: "PayCode" })
  fireEvent.press(screen.getByTestId("receive-wallet-bitcoin"))
  expect(request.setType).toHaveBeenCalledWith("Lightning")
  expect(request.setReceivingWallet).toHaveBeenCalledWith("BTC")
})

it("opens the USDT screen", () => {
  const { screen } = show()
  fireEvent.press(screen.getByTestId("receive-type-USDT"))
  expect(mockNavigate).toHaveBeenCalledWith("receiveUsdt")
})

it("holds the choices while an invoice is loading", () => {
  const { request, screen } = show({ state: PaymentRequestState.Loading })
  fireEvent.press(screen.getByTestId("receive-type-OnChain"))
  fireEvent.press(screen.getByTestId("receive-wallet-bitcoin"))
  expect(request.setType).not.toHaveBeenCalled()
  expect(request.setReceivingWallet).not.toHaveBeenCalled()
})
