import React from "react"
import { act, fireEvent, render } from "@testing-library/react-native"
import { BackHandler } from "react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import { i18nObject } from "../../../i18n/i18n-util"
import { loadAllLocales } from "../../../i18n/i18n-util.sync"
import { ConversionProgressScreen } from "../conversion-progress-screen"

// Without this, i18nObject("en") resolves every key to "" and text queries
// match arbitrary empty text nodes.
loadAllLocales()

const LL = i18nObject("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const mockPreparePart = jest.fn()
const mockPayPart = jest.fn()
const mockReadVerdict = jest.fn()

jest.mock("@app/hooks", () => ({
  useSwap: () => ({
    prepareUsdToBtcPart: (...args: unknown[]) => mockPreparePart(...args),
    payUsdToBtcPart: (...args: unknown[]) => mockPayPart(...args),
    readUsdToBtcSendVerdict: (...args: unknown[]) => mockReadVerdict(...args),
    usdBalanceCents: 50_000,
  }),
  // Cents as plain dollars, so the copy under test shows real figures.
  useDisplayCurrency: () => ({
    formatMoneyAmount: ({ moneyAmount }: { moneyAmount: { amount: number } }) =>
      `$${(moneyAmount.amount / 100).toFixed(2)}`,
  }),
}))

const mockWaitForIncomingPayment = jest.fn()
jest.mock("@app/utils/breez-sdk/wait-for-incoming-payment", () => ({
  waitForIncomingPayment: (...args: unknown[]) => mockWaitForIncomingPayment(...args),
}))

jest.mock("@app/config/swap-split-config", () => ({
  readSwapArrivalTimeoutMs: () => 180_000,
}))

const mockRecordError = jest.fn()
jest.mock("@react-native-firebase/crashlytics", () => ({
  getCrashlytics: () => ({
    recordError: (...args: unknown[]) => mockRecordError(...args),
  }),
}))

// GaloyIcon renders an SVG with no testID, so surface the icon name as text.
jest.mock("@app/components/atomic/galoy-icon", () => {
  const react = jest.requireActual("react")
  const { Text: RNText } = jest.requireActual("react-native")
  return {
    GaloyIcon: ({ name }: { name: string }) =>
      react.createElement(RNText, null, `icon:${name}`),
  }
})

jest.mock("react-native-safe-area-context", () => {
  const actual = jest.requireActual("react-native-safe-area-context")
  return {
    ...actual,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  }
})

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const FIVE = [9_500, 9_500, 9_500, 9_500, 9_500]
const PREPARED = { lnInvoice: "lnbc-reviewed", cents: 2_800, feeCents: 0 }

const renderScreen = (params: {
  parts: number[]
  prepared?: { lnInvoice: string; cents: number; feeCents: number }
}) => {
  const dispatch = jest.fn()
  const popToTop = jest.fn()
  const navigation = { dispatch, popToTop } as never
  const route = { key: "p", name: "conversionProgress", params } as never

  const utils = render(
    <ThemeProvider theme={theme}>
      <ConversionProgressScreen navigation={navigation} route={route} />
    </ThemeProvider>,
  )
  return { ...utils, dispatch, popToTop }
}

const dispatchedRoutes = (dispatch: jest.Mock) => {
  const reducer = dispatch.mock.calls[0][0] as (state: unknown) => {
    payload: { routes: { name: string; params?: Record<string, unknown> }[] }
  }
  return reducer({ routes: [], index: 0 }).payload.routes
}

const settle = () => act(async () => undefined)

beforeEach(() => {
  jest.clearAllMocks()
  let n = 0
  mockPreparePart.mockImplementation(async ({ cents }: { cents: number }) => {
    n += 1
    return { data: { lnInvoice: `lnbc-part-${n}`, cents, feeCents: 1 }, err: null }
  })
  mockPayPart.mockResolvedValue({ outcome: "sent" })
  mockWaitForIncomingPayment.mockResolvedValue("arrived")
  mockReadVerdict.mockResolvedValue("unknown")
})

describe("ConversionProgressScreen", () => {
  it("pays the reviewed invoice, waits for the Bitcoin wallet, then goes to the success screen as settled", async () => {
    const { dispatch } = renderScreen({ parts: [2_800], prepared: PREPARED })
    await settle()

    expect(mockPayPart).toHaveBeenCalledWith("lnbc-reviewed")
    expect(mockWaitForIncomingPayment).toHaveBeenCalledWith({
      paymentRequest: "lnbc-reviewed",
      timeoutMs: 180_000,
      signal: expect.anything(),
    })
    const routes = dispatchedRoutes(dispatch)
    expect(routes.map((r) => r.name)).toEqual(["Primary", "conversionSuccess"])
    expect(routes[1].params).toEqual({ pending: false })
    expect(mockRecordError).not.toHaveBeenCalled()
  })

  it("shows it is waiting on the Bitcoin wallet, and asks to keep the app open", async () => {
    const arrival = deferred<"arrived" | "timeout">()
    mockWaitForIncomingPayment.mockReturnValue(arrival.promise)

    const { getByText, queryByText, dispatch } = renderScreen({
      parts: [2_800],
      prepared: PREPARED,
    })
    await settle()

    expect(getByText(LL.ConversionProgressScreen.converting())).toBeTruthy()
    expect(getByText(LL.ConversionProgressScreen.waiting())).toBeTruthy()
    expect(getByText(LL.ConversionProgressScreen.keepOpen())).toBeTruthy()
    // One payment is not "part 1 of 1".
    expect(queryByText(/^Part /)).toBeNull()
    expect(dispatch).not.toHaveBeenCalled()

    await act(async () => arrival.resolve("arrived"))
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it("tells the user a single swap was not confirmed when it never arrives, without calling it failed or safe", async () => {
    mockWaitForIncomingPayment.mockResolvedValue("timeout")

    const { getByText, queryByText, dispatch } = renderScreen({
      parts: [2_800],
      prepared: PREPARED,
    })
    await settle()

    expect(dispatch).not.toHaveBeenCalled()
    expect(getByText(LL.ConversionProgressScreen.unconfirmedTitle())).toBeTruthy()
    expect(
      getByText(LL.ConversionProgressScreen.unconfirmed({ amount: "$28.00" })),
    ).toBeTruthy()
    // The whole amount is the part in doubt, so nothing is "the remaining".
    expect(queryByText(/was not converted/)).toBeNull()
    expect(queryByText(LL.ConversionProgressScreen.failedTitle())).toBeNull()
    expect(mockRecordError).toHaveBeenCalledTimes(1)
  })

  it("says nothing was converted, with the reason, when the payment is refused", async () => {
    mockPayPart.mockResolvedValue({
      outcome: "rejected",
      message: "Insufficient balance",
    })

    const { getByText } = renderScreen({ parts: [2_800], prepared: PREPARED })
    await settle()

    expect(getByText(LL.ConversionProgressScreen.failedTitle())).toBeTruthy()
    expect(getByText(LL.ConversionProgressScreen.nothingConverted())).toBeTruthy()
    expect(
      getByText(LL.ConversionProgressScreen.reason({ message: "Insufficient balance" })),
    ).toBeTruthy()
    expect(getByText("icon:payment-error")).toBeTruthy()
    expect(mockWaitForIncomingPayment).not.toHaveBeenCalled()
  })

  it("runs a split swap part by part, showing the part and the running total", async () => {
    const second = deferred<"arrived" | "timeout">()
    mockWaitForIncomingPayment
      .mockResolvedValueOnce("arrived")
      .mockReturnValueOnce(second.promise)

    const { getByText, dispatch } = renderScreen({ parts: FIVE, prepared: PREPARED })
    await settle()

    expect(
      getByText(LL.ConversionProgressScreen.partOf({ current: 2, total: 5 })),
    ).toBeTruthy()
    expect(
      getByText(LL.ConversionProgressScreen.convertedSoFar({ amount: "$95.00" })),
    ).toBeTruthy()
    // The whole-amount invoice from the review screen is not part of a split.
    expect(mockPayPart).not.toHaveBeenCalledWith("lnbc-reviewed")
    expect(mockPayPart).toHaveBeenCalledTimes(2)

    await act(async () => second.resolve("arrived"))
    await settle()

    expect(mockPayPart).toHaveBeenCalledTimes(5)
    expect(dispatchedRoutes(dispatch)[1].name).toBe("conversionSuccess")
  })

  it("reports a partial conversion with what moved and what is still in the Cash wallet", async () => {
    mockPayPart
      .mockResolvedValueOnce({ outcome: "sent" })
      .mockResolvedValueOnce({ outcome: "sent" })
      .mockResolvedValueOnce({ outcome: "rejected", message: "no route" })

    const { getByText, dispatch } = renderScreen({ parts: FIVE })
    await settle()

    expect(dispatch).not.toHaveBeenCalled()
    expect(getByText(LL.ConversionProgressScreen.partialTitle())).toBeTruthy()
    expect(
      getByText(
        LL.ConversionProgressScreen.convertedOf({
          converted: "$190.00",
          total: "$475.00",
        }),
      ),
    ).toBeTruthy()
    expect(
      getByText(LL.ConversionProgressScreen.notConverted({ amount: "$285.00" })),
    ).toBeTruthy()
    expect(
      getByText(LL.ConversionProgressScreen.reason({ message: "no route" })),
    ).toBeTruthy()
    expect(mockPayPart).toHaveBeenCalledTimes(3)
  })

  it("says a part the server reports failed was not delivered, and does not call it unconfirmed", async () => {
    mockWaitForIncomingPayment
      .mockResolvedValueOnce("arrived")
      .mockResolvedValueOnce("timeout")
    mockReadVerdict.mockResolvedValue("failed")

    const { getByText, queryByText } = renderScreen({ parts: FIVE })
    await settle()

    expect(getByText(LL.ConversionProgressScreen.partialTitle())).toBeTruthy()
    expect(getByText(LL.ConversionProgressScreen.notDelivered())).toBeTruthy()
    // 475 less the 95 that arrived: the failed part is not "in flight".
    expect(
      getByText(LL.ConversionProgressScreen.notConverted({ amount: "$380.00" })),
    ).toBeTruthy()
    expect(queryByText(LL.ConversionProgressScreen.unconfirmedTitle())).toBeNull()
    expect(mockReadVerdict).toHaveBeenCalledWith("lnbc-part-2")
    expect(mockPayPart).toHaveBeenCalledTimes(2)
  })

  it("says a single swap the server reports failed did not go through", async () => {
    mockWaitForIncomingPayment.mockResolvedValue("timeout")
    mockReadVerdict.mockResolvedValue("failed")

    const { getByText } = renderScreen({ parts: [47_500] })
    await settle()

    expect(getByText(LL.ConversionProgressScreen.failedTitle())).toBeTruthy()
    expect(getByText(LL.ConversionProgressScreen.nothingConverted())).toBeTruthy()
    expect(getByText(LL.ConversionProgressScreen.notDelivered())).toBeTruthy()
  })

  it("keeps a part that was sent but not seen out of the amount it says is still in the Cash wallet", async () => {
    mockWaitForIncomingPayment
      .mockResolvedValueOnce("arrived")
      .mockResolvedValueOnce("timeout")

    const { getByText } = renderScreen({ parts: FIVE })
    await settle()

    expect(getByText(LL.ConversionProgressScreen.unconfirmedTitle())).toBeTruthy()
    expect(
      getByText(
        LL.ConversionProgressScreen.convertedOf({
          converted: "$95.00",
          total: "$475.00",
        }),
      ),
    ).toBeTruthy()
    expect(
      getByText(LL.ConversionProgressScreen.unconfirmed({ amount: "$95.00" })),
    ).toBeTruthy()
    // 475 - 95 arrived - 95 in flight.
    expect(
      getByText(LL.ConversionProgressScreen.notConverted({ amount: "$285.00" })),
    ).toBeTruthy()
    expect(mockPayPart).toHaveBeenCalledTimes(2)
  })

  it("never tells the user their money is safe in the Cash wallet as a fact", async () => {
    // The phone sees what reached the Bitcoin wallet, not IBEX's books: a
    // refusal can ride on a payment IBEX already took.
    mockPayPart.mockResolvedValue({ outcome: "rejected", message: "timeout" })

    const { queryByText } = renderScreen({ parts: [2_800], prepared: PREPARED })
    await settle()

    expect(queryByText(/is still in your Cash wallet/)).toBeNull()
  })

  it("watches for a payment whose answer was lost, and counts it when it arrives", async () => {
    mockPayPart.mockResolvedValue({ outcome: "unknown" })

    const { dispatch } = renderScreen({ parts: [2_800], prepared: PREPARED })
    await settle()

    expect(mockWaitForIncomingPayment).toHaveBeenCalledTimes(1)
    expect(dispatchedRoutes(dispatch)[1].name).toBe("conversionSuccess")
  })

  it("stops a split swap, unpaid, on a part whose fee is far above the usual", async () => {
    mockPreparePart
      .mockResolvedValueOnce({
        data: { lnInvoice: "lnbc-part-1", cents: 9_500, feeCents: 20 },
        err: null,
      })
      .mockResolvedValueOnce({
        data: { lnInvoice: "lnbc-part-2", cents: 9_500, feeCents: 400 },
        err: null,
      })

    const { getByText } = renderScreen({ parts: FIVE })
    await settle()

    expect(getByText(LL.ConversionProgressScreen.partialTitle())).toBeTruthy()
    expect(getByText(LL.ConversionProgressScreen.feeTooHigh())).toBeTruthy()
    expect(
      getByText(LL.ConversionProgressScreen.notConverted({ amount: "$380.00" })),
    ).toBeTruthy()
    expect(mockPayPart).toHaveBeenCalledTimes(1)
    expect(mockPayPart).not.toHaveBeenCalledWith("lnbc-part-2")
  })

  it("goes Home from a result", async () => {
    mockPayPart.mockResolvedValue({ outcome: "rejected", message: "no" })

    const { getByText, popToTop } = renderScreen({ parts: [2_800], prepared: PREPARED })
    await settle()

    fireEvent.press(getByText(LL.common.backHome()))
    expect(popToTop).toHaveBeenCalledTimes(1)
  })

  it("starts the run once, however many times the screen renders", async () => {
    const arrival = deferred<"arrived" | "timeout">()
    mockWaitForIncomingPayment.mockReturnValue(arrival.promise)

    const { rerender } = renderScreen({ parts: [2_800], prepared: PREPARED })
    await settle()
    rerender(
      <ThemeProvider theme={theme}>
        <ConversionProgressScreen
          navigation={{ dispatch: jest.fn(), popToTop: jest.fn() } as never}
          route={
            {
              key: "p",
              name: "conversionProgress",
              params: { parts: [2_800], prepared: PREPARED },
            } as never
          }
        />
      </ThemeProvider>,
    )
    await settle()

    expect(mockPayPart).toHaveBeenCalledTimes(1)
    await act(async () => arrival.resolve("arrived"))
  })

  it("does not pay the next part after the screen is closed", async () => {
    const first = deferred<"arrived" | "timeout">()
    mockWaitForIncomingPayment.mockReturnValue(first.promise)

    const { unmount } = renderScreen({ parts: FIVE })
    await settle()
    expect(mockPayPart).toHaveBeenCalledTimes(1)

    unmount()
    await act(async () => first.resolve("arrived"))
    await settle()

    expect(mockPayPart).toHaveBeenCalledTimes(1)
  })

  it("swallows the Android back button while a payment is in flight, and releases it with the result", async () => {
    const remove = jest.fn()
    const spy = jest
      .spyOn(BackHandler, "addEventListener")
      .mockReturnValue({ remove } as never)
    const arrival = deferred<"arrived" | "timeout">()
    mockWaitForIncomingPayment.mockReturnValue(arrival.promise)

    renderScreen({ parts: [2_800], prepared: PREPARED })
    await settle()

    expect(spy).toHaveBeenCalledWith("hardwareBackPress", expect.any(Function))
    const handler = spy.mock.calls[0][1] as () => boolean
    expect(handler()).toBe(true)

    await act(async () => arrival.resolve("timeout"))
    expect(remove).toHaveBeenCalled()
    spy.mockRestore()
  })
})
