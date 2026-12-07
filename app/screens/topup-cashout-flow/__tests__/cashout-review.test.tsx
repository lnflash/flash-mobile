import React from "react"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"

import CashoutConfirmation from "../CashoutConfirmation"
import CashoutSuccess from "../CashoutSuccess"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/hooks", () => ({
  useActivityIndicator: () => ({ toggleActivityIndicator: jest.fn() }),
  useDisplayCurrency: () => ({
    moneyAmountToDisplayCurrencyString: ({
      moneyAmount,
    }: {
      moneyAmount: { amount: number }
    }) => `US$${(moneyAmount.amount / 100).toFixed(2)}`,
  }),
}))
jest.mock("@app/graphql/wallets-utils", () => ({ getCashWallet: () => undefined }))
jest.mock("@app/components/topup-cashout-flow/CashoutFromWallet", () => () => null)
jest.mock("@app/components/topup-cashout-flow/CashoutWithdrawTo", () => () => null)
jest.mock("@app/components/topup-cashout-flow/use-cashout-accounts", () => ({
  useCashoutAccounts: () => ({
    options: [{ id: "b", last4: "1234", bankName: "Test Bank" }],
  }),
}))
jest.mock("@app/graphql/generated", () => ({
  WalletCurrency: { Usd: "USD", Usdt: "USDT", Btc: "BTC" },
  useBridgeCancelWithdrawalRequestMutation: () => [mockCancel],
  useBridgeInitiateWithdrawalMutation: () => [mockBridgeConfirm],
  useBridgeWithdrawalRequestQuery: () => ({
    data: { bridgeWithdrawalRequest: mockWithdrawal },
    loading: false,
  }),
  useCashoutScreenQuery: () => ({ data: {} }),
  useInitiateCashoutMutation: () => [mockLocalConfirm],
}))
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))
jest.mock("@app/components/screen", () => ({
  Screen: jest.requireActual("react-native").View,
}))
jest.mock("@app/components/buttons", () => ({
  PrimaryBtn: ({
    label,
    disabled,
    onPress,
  }: {
    label: string
    disabled?: boolean
    onPress: () => void
  }) => {
    const { Pressable, Text } = jest.requireActual("react-native")
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
      >
        <Text>{label}</Text>
      </Pressable>
    )
  },
}))
loadLocale("en")
const en = i18nObject("en")
const mockBridgeConfirm = jest.fn(),
  mockLocalConfirm = jest.fn(),
  mockCancel = jest.fn(),
  navigate = jest.fn(),
  goBack = jest.fn()
const bridgeQuote = {
  id: "w",
  status: "pending",
  amount: "20.00",
  currency: "usdt",
  estimatedCustomerFee: "2.35",
  finalAmount: "17.65",
}
let mockWithdrawal:
  | (Omit<typeof bridgeQuote, "estimatedCustomerFee" | "finalAmount"> & {
      estimatedCustomerFee: string | null
      finalAmount: string | null
    })
  | null
const localOffer = {
  walletId: "wallet",
  offerId: "offer",
  send: 2000,
  receiveUsd: 1945,
  flashFee: 55,
  expiresAt: Date.now() + 600_000,
}
const bridge = { bridgeWithdrawalId: "w", bridgeAccountLabel: "Test Bank ••1234" }
const wrap = (node: React.ReactElement) => (
  <ThemeProvider theme={createTheme({ mode: "light" })}>{node}</ThemeProvider>
)
const review = (params: object) =>
  render(
    wrap(
      <CashoutConfirmation
        navigation={{ replace: navigate, goBack } as never}
        route={{ params } as never}
      />,
    ),
  )
