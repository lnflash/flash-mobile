import { renderHook } from "@testing-library/react-native"
import { i18nObject } from "../../i18n/i18n-util"
import { loadAllLocales } from "../../i18n/i18n-util.sync"
import { useSwap } from "../useSwap"
import { payLightningBreez, receivePaymentBreez } from "@app/utils/breez-sdk"
import { PaymentStatus } from "@breeztech/breez-sdk-spark-react-native"
import { ApolloError } from "@apollo/client"
import { CHECK_TRANSACTION_HISTORY_MESSAGE } from "@app/screens/send-bitcoin-screen/payment-details/idempotency-support"

loadAllLocales()

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const mockLnInvoicePaymentSend = jest.fn()
const mockLnUsdInvoiceFeeProbe = jest.fn()
const mockLnUsdInvoiceCreate = jest.fn()

jest.mock("@app/graphql/generated", () => ({
  WalletCurrency: { Btc: "BTC", Usd: "USD", Usdt: "USDT" },
  // Taken from the real generated module, not re-declared: a codegen change to
  // the enum must fail here rather than silently drop every payment into the
  // hook's `default:` branch at runtime.
  PaymentSendResult: jest.requireActual("@app/graphql/generated").PaymentSendResult,
  HomeAuthedDocument: "HomeAuthedDocument",
  useLnInvoicePaymentSendMutation: () => [
    (...args: unknown[]) => mockLnInvoicePaymentSend(...args),
  ],
  useLnUsdInvoiceAmountMutation: () => [
    (...args: unknown[]) => mockLnUsdInvoiceFeeProbe(...args),
  ],
  useLnUsdInvoiceCreateMutation: () => [
    (...args: unknown[]) => mockLnUsdInvoiceCreate(...args),
  ],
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

const mockGetAppCheckToken = jest.fn()
jest.mock("@app/screens/get-started-screen/use-device-token", () => ({
  getAppCheckToken: () => mockGetAppCheckToken(),
}))

jest.mock("../use-app-config", () => ({
  useAppConfig: () => ({
    appConfig: {
      token: "app-token",
      galoyInstance: { graphqlUri: "https://api.test/graphql" },
    },
  }),
}))

const mockReadSendVerdict = jest.fn()
jest.mock("@app/screens/conversion-flow/send-verdict", () => ({
  readSendVerdict: (...args: unknown[]) => mockReadSendVerdict(...args),
}))

jest.mock("@app/graphql/wallets-utils", () => ({
  getCashWallet: (wallets: { id: string }[] | undefined) => wallets?.[0],
}))

jest.mock("@app/utils/breez-sdk", () => ({
  fetchBreezFee: jest.fn(),
  payLightningBreez: jest.fn(),
  receivePaymentBreez: jest.fn(),
}))

jest.mock("../useBreez", () => ({
  useBreez: () => ({ btcWallet: { id: "btc-wallet-id", balance: 8453 } }),
}))

jest.mock("../use-price-conversion", () => ({
  usePriceConversion: () => ({
    convertMoneyAmount: (amount: { amount: number }) => amount,
  }),
}))

jest.mock("../use-display-currency", () => ({
  useDisplayCurrency: () => ({ formatDisplayAndWalletAmount: () => "J$0.00" }),
}))

jest.mock("../use-format-sats", () => ({
  useFormatSats: () => (sats: number) => `${sats} sats`,
}))

const mockPayLightningBreez = payLightningBreez as jest.Mock
const mockReceivePaymentBreez = receivePaymentBreez as jest.Mock

// The real generated enum, so these tests break if codegen renames a value
// rather than passing against stale literals.
const { PaymentSendResult } = jest.requireActual("@app/graphql/generated")

const sendResult = (status: string | null, errors: { message: string }[] = []) => ({
  data: { lnInvoicePaymentSend: { status, errors } },
})

const renderUseSwap = () => renderHook(() => useSwap()).result

beforeEach(() => jest.clearAllMocks())

describe("useSwap — swap() result reporting", () => {
  it("reports a settled payment as success", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(PaymentSendResult.Success))

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "USD", 540)).resolves.toEqual({
      status: "success",
    })
  })

  it("reports PENDING as pending, not success", async () => {
    // The regression: pending was returned as `true` and rendered as a
    // completed conversion, so a payment that moved no funds looked settled.
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(PaymentSendResult.Pending))

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "USD", 540)).resolves.toEqual({
      status: "pending",
    })
  })

  it("defensively throws a server error that arrives with a non-failed status", async () => {
    // The server does not pair an error with a non-failed status today — it
    // returns FAILURE + errors, or a status with an empty errors array. This
    // pins the defensive ordering so a future PENDING-carrying-an-error
    // response cannot render as an ordinary in-flight conversion.
    mockLnInvoicePaymentSend.mockResolvedValue(
      sendResult(PaymentSendResult.Pending, [
        { message: "We could not confirm the status" },
      ]),
    )

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "USD", 540)).rejects.toThrow(/could not confirm/i)
  })

  it("throws on a FAILURE the server reported without an error message", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(PaymentSendResult.Failure))

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "USD", 540)).rejects.toThrow()
  })

  it("throws a translated message when the invoice was already paid", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(PaymentSendResult.AlreadyPaid))

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "USD", 540)).rejects.toThrow(
      i18nObject("en").ReceiveScreen.invoicePaid(),
    )
  })

  it("throws on an unrecognised status instead of resolving", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(null))

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "USD", 540)).rejects.toThrow()
  })

  it("throws when no invoice was produced instead of resolving", async () => {
    // `prepareBtcToUsd` can hand the confirmation screen `lnInvoice: ""`; the
    // Convert button must not be a silent dead tap.
    const { current } = renderUseSwap()
    await expect(current.swap("", "USD", 540)).rejects.toThrow()
    expect(mockLnInvoicePaymentSend).not.toHaveBeenCalled()
  })

  it("throws when a Breez send fails rather than resolving undefined", async () => {
    // Previously this branch fell off the end returning undefined, which the
    // confirmation screen read as "nothing happened" — no success, no error.
    mockPayLightningBreez.mockResolvedValue({ success: false, error: "no route" })

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "BTC", 8442)).rejects.toThrow(/no route/)
  })

  it("reports a completed Breez send as success and an unsettled one as pending", async () => {
    mockPayLightningBreez.mockResolvedValueOnce({
      success: true,
      payment: { payment: { status: PaymentStatus.Completed } },
    })
    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "BTC", 8442)).resolves.toEqual({
      status: "success",
    })

    mockPayLightningBreez.mockResolvedValueOnce({
      success: true,
      payment: { payment: { status: PaymentStatus.Pending } },
    })
    await expect(current.swap("lnbc1", "BTC", 8442)).resolves.toEqual({
      status: "pending",
    })
  })

  // ENG-712. payLightningBreez's own answer for a payment that resolved as
  // Failed: success: false with the payment and no error, since the SDK gives
  // no reason. The hook has no message of its own to show, so it falls back to
  // the generic copy. Pinning that copy keeps a Failed conversion from throwing
  // an empty message.
  it("throws the generic error when Breez answers success: false for a Failed payment", async () => {
    mockPayLightningBreez.mockResolvedValue({
      success: false,
      payment: { payment: { status: PaymentStatus.Failed } },
    })

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "BTC", 8442)).rejects.toThrow(
      i18nObject("en").errors.generic(),
    )
  })

  // The status guard behind the wrapper. Before ENG-712 the wrapper answered
  // success: true for a Failed payment. The hook also reads the payment's
  // status, so that answer throws the same generic copy.
  it("status guard: throws the generic error when Breez answers success: true for a Failed payment", async () => {
    mockPayLightningBreez.mockResolvedValue({
      success: true,
      payment: { payment: { status: PaymentStatus.Failed } },
    })

    const { current } = renderUseSwap()
    await expect(current.swap("lnbc1", "BTC", 8442)).rejects.toThrow(
      i18nObject("en").errors.generic(),
    )
  })

  // ENG-720. payLightningBreez's answer for a rejection from sdk.sendPayment
  // itself: the payment may already have left. The hook throws the history
  // message, on which the confirmation screen disarms Convert, and never the
  // SDK's raw message.
  it("throws exactly the history message, not the SDK's, when Breez answers outcomeUnknown", async () => {
    mockPayLightningBreez.mockResolvedValue({
      success: false,
      error: "SdkError.SparkError",
      outcomeUnknown: true,
    })

    const { current } = renderUseSwap()
    const error = await current.swap("lnbc1", "BTC", 8442).then(
      () => {
        throw new Error("expected swap to reject")
      },
      (err: unknown) => err,
    )

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe(CHECK_TRANSACTION_HISTORY_MESSAGE)
    expect((error as Error).message).not.toContain("SdkError")
  })
})

