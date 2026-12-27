import React from "react"
import { Alert } from "react-native"
import { fireEvent, render } from "@testing-library/react-native"
import {
  openSupportEmailAction,
  openWhatsAppAction,
} from "@app/components/contact-modal/contact-modal.logic"
import { createTheme, ThemeProvider } from "@rneui/themed"

import TopupCashout from "../TopupCashout"
import BankTransfer from "../BankTransfer"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/components/screen", () => ({
  Screen: jest.requireActual("react-native").View,
}))
jest.mock("@app/components/buttons", () => ({
  PrimaryBtn: ({ label }: { label: string }) => {
    const { Text } = jest.requireActual("react-native")
    return <Text>{label}</Text>
  },
}))
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useFocusEffect: jest.fn(),
}))
jest.mock("@app/components/topup-cashout-flow", () => ({
  BridgeKycModal: ({ visible, rejected }: { visible: boolean; rejected?: boolean }) => {
    const { Text } = jest.requireActual("react-native")
    if (!visible) return null
    return <Text>{rejected ? "kyc form with the reason" : "kyc form"}</Text>
  },
}))
jest.mock("@app/graphql/level-context", () => ({
  useLevel: () => ({ currentLevel: mockLevel }),
}))
jest.mock("@app/hooks/use-plaid-link", () => ({
  usePlaidLink: () => ({ linkBankAccount: mockLink }),
}))
jest.mock("@app/hooks", () => ({
  useActivityIndicator: () => ({ toggleActivityIndicator: jest.fn() }),
  useTransferFlags: () => mockFlags,
}))
jest.mock("@app/graphql/generated", () => ({
  AccountLevel: { One: "ONE" },
  useBridgeExternalAccountsQuery: () => ({
    data: { bridgeExternalAccounts: mockAccounts },
    refetch: jest.fn(),
  }),
  useBridgeInitiateKycMutation: () => [mockKyc],
  useBridgeKycStatusQuery: () => ({
    data: { bridgeKycStatus: mockStatus },
    refetch: jest.fn(),
  }),
  useBridgeVirtualAccountQuery: (options: unknown) => mockVirtual(options),
}))
let mockWhatsAppAvailable = true
jest.mock("@app/hooks/use-whatsapp-support-available", () => ({
  useWhatsAppSupportAvailable: () => mockWhatsAppAvailable,
}))
jest.mock("@app/components/contact-modal/contact-modal.logic", () => ({
  openWhatsAppAction: jest.fn(),
  openSupportEmailAction: jest.fn(),
}))
loadLocale("en")
const en = i18nObject("en")
const navigate = jest.fn(),
  mockLink = jest.fn(),
  mockKyc = jest.fn(),
  mockVirtual = jest.fn()
let mockFlags: {
    topupEnabled: boolean
    cashoutEnabled: boolean
    bridgeEnabled: boolean
    loading: boolean
    refetch: jest.Mock
  },
  mockLevel: string,
  mockStatus: string | null,
  mockAccounts: object[]
beforeEach(() => {
  jest.clearAllMocks()
  mockWhatsAppAvailable = true
  mockFlags = {
    topupEnabled: true,
    cashoutEnabled: true,
    bridgeEnabled: true,
    loading: false,
    refetch: jest.fn(),
  }
  mockLevel = "TWO"
  mockStatus = "approved"
  mockAccounts = [{ id: "existing" }]
})
const wrap = (ui: React.ReactElement) => (
  <ThemeProvider theme={createTheme({ mode: "dark" })}>{ui}</ThemeProvider>
)
const landing = () =>
  render(wrap(<TopupCashout navigation={{ navigate } as never} route={{} as never} />))
