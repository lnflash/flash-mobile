import { renderHook } from "@testing-library/react-native"

import { CASH_QUOTE_REUSE_MS, useCashInvoiceAmount } from "../use-cash-invoice-amount"

const mockProbe = jest.fn()
const mockWallets: { current: unknown } = { current: undefined }
jest.mock("@app/graphql/generated", () => ({
  useLnUsdInvoiceAmountMutation: () => [(...args: unknown[]) => mockProbe(...args)],
  useSendBitcoinConfirmationScreenQuery: () => ({
    data: { me: { defaultAccount: { wallets: mockWallets.current } } },
  }),
  WalletCurrency: { Btc: "BTC", Usd: "USD", Usdt: "USDT" },
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/graphql/wallets-utils", () => ({
  getCashWallet: (wallets?: Array<{ walletCurrency: string }>) =>
    wallets?.find((w) => w.walletCurrency === "USD"),
}))

const lightning = (amount?: number) =>
  ({
    valid: true,
    destinationDirection: "Send",
    validDestination: { paymentType: "lightning", paymentRequest: "lnbc1x", amount },
  } as never)

const WALLETS = [
  { id: "btc", walletCurrency: "BTC", balance: 1 },
  { id: "cash", walletCurrency: "USD", balance: 5000 },
]

beforeEach(() => {
  jest.clearAllMocks()
  mockWallets.current = WALLETS
})

describe("useCashInvoiceAmount", () => {
  it("asks IBEX with the Cash wallet and returns its quote in cents", async () => {
    mockProbe.mockResolvedValue({
      data: { lnUsdInvoiceFeeProbe: { errors: [], invoiceAmount: 1701, amount: 1 } },
    })
    const { result } = renderHook(() => useCashInvoiceAmount())
    await expect(result.current(lightning(36850))).resolves.toEqual({
      amount: 1701,
      currency: "USD",
      currencyCode: "USD",
    })
    expect(mockProbe).toHaveBeenCalledWith({
      variables: { input: { paymentRequest: "lnbc1x", walletId: "cash" } },
    })
  })

  it("asks nothing for an invoice without an amount", async () => {
    const { result } = renderHook(() => useCashInvoiceAmount())
    await expect(result.current(lightning(undefined))).resolves.toBeUndefined()
    expect(mockProbe).not.toHaveBeenCalled()
  })

  it("falls back (undefined) on a probe error or failure", async () => {
    mockProbe.mockResolvedValueOnce({
      data: { lnUsdInvoiceFeeProbe: { errors: [{ message: "x" }], invoiceAmount: 5 } },
    })
    mockProbe.mockRejectedValueOnce(new Error("network"))
    const { result } = renderHook(() => useCashInvoiceAmount())
    await expect(result.current(lightning(10))).resolves.toBeUndefined()
    await expect(result.current(lightning(10))).resolves.toBeUndefined()
  })

  it("asks nothing before the Cash wallet has loaded", async () => {
    mockWallets.current = undefined
    const { result } = renderHook(() => useCashInvoiceAmount())
    await expect(result.current(lightning(10))).resolves.toBeUndefined()
    expect(mockProbe).not.toHaveBeenCalled()
  })

  it("goes on without a quote when IBEX does not answer in time", async () => {
    jest.useFakeTimers()
    mockProbe.mockReturnValue(
      new Promise(() => {
        // never answers
      }),
    )
    const { result } = renderHook(() => useCashInvoiceAmount())
    const pending = result.current(lightning(10))
    jest.advanceTimersByTime(4000)
    await expect(pending).resolves.toBeUndefined()
    jest.useRealTimers()
  })

  describe("asked early", () => {
    let now = 1_000_000
    const quoteOf = (cents: number) => ({
      data: { lnUsdInvoiceFeeProbe: { errors: [], invoiceAmount: cents, amount: 1 } },
    })
    beforeEach(() => {
      now = 1_000_000
      jest.spyOn(Date, "now").mockImplementation(() => now)
    })
    afterEach(() => jest.restoreAllMocks())

    it("hands over a quote asked for a moment ago", async () => {
      mockProbe.mockResolvedValue(quoteOf(1701))
      const { result } = renderHook(() => useCashInvoiceAmount())
      await result.current(lightning(36850))
      now += CASH_QUOTE_REUSE_MS - 1
      await expect(result.current(lightning(36850))).resolves.toMatchObject({
        amount: 1701,
      })
      expect(mockProbe).toHaveBeenCalledTimes(1)
    })

    it("asks IBEX again once the quote is too old to show on Confirm", async () => {
      mockProbe.mockResolvedValueOnce(quoteOf(1701)).mockResolvedValueOnce(quoteOf(1755))
      const { result } = renderHook(() => useCashInvoiceAmount())
      await result.current(lightning(36850))
      now += CASH_QUOTE_REUSE_MS
      await expect(result.current(lightning(36850))).resolves.toMatchObject({
        amount: 1755,
      })
    })
  })
})
