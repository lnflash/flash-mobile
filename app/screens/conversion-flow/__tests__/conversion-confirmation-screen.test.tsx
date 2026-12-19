import React from "react"
import { act, render, fireEvent } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import { i18nObject } from "../../../i18n/i18n-util"
import { loadAllLocales } from "../../../i18n/i18n-util.sync"
import { ConversionConfirmationScreen } from "../conversion-confirmation-screen"
import { toastShow } from "@app/utils/toast"
import { CHECK_TRANSACTION_HISTORY_MESSAGE } from "@app/screens/send-bitcoin-screen/payment-details/idempotency-support"

// Without this, i18nObject("en") resolves every key to "" and text queries
// match arbitrary empty text nodes.
loadAllLocales()

const LL = i18nObject("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const mockSwap = jest.fn()
const mockToggleActivityIndicator = jest.fn()

jest.mock("@app/hooks", () => ({
  useSwap: () => ({ swap: (...args: unknown[]) => mockSwap(...args) }),
  useActivityIndicator: () => ({
    toggleActivityIndicator: (...args: unknown[]) => mockToggleActivityIndicator(...args),
  }),
  useBreez: () => ({ btcWallet: { id: "btc-wallet-id", balance: 8453 } }),
}))

jest.mock("@app/graphql/generated", () => ({
  useConversionScreenQuery: () => ({
    data: {
      me: {
        defaultAccount: {
          wallets: [{ id: "usd-wallet-id", walletCurrency: "USD", balance: 541 }],
        },
      },
    },
  }),
}))

jest.mock("@app/graphql/wallets-utils", () => ({
  getCashWallet: (wallets: { id: string }[] | undefined) => wallets?.[0],
}))

jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))

const mockReadSwapSplitSettings = jest.fn()
jest.mock("@app/config/swap-split-config", () => ({
  readSwapSplitSettings: () => mockReadSwapSplitSettings(),
}))

const mockRecordError = jest.fn()
jest.mock("@react-native-firebase/crashlytics", () => ({
  getCrashlytics: () => ({
    recordError: (...args: unknown[]) => mockRecordError(...args),
  }),
}))

// ConfirmationDetails only renders amounts; it is not what these tests assert.
jest.mock("@app/components/swap-flow", () => {
  const react = jest.requireActual("react")
  return { ConfirmationDetails: () => react.createElement(react.Fragment, null) }
})

jest.mock("react-native-safe-area-context", () => {
  const actual = jest.requireActual("react-native-safe-area-context")
  return {
    ...actual,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  }
})

const mockToastShow = toastShow as jest.Mock

const renderScreen = (
  overrides: {
    lnInvoice?: string
    fromWalletCurrency?: string
    moneyAmount?: { amount: number; currency: string; currencyCode: string }
    parts?: number[]
  } = {},
) => {
  const dispatch = jest.fn()
  const navigation = { dispatch } as never
  const route = {
    key: "c",
    name: "conversionConfirmation",
    params: {
      moneyAmount: { amount: 100, currency: "USD", currencyCode: "USD" },
      sendingFee: 1,
      receivingFee: 0,
      lnInvoice: "lnbc-invoice",
      // Bitcoin to Cash is the direction this screen still pays itself. Cash
      // to Bitcoin hands over to the progress screen (see the last describe).
      fromWalletCurrency: "BTC",
      ...overrides,
    },
  } as never

  const utils = render(
    <ThemeProvider theme={theme}>
      <ConversionConfirmationScreen navigation={navigation} route={route} />
    </ThemeProvider>,
  )
  return { ...utils, dispatch }
}

// `navigation.dispatch` is called with a reducer; run it to see the routes the
// screen actually asks for.
const dispatchedRoutes = (dispatch: jest.Mock) => {
  const reducer = dispatch.mock.calls[0][0] as (state: unknown) => {
    payload: { routes: { name: string; params?: Record<string, unknown> }[] }
  }
  return reducer({ routes: [], index: 0 }).payload.routes
}

