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
const mockConfirmData: { current: unknown } = { current: undefined }
jest.mock("@app/graphql/generated", () => ({
  useAccountDefaultWalletLazyQuery: () => [mockLazyQuery],
  useScanningQrCodeScreenQuery: () => ({ data: mockQueryData.current }),
  useSendBitcoinConfirmationScreenQuery: () => ({ data: mockConfirmData.current }),
  WalletCurrency: { Btc: "BTC", Usd: "USD", Usdt: "USDT" },
}))
jest.mock("@app/graphql/wallets-utils", () => ({
  getCashWallet: (wallets?: Array<{ walletCurrency: string }>) =>
    wallets?.find((w) => w.walletCurrency === "USD"),
}))
const mockConvert = jest.fn()
jest.mock("@app/hooks/use-price-conversion", () => ({
  usePriceConversion: () => ({ convertMoneyAmount: mockConvert }),
}))
const mockMatches = jest.fn()
jest.mock("../card-order-checks", () => ({
  checkOrderInvoice: (args: unknown) => mockMatches(args),
}))

jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({
    LL: {
      CardOrderScreen: {
        cannotPay: () => "This invoice cannot be paid here.",
        notEnoughBalance: () => "Your balance is too low for this order.",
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
  mockConfirmData.current = undefined
  mockMatches.mockResolvedValue(true)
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

describe("useCardOrderPay: the order check and the straight-to-confirm path (option A)", () => {
  const ORDER = "ord_AB-12"
  const CASH = {
    me: {
      defaultAccount: {
        wallets: [{ id: "usd-wallet", walletCurrency: "USD", balance: 5000 }],
      },
    },
  }
  const detail = (settlementCents: number) => ({
    sendPaymentMutation: jest.fn(),
    settlementAmount: { amount: settlementCents, currency: "USD", currencyCode: "USD" },
  })

  it("asks the order service about the order's invoice before anything opens", async () => {
    const { hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(mockMatches).toHaveBeenCalledWith({
      orderId: ORDER,
      invoice: INVOICE,
      basicAuth: undefined,
    })
  })

  it("refuses an invoice the order service does not know as the order's, and allows a later try", async () => {
    mockMatches.mockResolvedValue(false)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("This invoice cannot be paid here.")
    mockMatches.mockResolvedValue(true)
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).toHaveBeenCalledTimes(1)
  })

  it("does not open anything when the person left while the order was checked", async () => {
    const { navigation, hook } = setup()
    mockMatches.mockImplementation(async () => {
      navigation.isFocused.mockReturnValue(false)
      return true
    })
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).not.toHaveBeenCalled()
  })

  it("goes straight to the confirm screen, paid from Cash, when Cash covers it", async () => {
    mockConfirmData.current = CASH
    const dest = payable()
    const made = detail(1700)
    ;(
      dest as unknown as { createPaymentDetail: jest.Mock }
    ).createPaymentDetail.mockReturnValue(made)
    parseMock.mockResolvedValue(dest)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(
      (dest as unknown as { createPaymentDetail: jest.Mock }).createPaymentDetail,
    ).toHaveBeenCalledWith({
      convertMoneyAmount: mockConvert,
      sendingWalletDescriptor: { id: "usd-wallet", currency: "USD" },
    })
    expect(navigation.navigate).toHaveBeenCalledWith("sendBitcoinConfirmation", {
      paymentDetail: made,
      cardOrderHandOff: true,
    })
  })

  it("opens the details screen, where a wallet can be chosen, when Cash does not cover it but another wallet does", async () => {
    mockConfirmData.current = {
      me: {
        defaultAccount: {
          wallets: [
            { id: "usd-wallet", walletCurrency: "USD", balance: 5000 },
            { id: "btc-wallet", walletCurrency: "BTC", balance: 500000 },
          ],
        },
      },
    }
    const dest = payable()
    ;(
      dest as unknown as { createPaymentDetail: jest.Mock }
    ).createPaymentDetail.mockImplementation(
      ({ sendingWalletDescriptor }: { sendingWalletDescriptor: { id: string } }) =>
        sendingWalletDescriptor.id === "btc-wallet" ? detail(250000) : detail(9000),
    )
    parseMock.mockResolvedValue(dest)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(alertSpy).not.toHaveBeenCalled()
    expect(navigation.navigate).toHaveBeenCalledWith("sendBitcoinDetails", {
      paymentDestination: dest,
      cardOrderHandOff: true,
    })
  })

  it("stays on the page, with its QR and Copy, when no wallet covers the order", async () => {
    mockConfirmData.current = {
      me: {
        defaultAccount: {
          wallets: [
            { id: "usd-wallet", walletCurrency: "USD", balance: 314 },
            { id: "btc-wallet", walletCurrency: "BTC", balance: 0 },
            { id: "ext", walletCurrency: "USDT", balance: 999999, isExternal: true },
          ],
        },
      },
    }
    const dest = payable()
    const create = (dest as unknown as { createPaymentDetail: jest.Mock })
      .createPaymentDetail
    create.mockReturnValue(detail(1700))
    parseMock.mockResolvedValue(dest)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("Your balance is too low for this order.")
    // An external wallet is never counted as one that can pay.
    expect(create).not.toHaveBeenCalledWith(
      expect.objectContaining({
        sendingWalletDescriptor: { id: "ext", currency: "USDT" },
      }),
    )
    // After topping up, Pay works again: the hand-off was released.
    mockConfirmData.current = CASH
    hook.rerender({})
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).toHaveBeenCalledWith("sendBitcoinConfirmation", {
      paymentDetail: expect.anything(),
      cardOrderHandOff: true,
    })
  })

  it("shows the order's own dollar total, not the sats converted, on the confirm screen", async () => {
    mockConfirmData.current = CASH
    mockMatches.mockResolvedValue({ totalCents: 1700 })
    const dest = payable()
    const made = detail(1698)
    ;(
      dest as unknown as { createPaymentDetail: jest.Mock }
    ).createPaymentDetail.mockReturnValue(made)
    parseMock.mockResolvedValue(dest)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).toHaveBeenCalledWith("sendBitcoinConfirmation", {
      paymentDetail: made,
      invoiceAmount: { amount: 1700, currency: "USD", currencyCode: "USD" },
      cardOrderHandOff: true,
    })
  })

  it("does not show an order total that disagrees with the invoice", async () => {
    mockConfirmData.current = CASH
    mockMatches.mockResolvedValue({ totalCents: 1700 })
    const dest = payable()
    const made = detail(17000)
    ;(
      dest as unknown as { createPaymentDetail: jest.Mock }
    ).createPaymentDetail.mockReturnValue(made)
    parseMock.mockResolvedValue(dest)
    const { navigation, hook } = setup()
    mockConfirmData.current = {
      me: {
        defaultAccount: {
          wallets: [{ id: "usd-wallet", walletCurrency: "USD", balance: 50000 }],
        },
      },
    }
    hook.rerender({})
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).toHaveBeenCalledWith("sendBitcoinConfirmation", {
      paymentDetail: made,
      cardOrderHandOff: true,
    })
  })

  it("needs the balance to cover the order total it shows, not only the estimate", async () => {
    mockConfirmData.current = {
      me: {
        defaultAccount: {
          wallets: [{ id: "usd-wallet", walletCurrency: "USD", balance: 1699 }],
        },
      },
    }
    mockMatches.mockResolvedValue({ totalCents: 1700 })
    const dest = payable()
    ;(
      dest as unknown as { createPaymentDetail: jest.Mock }
    ).createPaymentDetail.mockReturnValue(detail(1698))
    parseMock.mockResolvedValue(dest)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE, ORDER))
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(alertSpy).toHaveBeenCalledWith("Your balance is too low for this order.")
  })

  it("never skips the details screen for an invoice with no order to check", async () => {
    mockConfirmData.current = CASH
    const dest = payable()
    ;(
      dest as unknown as { createPaymentDetail: jest.Mock }
    ).createPaymentDetail.mockReturnValue(detail(1700))
    parseMock.mockResolvedValue(dest)
    const { navigation, hook } = setup()
    await act(() => hook.result.current.onPay(INVOICE))
    expect(mockMatches).not.toHaveBeenCalled()
    expect(navigation.navigate).toHaveBeenCalledWith("sendBitcoinDetails", {
      paymentDestination: dest,
      cardOrderHandOff: true,
    })
  })
})