describe("useSwap — prepareUsdToBtc() fee probe", () => {
  beforeEach(() => {
    mockReceivePaymentBreez.mockResolvedValue({
      paymentRequest: "lnbc-breez-invoice",
      fee: 0,
    })
  })

  it("surfaces a fee-probe error instead of continuing with fee 0", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue({
      data: {
        lnUsdInvoiceFeeProbe: {
          errors: [{ message: "An error occurred. Contact support" }],
          amount: null,
        },
      },
    })

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtc({
      amount: 100,
      currency: "USD",
      currencyCode: "USD",
    })

    expect(res.data).toBeNull()
    expect(res.err).toMatch(/an error occurred/i)
  })

  it("does not treat a missing probe amount as a zero fee", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue({
      data: { lnUsdInvoiceFeeProbe: { errors: [], amount: null } },
    })

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtc({
      amount: 100,
      currency: "USD",
      currencyCode: "USD",
    })

    expect(res.data).toBeNull()
    expect(res.err).toBeTruthy()
  })

  it("passes the probed fee through when the probe succeeds", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue({
      data: { lnUsdInvoiceFeeProbe: { errors: [], amount: 2 } },
    })

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtc({
      amount: 100,
      currency: "USD",
      currencyCode: "USD",
    })

    expect(res.err).toBeNull()
    expect(res.data).toMatchObject({ lnInvoice: "lnbc-breez-invoice" })
  })
})

