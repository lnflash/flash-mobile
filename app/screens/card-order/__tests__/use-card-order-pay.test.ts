import { Alert } from "react-native"
import { act, renderHook } from "@testing-library/react-native"
import { PaymentType } from "@galoymoney/client"

import { parseDestination } from "@app/screens/send-bitcoin-screen/payment-destination"
import {
  applyPaymentReturn,
  isPayableInvoice,
  useCardOrderPay,
} from "../use-card-order-pay"

jest.mock("@app/screens/send-bitcoin-screen/payment-destination", () => ({
  parseDestination: jest.fn(),
}))

jest.mock("@app/config", () => ({ LNURL_DOMAINS: ["getflash.io"] }))

const mockLazyQuery = jest.fn()
const mockQueryData: { current: unknown } = {
  current: undefined,
}
const LOADED = {
  me: { defaultAccount: { wallets: [{ id: "btc-wallet" }, { id: "usd-wallet" }] } },
  globals: { network: "mainnet" },
}
jest.mock("@app/graphql/generated", () => ({
  useAccountDefaultWalletLazyQuery: () => [mockLazyQuery],
  useScanningQrCodeScreenQuery: () => ({ data: mockQueryData.current }),
}))

jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({
    LL: {
      CardOrderScreen: {
        cannotPay: () => "This invoice cannot be paid here.",
      },
      ScanningQRCodeScreen: {
        invalidTitle: () => "Invalid",
        expiredContent: ({ found }: { found: string }) => `Expired ${found}`,
      },
    },
  }),
}))

// The project's jest types have no it.each, so tables run through this.
const eachRow =
  <Row extends unknown[]>(rows: Row[]) =>
  (name: string, fn: (...row: Row) => void | Promise<void>): void => {
    for (const row of rows) {
      it(name.replace("%s", String(row[0])), async () => fn(...row))
    }
  }

const parseMock = parseDestination as jest.MockedFunction<typeof parseDestination>

const INVOICE = "lnbc2500n1p" + "q".repeat(40)
const OTHER_INVOICE = "lnbc1500n1p" + "z".repeat(40)

const payable = (overrides: Record<string, unknown> = {}) =>
  ({
    valid: true,
    destinationDirection: "Send",
    validDestination: {
      paymentType: PaymentType.Lightning,
      valid: true,
      paymentRequest: INVOICE,
      amount: 250000,
      ...overrides,
    },
    createPaymentDetail: jest.fn(),
  } as never)

const makeNavigation = () => {
  const listeners: Record<string, () => void> = {}
  return {
    navigate: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((event: string, cb: () => void) => {
      listeners[event] = cb
      return jest.fn()
    }),
    // Coming back to the order screen from the send flow.
    focus: () => listeners.focus?.(),
  }
}

const setup = () => {
  const navigation = makeNavigation()
  const hook = renderHook(() => useCardOrderPay(navigation as never))
  return { navigation, hook }
}

let alertSpy: jest.SpyInstance

beforeEach(() => {
  jest.clearAllMocks()
  mockQueryData.current = LOADED
  parseMock.mockResolvedValue(payable())
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
})

describe("useCardOrderPay", () => {
  it("hands a payable invoice to the send flow once, as a scanned invoice", async () => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))

    expect(parseMock).toHaveBeenCalledTimes(1)
    expect(parseMock).toHaveBeenCalledWith({
      rawInput: INVOICE,
      myWalletIds: ["btc-wallet", "usd-wallet"],
      bitcoinNetwork: "mainnet",
      lnurlDomains: ["getflash.io"],
      accountDefaultWalletQuery: mockLazyQuery,
    })
    expect(navigation.navigate).toHaveBeenCalledTimes(1)
    expect(navigation.navigate).toHaveBeenCalledWith("sendBitcoinDetails", {
      paymentDestination: await parseMock.mock.results[0].value,
      cardOrderHandOff: true,
    })
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it("starts one hand-off for a double press", async () => {
    const { navigation, hook } = setup()
    await act(async () => {
      const first = hook.result.current.onPay(INVOICE)
      const second = hook.result.current.onPay(INVOICE)
      await Promise.all([first, second])
    })
    expect(parseMock).toHaveBeenCalledTimes(1)
    expect(navigation.navigate).toHaveBeenCalledTimes(1)
  })

  it("ignores a second pay while the send flow is open", async () => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    await act(() => hook.result.current.onPay(INVOICE))
    await act(() => hook.result.current.onPay(OTHER_INVOICE))
    expect(parseMock).toHaveBeenCalledTimes(1)
    expect(navigation.navigate).toHaveBeenCalledTimes(1)
  })

  it("after a cancel, nothing is paid and the person may press Pay again", async () => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    act(() => navigation.focus())
    await act(() => hook.result.current.onPay(INVOICE))
    expect(navigation.navigate).toHaveBeenCalledTimes(2)
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it("after a return, the same pay message opens Send again; the app claims nothing", async () => {
    // The app keeps no paid list. A second payment of a paid invoice is
    // refused by the wallet back end (ALREADY_PAID on the confirmation screen).
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    act(() => navigation.focus())
    await act(() => hook.result.current.onPay(INVOICE))
    expect(parseMock).toHaveBeenCalledTimes(2)
    expect(navigation.navigate).toHaveBeenCalledTimes(2)
    expect(alertSpy).not.toHaveBeenCalled()
  })

  // It only refuses a second hand-off for an order (markHandOffPaid); it shows
  // no paid state of its own: only the page, from the order service, does.
  it("returns no paid state of its own", () => {
    const { hook } = setup()
    expect(Object.keys(hook.result.current).sort()).toEqual(["markHandOffPaid", "onPay"])
  })

  eachRow<[string, unknown]>([
    [
      "a receive link",
      { valid: true, destinationDirection: "Receive", validDestination: {} },
    ],
    [
      "an invalid destination",
      { valid: false, invalidReason: "UnknownLightning", invalidPaymentDestination: {} },
    ],
    ["an invoice with no amount", payable({ amount: undefined })],
    ["an invoice with a zero amount", payable({ amount: 0 })],
    ["an LNURL pay", payable({ paymentType: PaymentType.Lnurl })],
    ["an on-chain address", payable({ paymentType: PaymentType.Onchain })],
    ["a Flash username", payable({ paymentType: PaymentType.Intraledger })],
  ])("does not go on for %s, and says so on the order screen", async (_label, result) => {
    parseMock.mockResolvedValueOnce(result as never)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("This invoice cannot be paid here.")

    // The refusal does not leave a hand-off in flight.
    await act(() => hook.result.current.onPay(INVOICE))
    expect(navigation.navigate).toHaveBeenCalledTimes(1)
  })

  it("shows the scanner's expired alert for an expired invoice", async () => {
    parseMock.mockResolvedValueOnce({
      valid: false,
      invalidReason: "InvoiceExpired",
      invalidPaymentDestination: {},
    } as never)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("Invalid", `Expired ${INVOICE}`)
  })

  it("says it cannot pay when reading the invoice fails", async () => {
    parseMock.mockRejectedValueOnce(new Error("network"))
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("This invoice cannot be paid here.")
  })

  eachRow<[string, string]>([
    ["an LNURL", "lnurl1dp68gurn8ghj7um9wfmxjcm99e3k7mf0v9cxj0m385ekvcenxc6r2c"],
    ["a Lightning address", "someone@getflash.io"],
    ["a malformed invoice", "lnbc2500n1p qqqq"],
  ])("never reads %s", async (_label, value) => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(value))
    expect(parseMock).not.toHaveBeenCalled()
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("This invoice cannot be paid here.")
  })

  it("does not go on when the wallets are not loaded", async () => {
    mockQueryData.current = undefined
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    expect(parseMock).not.toHaveBeenCalled()
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("This invoice cannot be paid here.")
  })

  it("does not open the send flow when the person left while it was read", async () => {
    const { navigation, hook } = setup()
    navigation.isFocused.mockReturnValue(false)
    await act(() => hook.result.current.onPay(INVOICE))
    expect(navigation.navigate).not.toHaveBeenCalled()
  })
})