const pressConvert = async (getByText: (text: string) => unknown) => {
  await act(async () => {
    fireEvent.press(getByText(LL.common.convert()) as never)
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockReadSwapSplitSettings.mockReturnValue({
    enabled: false,
    partCents: 10_000,
    maxParts: 10,
  })
})

describe("ConversionConfirmationScreen", () => {
  it("routes a settled conversion to the success screen with pending false", async () => {
    mockSwap.mockResolvedValue({ status: "success" })

    const { getByText, dispatch } = renderScreen()
    await pressConvert(getByText)

    const routes = dispatchedRoutes(dispatch)
    expect(routes[routes.length - 1]).toEqual({
      name: "conversionSuccess",
      params: { pending: false },
    })
  })

  it("routes an unsettled conversion to the success screen with pending true", async () => {
    // The regression: a PENDING swap navigated to the same screen as a settled
    // one, so a conversion that moved no funds read as "Conversion successful".
    mockSwap.mockResolvedValue({ status: "pending" })

    const { getByText, dispatch } = renderScreen()
    await pressConvert(getByText)

    const routes = dispatchedRoutes(dispatch)
    expect(routes[routes.length - 1]).toEqual({
      name: "conversionSuccess",
      params: { pending: true },
    })
  })

  it("reports a failed swap and does not navigate", async () => {
    mockSwap.mockRejectedValue(new Error("no route to destination"))

    const { getByText, dispatch } = renderScreen()
    await pressConvert(getByText)

    expect(dispatch).not.toHaveBeenCalled()
    expect(mockRecordError).toHaveBeenCalledTimes(1)
    expect(mockToastShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: "no route to destination" }),
    )
    expect(getByText("no route to destination")).toBeTruthy()
    expect(mockToggleActivityIndicator).toHaveBeenLastCalledWith(false)
  })

  // ENG-720. useSwap throws the history message when the swap's Breez payment
  // may already have left. Convert stays disabled, so a second press cannot
  // pay the invoice again.
  it("shows the history message and disables Convert when the swap's outcome is unknown, and a second press sends nothing (ENG-720)", async () => {
    mockSwap.mockRejectedValue(new Error(CHECK_TRANSACTION_HISTORY_MESSAGE))

    const { getByText, dispatch } = renderScreen()
    await pressConvert(getByText)

    expect(dispatch).not.toHaveBeenCalled()
    expect(mockToastShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: CHECK_TRANSACTION_HISTORY_MESSAGE }),
    )
    expect(getByText(CHECK_TRANSACTION_HISTORY_MESSAGE)).toBeTruthy()
    expect(mockToggleActivityIndicator).toHaveBeenLastCalledWith(false)
    expect(getByText(LL.common.convert())).toBeDisabled()

    // The second press that would have paid the invoice again.
    await pressConvert(getByText)
    expect(mockSwap).toHaveBeenCalledTimes(1)
  })

  it("keeps Convert enabled after an ordinary failure, so the next press converts again (ENG-720)", async () => {
    mockSwap.mockRejectedValue(new Error("no route to destination"))

    const { getByText } = renderScreen()
    await pressConvert(getByText)

    expect(getByText(LL.common.convert())).toBeEnabled()
    await pressConvert(getByText)
    expect(mockSwap).toHaveBeenCalledTimes(2)
  })

  it("surfaces a non-Error rejection instead of leaving the spinner up", async () => {
    mockSwap.mockRejectedValue("not an Error")

    const { getByText } = renderScreen()
    await pressConvert(getByText)

    expect(mockToastShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.errors.generic() }),
    )
    expect(mockToggleActivityIndicator).toHaveBeenLastCalledWith(false)
  })

  it("still reports a non-Error rejection to Crashlytics, carrying the raw value", async () => {
    // The least diagnosable failure is the one that most needs a crash report:
    // the user only ever sees the generic copy, so without this the cause is
    // lost entirely.
    mockSwap.mockRejectedValue("not an Error")

    const { getByText } = renderScreen()
    await pressConvert(getByText)

    expect(mockRecordError).toHaveBeenCalledTimes(1)
    const [recorded] = mockRecordError.mock.calls[0]
    expect(recorded).toBeInstanceOf(Error)
    expect((recorded as Error).message).toContain("not an Error")
  })

  it("is not a silent dead tap when the prepared invoice is empty", async () => {
    // `prepareBtcToUsd` can hand this screen `lnInvoice: ""`. The button used to
    // be wrapped in `if (lnInvoice)`, so the tap did nothing at all — no
    // spinner, no toast, no crash report.
    mockSwap.mockRejectedValue(new Error(LL.errors.generic()))

    const { getByText } = renderScreen({ lnInvoice: "" })
    await pressConvert(getByText)

    expect(mockSwap).toHaveBeenCalledTimes(1)
    expect(mockToastShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.errors.generic() }),
    )
  })
})