describe("useSwap: the Cash charge is IBEX's quote", () => {
  beforeEach(() => {
    mockReceivePaymentBreez.mockResolvedValue({ paymentRequest: "lnbc-q", fee: 0 })
  })

  it("prepareUsdToBtc shows what IBEX takes, not the amount asked for", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue({
      data: { lnUsdInvoiceFeeProbe: { errors: [], amount: 0, invoiceAmount: 51 } },
    })
    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtc({
      amount: 50,
      currency: "USD",
      currencyCode: "USD",
    })
    expect(res.err).toBeNull()
    expect(res.data.chargedAmount).toEqual({
      amount: 51,
      currency: "USD",
      currencyCode: "USD",
    })
    // The plan keeps the amount asked for.
    expect(res.data.moneyAmount).toEqual({
      amount: 50,
      currency: "USD",
      currencyCode: "USD",
    })
  })

  it("prepareUsdToBtcPart counts the quoted cents as what the part takes", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue({
      data: { lnUsdInvoiceFeeProbe: { errors: [], amount: 1, invoiceAmount: 501 } },
    })
    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 500 })
    expect(res.data?.cents).toBe(500)
    expect(res.data?.chargedCents).toBe(501)
  })

  it("keeps the asked amount when IBEX gives no quote", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue({
      data: { lnUsdInvoiceFeeProbe: { errors: [], amount: 1, invoiceAmount: null } },
    })
    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 500 })
    expect(res.data?.chargedCents).toBe(500)
  })
})

const probeResult = (amount: number | null, errors: { message: string }[] = []) => ({
  data: { lnUsdInvoiceFeeProbe: { errors, amount } },
})