describe("isPayableInvoice", () => {
  it("accepts only a Lightning invoice to send with an amount", () => {
    expect(isPayableInvoice(payable())).toBe(true)
    expect(isPayableInvoice(payable({ amount: undefined }))).toBe(false)
    expect(isPayableInvoice(payable({ paymentType: PaymentType.Lnurl }))).toBe(false)
  })
})

describe("applyPaymentReturn", () => {
  it("on a return from this screen's payment: clears the param, asks the page to check", () => {
    const calls: string[] = []
    const acted = applyPaymentReturn({
      checkOrder: true,
      clearParam: () => calls.push("clearParam"),
      poll: () => calls.push("poll"),
    })
    expect(acted).toBe(true)
    expect(calls).toEqual(["clearParam", "poll"])
  })

  eachRow<[boolean | undefined]>([[undefined], [false]])(
    "does nothing when checkOrder is %s (a cancel or a failure pops back without it)",
    (checkOrder) => {
      const fn = jest.fn()
      expect(applyPaymentReturn({ checkOrder, clearParam: fn, poll: fn })).toBe(false)
      expect(fn).not.toHaveBeenCalled()
    },
  )
})

describe("useCardOrderPay: one payment per order (second review, finding 6)", () => {
  const ORDER = "ord_AB-12"
  const OTHER_ORDER = "ord_CD-34"

  it("refuses a later pay for an order whose hand-off came back paid, even with a new invoice", async () => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).toHaveBeenCalledTimes(1)
    // Done on the success screen: back here, the hand-off counts as paid.
    act(() => {
      navigation.focus()
      hook.result.current.markHandOffPaid()
    })

    parseMock.mockResolvedValue(payable({ paymentRequest: OTHER_INVOICE }))
    await act(() => hook.result.current.onPay(OTHER_INVOICE, ORDER))
    await act(() => hook.result.current.onPay(INVOICE, ORDER))

    expect(navigation.navigate).toHaveBeenCalledTimes(1)
    expect(parseMock).toHaveBeenCalledTimes(1)
    expect(alertSpy).toHaveBeenCalledWith("This invoice cannot be paid here.")
  })

  it("still pays an order whose hand-off was backed out of, with a new invoice", async () => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    // Back from the send flow without Done: no markHandOffPaid.
    act(() => navigation.focus())
    await act(() => hook.result.current.onPay(OTHER_INVOICE, ORDER))
    expect(navigation.navigate).toHaveBeenCalledTimes(2)
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it("still pays another order after one was paid", async () => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    act(() => {
      navigation.focus()
      hook.result.current.markHandOffPaid()
    })
    await act(() => hook.result.current.onPay(OTHER_INVOICE, OTHER_ORDER))
    expect(navigation.navigate).toHaveBeenCalledTimes(2)
  })

  it("marks only the latest hand-off's order as paid", async () => {
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    act(() => navigation.focus())
    await act(() => hook.result.current.onPay(OTHER_INVOICE, OTHER_ORDER))
    act(() => {
      navigation.focus()
      hook.result.current.markHandOffPaid()
    })
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    await act(() => hook.result.current.onPay(OTHER_INVOICE, OTHER_ORDER))
    // ORDER (backed out) went through again; OTHER_ORDER (paid) did not.
    expect(navigation.navigate).toHaveBeenCalledTimes(3)
  })
})