beforeEach(() => {
  jest.clearAllMocks()
  mockWithdrawal = bridgeQuote
})
it("shows the local USD payout, gross and fee before confirmation and carries the reviewed quote to the requested receipt", async () => {
  const screen = review({ offer: localOffer, bankAccountId: "b" })
  expect(screen.getByText("US$19.45")).toBeTruthy()
  expect(screen.getByText("US$0.55")).toBeTruthy()
  expect(screen.getByText("US$20.00")).toBeTruthy()
  expect(mockLocalConfirm).not.toHaveBeenCalled()
  mockLocalConfirm.mockResolvedValue({
    data: { initiateCashout: { id: "receipt", errors: [] } },
  })
  fireEvent.press(screen.getByText(en.common.confirm()))
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith("CashoutSuccess", {
      total: "US$20.00",
      fee: "US$0.55",
      payout: "US$19.45",
      accountLabel: "Test Bank ••1234",
    }),
  )
  expect(mockLocalConfirm).toHaveBeenCalledWith({
    variables: { input: { walletId: "wallet", offerId: "offer" } },
  })
})
it("refuses an expired local quote", () => {
  const screen = review({ offer: { ...localOffer, expiresAt: Date.now() - 2000 } })
  fireEvent.press(screen.getByText(en.common.confirm()))
  expect(mockLocalConfirm).not.toHaveBeenCalled()
  expect(screen.getByText(en.Cashout.offerExpired())).toBeTruthy()
})
it("displays provider estimates, waits for confirmation and submits once", async () => {
  let resolve: (v: unknown) => void = () => {}
  mockBridgeConfirm.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const screen = review(bridge)
  expect(screen.getByText("US$2.35")).toBeTruthy()
  expect(screen.getByText("US$17.65")).toBeTruthy()
  expect(mockBridgeConfirm).not.toHaveBeenCalled()
  const button = screen.getByText(en.common.confirm())
  fireEvent.press(button)
  fireEvent.press(button)
  expect(mockBridgeConfirm).toHaveBeenCalledTimes(1)
  expect(mockBridgeConfirm).toHaveBeenCalledWith({
    variables: { input: { withdrawalId: "w" } },
  })
  await act(async () =>
    resolve({
      data: {
        bridgeInitiateWithdrawal: {
          errors: [],
          withdrawal: { id: "w", status: "usdt_sent" },
        },
      },
    }),
  )
  expect(navigate).toHaveBeenCalledWith("CashoutSuccess", {
    total: "US$20.00",
    fee: "US$2.35",
    payout: "US$17.65",
    accountLabel: "Test Bank ••1234",
    estimated: true,
  })
})
const uncertainResponses = [
  { name: "empty response", result: null },
  {
    name: "empty withdrawal",
    result: { data: { bridgeInitiateWithdrawal: { errors: [], withdrawal: null } } },
  },
  {
    name: "failed withdrawal",
    result: {
      data: {
        bridgeInitiateWithdrawal: {
          errors: [],
          withdrawal: { id: "w", status: "failed" },
        },
      },
    },
  },
  {
    name: "foreign withdrawal identifier",
    result: {
      data: {
        bridgeInitiateWithdrawal: {
          errors: [],
          withdrawal: { id: "other", status: "submitted" },
        },
      },
    },
  },
]
for (const { name, result } of uncertainResponses) {
  it(`does not show a receipt for ${name}`, async () => {
    mockBridgeConfirm.mockResolvedValue(result)
    const screen = review(bridge)
    fireEvent.press(screen.getByText(en.common.confirm()))
    await waitFor(() => expect(screen.getByText(en.Cashout.unknownResult())).toBeTruthy())
    fireEvent.press(screen.getByText(en.common.confirm()))
    expect(mockBridgeConfirm).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  })
}
it("does not display a zero-dollar quote or allow confirmation when the provider has no withdrawal", () => {
  mockWithdrawal = null
  const screen = review(bridge)
  expect(screen.queryByText("US$0.00")).toBeNull()
  fireEvent.press(screen.getByText(en.common.confirm()))
  expect(mockBridgeConfirm).not.toHaveBeenCalled()
})
it("keeps an international receipt pending and omits local delivery times", () => {
  const screen = render(
    wrap(
      <CashoutSuccess
        navigation={{ reset: jest.fn() } as never}
        route={
          {
            params: {
              total: "US$20.00",
              fee: "US$2.35",
              payout: "US$17.65",
              estimated: true,
              accountLabel: "Test Bank ••1234",
            },
          } as never
        }
      />,
    ),
  )
  expect(screen.getByText(en.Cashout.internationalPending())).toBeTruthy()
  expect(screen.queryByText(en.Cashout.disclaimer())).toBeNull()
  expect(screen.getByText(en.Cashout.estimatedPayout())).toBeTruthy()
})

for (const fields of [
  { send: null },
  { flashFee: null },
  { flashFee: NaN },
  { receiveUsd: null },
  { send: 0 },
]) {
  it(`does not confirm an incomplete local quote (${Object.keys(fields)})`, () => {
    const screen = review({ offer: { ...localOffer, ...fields }, bankAccountId: "b" })
    expect(screen.getByText(en.Cashout.quoteUnavailable())).toBeTruthy()
    expect(screen.queryByText("US$0.00")).toBeNull()
    fireEvent.press(screen.getByText(en.common.confirm()))
    expect(mockLocalConfirm).not.toHaveBeenCalled()
  })
}
it("requires a known local destination and accepts the original masked snapshot even if the account cache is unavailable", () => {
  const screen = review({ offer: localOffer, bankAccountId: "missing" })
  expect(screen.getByText(en.Cashout.quoteUnavailable())).toBeTruthy()
  fireEvent.press(screen.getByText(en.common.confirm()))
  expect(mockLocalConfirm).not.toHaveBeenCalled()
  screen.unmount()
  const restored = review({
    offer: localOffer,
    bankAccountId: "missing",
    bankAccountLabel: "Original bank ••5555",
  })
  expect(restored.getByText("Original bank ••5555")).toBeTruthy()
})
it("discloses missing international estimates while preserving the fixed gross and the existing confirmation rail", async () => {
  mockWithdrawal = { ...bridgeQuote, estimatedCustomerFee: null, finalAmount: null }
  mockBridgeConfirm.mockResolvedValue({
    data: {
      bridgeInitiateWithdrawal: {
        errors: [],
        withdrawal: { id: "w", status: "submitted" },
      },
    },
  })
  const screen = review(bridge)
  expect(screen.getAllByText(en.Cashout.notProvided())).toHaveLength(2)
  expect(screen.getByText("US$20.00")).toBeTruthy()
  fireEvent.press(screen.getByText(en.common.confirm()))
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith(
      "CashoutSuccess",
      expect.objectContaining({ total: "US$20.00", fee: undefined, payout: undefined }),
    ),
  )
})
const invalidQuotes = [
  { amount: "" },
  { amount: "garbled" },
  { amount: "20.000001" },
  { currency: "jmd" },
  { amount: "0.00" },
  { id: "other" },
  { status: "submitted" },
]
invalidQuotes.forEach((change) => {
  it(`refuses a stale or invalid international quote (${JSON.stringify(change)})`, () => {
    mockWithdrawal = { ...bridgeQuote, ...change }
    const screen = review(bridge)
    expect(screen.getByText(en.Cashout.quoteUnavailable())).toBeTruthy()
    fireEvent.press(screen.getByText(en.common.confirm()))
    expect(mockBridgeConfirm).not.toHaveBeenCalled()
  })
})