describe("useSwap: prepareUsdToBtcPart()", () => {
  beforeEach(() => {
    let n = 0
    mockReceivePaymentBreez.mockImplementation(async () => {
      n += 1
      return { paymentRequest: `lnbc-part-${n}`, fee: 0 }
    })
  })

  it("makes an invoice for the part and returns it with IBEX's fee", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue(probeResult(3))

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 9_500 })

    // The price mock converts one for one, so 9,500 cents is 9,500 sats.
    expect(mockReceivePaymentBreez).toHaveBeenCalledWith(9_500, "Swap USD to BTC")
    expect(mockLnUsdInvoiceFeeProbe).toHaveBeenCalledWith({
      variables: { input: { paymentRequest: "lnbc-part-1", walletId: "usd-wallet-id" } },
    })
    expect(res).toEqual({
      data: {
        lnInvoice: "lnbc-part-1",
        cents: 9_500,
        chargedCents: 9_500,
        feeCents: 3,
        sats: 9_500,
      },
      err: null,
    })
  })

  it("keeps the part as planned when it and its fee fit what is left", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue(probeResult(3))

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 100, availableCents: 103 })

    expect(res.data).toMatchObject({ lnInvoice: "lnbc-part-1", cents: 100 })
    expect(mockReceivePaymentBreez).toHaveBeenCalledTimes(1)
  })

  it("makes the part again for what fits when the fee would take it past what is left", async () => {
    // The last part of a convert-it-all swap: 100 cents left, 3 of them fee.
    mockLnUsdInvoiceFeeProbe.mockResolvedValue(probeResult(3))

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 100, availableCents: 100 })

    expect(mockReceivePaymentBreez).toHaveBeenLastCalledWith(97, "Swap USD to BTC")
    expect(res).toEqual({
      data: {
        lnInvoice: "lnbc-part-2",
        cents: 97,
        chargedCents: 97,
        feeCents: 3,
        sats: 97,
      },
      err: null,
    })
  })

  it("refuses the part when nothing would be left to convert after the fee", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValue(probeResult(5))

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 100, availableCents: 4 })

    expect(res.data).toBeNull()
    expect(res.err).toContain("(amount + fee)")
    expect(mockReceivePaymentBreez).toHaveBeenCalledTimes(1)
  })

  it("refuses the part when the smaller one still does not fit", async () => {
    mockLnUsdInvoiceFeeProbe
      .mockResolvedValueOnce(probeResult(3))
      .mockResolvedValueOnce(probeResult(9))

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 100, availableCents: 100 })

    expect(res.data).toBeNull()
    expect(res.err).toContain("(amount + fee)")
  })

  it("returns the fee probe's error and a missing fee as errors, never as fee 0", async () => {
    mockLnUsdInvoiceFeeProbe.mockResolvedValueOnce(
      probeResult(null, [{ message: "Fee not found." }]),
    )
    const { current } = renderUseSwap()
    await expect(current.prepareUsdToBtcPart({ cents: 100 })).resolves.toEqual({
      data: null,
      err: "Fee not found.",
    })

    mockLnUsdInvoiceFeeProbe.mockResolvedValueOnce(probeResult(null))
    await expect(current.prepareUsdToBtcPart({ cents: 100 })).resolves.toEqual({
      data: null,
      err: i18nObject("en").errors.generic(),
    })
  })

  it("returns an error when the Bitcoin wallet gives no invoice", async () => {
    mockReceivePaymentBreez.mockResolvedValue({ paymentRequest: "" })

    const { current } = renderUseSwap()
    const res = await current.prepareUsdToBtcPart({ cents: 100 })

    expect(res).toEqual({ data: null, err: i18nObject("en").errors.generic() })
    expect(mockLnUsdInvoiceFeeProbe).not.toHaveBeenCalled()
  })
})