it("shows all five methods in their two sections, each opening the intended ready rail in one tap", () => {
  const s = landing()
  expect(s.getByText(en.TransferScreen.topUp())).toBeTruthy()
  expect(s.getByText(en.TransferScreen.settle())).toBeTruthy()
  for (const [id, route, params] of [
    ["card", "TopupDetails", { paymentType: "card" }],
    [
      "local-topup",
      "BankTransfer",
      { amount: 0, wallet: "USD", paymentType: "bankTransfer" },
    ],
    ["bridge-topup", "TopupDetails", { paymentType: "bridge" }],
    ["local-cashout", "CashoutDetails", { type: "local" }],
    ["bridge-cashout", "CashoutDetails", { type: "bridge" }],
  ] as const) {
    fireEvent.press(s.getByTestId(`transfer-method-${id}`))
    expect(navigate).toHaveBeenLastCalledWith(route, params)
  }
})
it("hides disabled rails and preserves the level gate for local methods", () => {
  mockFlags.bridgeEnabled = false
  mockLevel = "ONE"
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {})
  const s = landing()
  expect(s.queryByTestId("transfer-method-bridge-cashout")).toBeNull()
  fireEvent.press(s.getByTestId("transfer-method-local-cashout"))
  expect(alert).toHaveBeenCalledWith(
    en.TopupDetails.upgradeRequiredTitle(),
    en.TransferScreen.upgradeForBank(),
    expect.any(Array),
  )
  expect(navigate).not.toHaveBeenCalled()
  alert.mockRestore()
})
// forEach rather than it.each: the global `it` is typed without .each here.
;["pending", "under_review", "paused"].forEach((status) =>
  it(`shows verification pending on both international methods for ${status} and keeps them behind verification`, () => {
    mockStatus = status
    const s = landing()
    expect(s.getAllByText(en.BridgeKyc.pendingTitle())).toHaveLength(2)
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {})
    fireEvent.press(s.getByTestId("transfer-method-bridge-cashout"))
    expect(alert).toHaveBeenCalledWith(
      en.BridgeKyc.pendingTitle(),
      en.BridgeKyc.pendingBody(),
    )
    expect(navigate).not.toHaveBeenCalled()
    expect(mockLink).not.toHaveBeenCalled()
    alert.mockRestore()
  }),
)
it("says that a check was rejected, and opens the form with the reason", () => {
  mockStatus = "rejected"
  const s = landing()
  expect(s.getAllByText(en.BridgeKyc.rejectedRow())).toHaveLength(2)
  fireEvent.press(s.getByTestId("transfer-method-bridge-topup"))
  expect(s.getByText("kyc form with the reason")).toBeTruthy()
  expect(navigate).not.toHaveBeenCalled()
})
it("opens existing identity or account-linking paths without initiating a transfer", () => {
  mockStatus = null
  const s = landing()
  fireEvent.press(s.getByTestId("transfer-method-bridge-topup"))
  expect(s.getByText("kyc form")).toBeTruthy()
  expect(mockKyc).not.toHaveBeenCalled()
  s.unmount()
  mockStatus = "approved"
  mockAccounts = []
  fireEvent.press(landing().getByTestId("transfer-method-bridge-cashout"))
  expect(mockLink).toHaveBeenCalledTimes(1)
  expect(navigate).not.toHaveBeenCalled()
})
it("provides an empty state when all methods are off", () => {
  mockFlags = {
    ...mockFlags,
    topupEnabled: false,
    cashoutEnabled: false,
    bridgeEnabled: false,
  }
  expect(landing().getByText(en.TransferScreen.noMethods())).toBeTruthy()
})
const bank = (paymentType: "bridge" | "bankTransfer") =>
  render(
    wrap(
      <BankTransfer
        navigation={{ reset: jest.fn() } as never}
        route={{ params: { amount: 20, paymentType, wallet: "USD" } } as never}
      />,
    ),
  )
it("shows the entered amount and complete virtual account details without claiming an order or a fee", () => {
  mockVirtual.mockReturnValue({
    data: {
      bridgeVirtualAccount: {
        accountNumber: "01234",
        bankName: "Test Bank",
        routingNumber: "19999",
      },
    },
  })
  const s = bank("bridge")
  expect(s.getByText("01234")).toBeTruthy()
  expect(s.getByText("US$20.00")).toBeTruthy()
  expect(s.queryByText(/order has been created/i)).toBeNull()
  expect(s.queryByText(/20.40/)).toBeNull()
})
it("local support: email replaces the WhatsApp button while WhatsApp is hidden", () => {
  mockWhatsAppAvailable = false
  const s = bank("bankTransfer")
  expect(s.queryByText(en.BankTransfer.chatOnWhatsapp())).toBeNull()
  fireEvent.press(s.getByText(en.support.email()))
  expect(openSupportEmailAction).toHaveBeenCalledTimes(1)
  expect(openWhatsAppAction).not.toHaveBeenCalled()
})
it("hides partial routing instructions and leaves local support independent of virtual account availability", () => {
  mockVirtual.mockReturnValue({
    data: { bridgeVirtualAccount: { bankName: "Test Bank", routingNumber: "19999" } },
  })
  const s = bank("bridge")
  expect(s.getByText(en.BankTransfer.detailsUnavailable())).toBeTruthy()
  expect(s.queryByText("19999")).toBeNull()
  s.unmount()
  const local = bank("bankTransfer")
  expect(local.getByText(en.BankTransfer.chatOnWhatsapp())).toBeTruthy()
  fireEvent.press(local.getByText(en.BankTransfer.chatOnWhatsapp()))
  expect((openWhatsAppAction as jest.Mock).mock.calls[0][0]).toBe("")
  expect(mockVirtual).toHaveBeenLastCalledWith({ skip: true })
})