describe("ConversionConfirmationScreen: Cash to Bitcoin", () => {
  const cash = (amount: number) => ({
    fromWalletCurrency: "USD",
    moneyAmount: { amount, currency: "USD", currencyCode: "USD" },
  })

  it("hands a one-payment swap to the progress screen with the reviewed invoice, and pays nothing itself", async () => {
    const { getByText, queryByText, dispatch } = renderScreen(cash(47_500))
    expect(
      queryByText(LL.ConversionConfirmationScreen.splitNotice({ count: 5 })),
    ).toBeNull()

    await pressConvert(getByText)

    expect(mockSwap).not.toHaveBeenCalled()
    const routes = dispatchedRoutes(dispatch)
    expect(routes.map((r) => r.name)).toEqual(["Primary", "conversionProgress"])
    expect(routes[1].params).toEqual({
      parts: [47_500],
      prepared: { lnInvoice: "lnbc-invoice", cents: 47_500, feeCents: 0 },
    })
  })

  it("says how many parts a split swap will be sent in, and runs exactly that plan", async () => {
    mockReadSwapSplitSettings.mockReturnValue({
      enabled: true,
      partCents: 10_000,
      maxParts: 10,
    })

    const { getByText, dispatch } = renderScreen(cash(47_500))
    expect(
      getByText(LL.ConversionConfirmationScreen.splitNotice({ count: 5 })),
    ).toBeTruthy()

    await pressConvert(getByText)

    const routes = dispatchedRoutes(dispatch)
    expect(routes[1].params?.parts).toEqual([9_500, 9_500, 9_500, 9_500, 9_500])
  })

  it("runs the plan the details screen made, not a new one", async () => {
    // The details screen quoted the fee for this plan. Settings that changed
    // since must not swap a different plan in under the fee the user saw.
    const { getByText, dispatch } = renderScreen({
      ...cash(47_500),
      parts: [23_750, 23_750],
    })
    expect(
      getByText(LL.ConversionConfirmationScreen.splitNotice({ count: 2 })),
    ).toBeTruthy()

    await pressConvert(getByText)

    expect(dispatchedRoutes(dispatch)[1].params?.parts).toEqual([23_750, 23_750])
    expect(mockReadSwapSplitSettings).not.toHaveBeenCalled()
  })

  it("hands the swap over once, however fast Convert is tapped again", async () => {
    const { getByText, dispatch } = renderScreen(cash(2_800))
    await pressConvert(getByText)
    await pressConvert(getByText)

    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(mockSwap).not.toHaveBeenCalled()
  })

  it("plans a USDT Cash wallet's swap the same way", async () => {
    const { getByText, dispatch } = renderScreen({
      ...cash(2_800),
      fromWalletCurrency: "USDT",
    })
    await pressConvert(getByText)

    expect(dispatchedRoutes(dispatch)[1].name).toBe("conversionProgress")
  })

  it("never splits a Bitcoin to Cash swap, whatever the settings", async () => {
    mockReadSwapSplitSettings.mockReturnValue({
      enabled: true,
      partCents: 10,
      maxParts: 10,
    })
    mockSwap.mockResolvedValue({ status: "success" })

    const { getByText, queryByText, dispatch } = renderScreen()
    expect(queryByText(/will be sent in/)).toBeNull()
    await pressConvert(getByText)

    expect(mockSwap).toHaveBeenCalledTimes(1)
    expect(dispatchedRoutes(dispatch)[1].name).toBe("conversionSuccess")
  })

  it("is still not a silent dead tap when the reviewed invoice is empty", async () => {
    mockSwap.mockRejectedValue(new Error(LL.errors.generic()))

    const { getByText, dispatch } = renderScreen({ ...cash(2_800), lnInvoice: "" })
    await pressConvert(getByText)

    expect(dispatch).not.toHaveBeenCalled()
    expect(mockToastShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.errors.generic() }),
    )
  })
})