describe("useSwap: payUsdToBtcPart()", () => {
  it("pays the invoice from the Cash wallet and reports a paid part as settled", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(PaymentSendResult.Success))

    const { current } = renderUseSwap()
    await expect(current.payUsdToBtcPart("lnbc-part-1")).resolves.toEqual({
      outcome: "settled",
    })
    expect(mockLnInvoicePaymentSend).toHaveBeenCalledWith({
      variables: {
        input: {
          walletId: "usd-wallet-id",
          paymentRequest: "lnbc-part-1",
          memo: "Swap USD to BTC",
        },
      },
    })
    expect(mockPayLightningBreez).not.toHaveBeenCalled()
  })

  it("reports an accepted, unsettled part as sent", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(PaymentSendResult.Pending))

    const { current } = renderUseSwap()
    await expect(current.payUsdToBtcPart("lnbc-part-1")).resolves.toEqual({
      outcome: "sent",
    })
  })

  it("reports a refusal in the server's payload as rejected, with its message", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(
      sendResult(PaymentSendResult.Failure, [{ message: "Insufficient balance" }]),
    )

    const { current } = renderUseSwap()
    await expect(current.payUsdToBtcPart("lnbc-part-1")).resolves.toEqual({
      outcome: "rejected",
      message: "Insufficient balance",
    })
  })

  it("reports a FAILURE with no message as rejected, with the generic copy", async () => {
    mockLnInvoicePaymentSend.mockResolvedValue(sendResult(PaymentSendResult.Failure))

    const { current } = renderUseSwap()
    await expect(current.payUsdToBtcPart("lnbc-part-1")).resolves.toEqual({
      outcome: "rejected",
      message: i18nObject("en").errors.generic(),
    })
  })

  it("reports a lost request as unknown, not as a failure that could be retried", async () => {
    mockLnInvoicePaymentSend.mockRejectedValue(
      new ApolloError({ networkError: new Error("Network request failed") }),
    )

    const { current } = renderUseSwap()
    await expect(current.payUsdToBtcPart("lnbc-part-1")).resolves.toEqual({
      outcome: "unknown",
    })
  })

  it("reports everything it cannot read as a plain refusal as unknown", async () => {
    const { current } = renderUseSwap()

    // An invoice made seconds ago that is "already paid" was paid by an
    // earlier request for it.
    mockLnInvoicePaymentSend.mockResolvedValueOnce(
      sendResult(PaymentSendResult.AlreadyPaid),
    )
    await expect(current.payUsdToBtcPart("lnbc")).resolves.toEqual({ outcome: "unknown" })

    // A status this build does not know, or none at all.
    mockLnInvoicePaymentSend.mockResolvedValueOnce(sendResult(null))
    await expect(current.payUsdToBtcPart("lnbc")).resolves.toEqual({ outcome: "unknown" })
    mockLnInvoicePaymentSend.mockResolvedValueOnce({ data: undefined })
    await expect(current.payUsdToBtcPart("lnbc")).resolves.toEqual({ outcome: "unknown" })

    // An error riding on a status that is not FAILURE.
    mockLnInvoicePaymentSend.mockResolvedValueOnce(
      sendResult(PaymentSendResult.Pending, [{ message: "could not confirm" }]),
    )
    await expect(current.payUsdToBtcPart("lnbc")).resolves.toEqual({ outcome: "unknown" })

    // Anything thrown, ApolloError or not.
    mockLnInvoicePaymentSend.mockRejectedValueOnce("not an Error")
    await expect(current.payUsdToBtcPart("lnbc")).resolves.toEqual({ outcome: "unknown" })
  })

  it("refuses an empty invoice without asking the server to pay anything", async () => {
    const { current } = renderUseSwap()
    await expect(current.payUsdToBtcPart("")).resolves.toMatchObject({
      outcome: "rejected",
    })
    expect(mockLnInvoicePaymentSend).not.toHaveBeenCalled()
  })
})

describe("useSwap: usdBalanceCents", () => {
  it("is the Cash wallet's raw balance", () => {
    const { current } = renderUseSwap()
    expect(current.usdBalanceCents).toBe(541)
  })
})

describe("useSwap: readUsdToBtcSendVerdict()", () => {
  beforeEach(() => jest.clearAllMocks())

  it("asks the server about the invoice, for the Cash wallet, at the app's endpoint", async () => {
    mockReadSendVerdict.mockResolvedValue("failed")
    mockGetAppCheckToken.mockResolvedValue("app-check-token")
    const { result } = renderHook(() => useSwap())

    await expect(result.current.readUsdToBtcSendVerdict("lnbc1invoice")).resolves.toBe(
      "failed",
    )
    expect(mockReadSendVerdict).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "https://api.test/graphql",
        walletId: "usd-wallet-id",
        paymentRequest: "lnbc1invoice",
      }),
    )
    // The same credentials the app's GraphQL client sends.
    await expect(mockReadSendVerdict.mock.calls[0][0].headers()).resolves.toEqual({
      authorization: "Bearer app-token",
      Appcheck: "app-check-token",
    })
    mockGetAppCheckToken.mockRejectedValue(new Error("no app check"))
    await expect(mockReadSendVerdict.mock.calls[0][0].headers()).resolves.toEqual({
      authorization: "Bearer app-token",
    })
  })

  it("is unknown for an empty invoice, without asking", async () => {
    const { result } = renderHook(() => useSwap())
    await expect(result.current.readUsdToBtcSendVerdict("")).resolves.toBe("unknown")
    expect(mockReadSendVerdict).not.toHaveBeenCalled()
  })
})
