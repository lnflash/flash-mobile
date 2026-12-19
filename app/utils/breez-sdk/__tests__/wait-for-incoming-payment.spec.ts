/* eslint-disable camelcase -- the *_Tags names are the Spark SDK's own. */
import {
  PaymentDetails_Tags,
  PaymentStatus,
  PaymentType,
  SdkEvent_Tags,
} from "@breeztech/breez-sdk-spark-react-native"

import {
  isReceiptOfInvoice,
  paymentHashOf,
  waitForIncomingPayment,
} from "../wait-for-incoming-payment"
import { addEventListener, listPaymentsBreezSDK, removeEventListener } from "../spark"

jest.mock("../spark", () => ({
  addEventListener: jest.fn(),
  removeEventListener: jest.fn(),
  listPaymentsBreezSDK: jest.fn(),
}))

const mockAddEventListener = addEventListener as jest.Mock
const mockRemoveEventListener = removeEventListener as jest.Mock
const mockListPayments = listPaymentsBreezSDK as jest.Mock

const INVOICE = "lnbc1swapinvoice"

// A real bolt11 from the repo's fixtures, and the payment hash inside it.
const REAL_INVOICE =
  "lnbc1p4gwtwwpp5wwulk8jw0llvgjadwzuen6nxh7hgmddplj3evpgjc7n8l5kzqvmqdph2pshjgr5dusyvmrpwd5zq4mpd3kx2apq24ek2u36ypj8yetpv3kkz7qcqzzsxqzpusp5wane88x5twmdlpnu4cqrk4wd6g3tks7xgq798nt9zt68vmcnnp6q9qxpqysgqnszg0ycjk4255es2hdd3ajep3yquuvra6jn4k8shskhpzg80mrl9m9pgylahzq80aw9ekz6e47ycpcf558080xrxn6uljn54lc447rqpn9u06u"
const REAL_HASH = "73b9fb1e4e7ffec44bad70b999ea66bfae8db5a1fca3960512c7a67fd2c20336"

const receipt = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "p1",
    paymentType: PaymentType.Receive,
    status: PaymentStatus.Completed,
    details: { tag: PaymentDetails_Tags.Lightning, inner: { invoice: INVOICE } },
    ...overrides,
  } as never)

let emit: (event: unknown) => void

beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers()
  emit = () => undefined
  mockAddEventListener.mockImplementation(async (callback: (event: unknown) => void) => {
    emit = callback
    return "listener-1"
  })
  mockRemoveEventListener.mockResolvedValue(undefined)
  mockListPayments.mockResolvedValue([])
})

afterEach(() => jest.useRealTimers())

describe("isReceiptOfInvoice", () => {
  it("matches the completed receipt of this invoice, whatever the invoice's letter case", () => {
    expect(isReceiptOfInvoice(receipt(), INVOICE)).toBe(true)
    expect(isReceiptOfInvoice(receipt(), INVOICE.toUpperCase())).toBe(true)
  })

  it("does not match another invoice, a send, or a receipt that has not completed", () => {
    expect(isReceiptOfInvoice(receipt(), "lnbc1other")).toBe(false)
    expect(isReceiptOfInvoice(receipt({ paymentType: PaymentType.Send }), INVOICE)).toBe(
      false,
    )
    expect(isReceiptOfInvoice(receipt({ status: PaymentStatus.Pending }), INVOICE)).toBe(
      false,
    )
    expect(isReceiptOfInvoice(receipt({ status: PaymentStatus.Failed }), INVOICE)).toBe(
      false,
    )
  })

  it("does not match a payment with no details, or details that name no invoice", () => {
    expect(isReceiptOfInvoice(receipt({ details: undefined }), INVOICE)).toBe(false)
    expect(
      isReceiptOfInvoice(
        receipt({ details: { tag: PaymentDetails_Tags.Spark, inner: {} } }),
        INVOICE,
      ),
    ).toBe(false)
    expect(
      isReceiptOfInvoice(
        receipt({ details: { tag: PaymentDetails_Tags.Deposit, inner: {} } }),
        INVOICE,
      ),
    ).toBe(false)
  })

  it("reads the payment hash out of a real invoice, and nothing out of a string that is not one", () => {
    expect(paymentHashOf(REAL_INVOICE)).toBe(REAL_HASH)
    expect(paymentHashOf(INVOICE)).toBeUndefined()
  })

  it("matches by payment hash when the receipt carries a different spelling of the invoice", () => {
    const byHash = receipt({
      details: {
        tag: PaymentDetails_Tags.Lightning,
        inner: { invoice: "", htlcDetails: { paymentHash: REAL_HASH.toUpperCase() } },
      },
    })
    expect(isReceiptOfInvoice(byHash, REAL_INVOICE)).toBe(true)
  })

  it("matches a receipt the wallet recorded as a Spark transfer, by hash or by invoice", () => {
    const sparkByHash = receipt({
      details: {
        tag: PaymentDetails_Tags.Spark,
        inner: { htlcDetails: { paymentHash: REAL_HASH }, invoiceDetails: undefined },
      },
    })
    const sparkByInvoice = receipt({
      details: {
        tag: PaymentDetails_Tags.Spark,
        inner: { htlcDetails: undefined, invoiceDetails: { invoice: REAL_INVOICE } },
      },
    })
    const otherHash = receipt({
      details: {
        tag: PaymentDetails_Tags.Spark,
        inner: { htlcDetails: { paymentHash: "00".repeat(32) } },
      },
    })

    expect(isReceiptOfInvoice(sparkByHash, REAL_INVOICE)).toBe(true)
    expect(isReceiptOfInvoice(sparkByInvoice, REAL_INVOICE)).toBe(true)
    expect(isReceiptOfInvoice(otherHash, REAL_INVOICE)).toBe(false)
  })

  it("never matches two receipts with no hash on an invoice with no hash", () => {
    // An undecodable request has no hash; a receipt with none must not match it.
    const noHash = receipt({
      details: {
        tag: PaymentDetails_Tags.Spark,
        inner: { htlcDetails: { paymentHash: undefined } },
      },
    })
    expect(isReceiptOfInvoice(noHash, "not-an-invoice")).toBe(false)
  })
})

describe("waitForIncomingPayment", () => {
  it("resolves arrived when the wallet's event reports the invoice received", async () => {
    const wait = waitForIncomingPayment({ paymentRequest: INVOICE, timeoutMs: 60_000 })
    await jest.advanceTimersByTimeAsync(0)

    emit({ tag: SdkEvent_Tags.PaymentSucceeded, inner: { payment: receipt() } })

    await expect(wait).resolves.toBe("arrived")
    expect(mockRemoveEventListener).toHaveBeenCalledWith("listener-1")
  })

  it("ignores another payment's event and keeps waiting", async () => {
    const wait = waitForIncomingPayment({ paymentRequest: INVOICE, timeoutMs: 60_000 })
    await jest.advanceTimersByTimeAsync(0)

    emit({
      tag: SdkEvent_Tags.PaymentSucceeded,
      inner: {
        payment: receipt({
          details: { tag: PaymentDetails_Tags.Lightning, inner: { invoice: "lnbc1x" } },
        }),
      },
    })
    await jest.advanceTimersByTimeAsync(60_000)

    await expect(wait).resolves.toBe("timeout")
  })

  it("resolves arrived from the payment list when the event was missed", async () => {
    mockListPayments.mockResolvedValueOnce([]).mockResolvedValue([receipt()])

    const wait = waitForIncomingPayment({
      paymentRequest: INVOICE,
      timeoutMs: 60_000,
      pollMs: 1_000,
    })
    await jest.advanceTimersByTimeAsync(1_000)

    await expect(wait).resolves.toBe("arrived")
  })

  it("resolves arrived at once when the payment is already in the wallet", async () => {
    mockListPayments.mockResolvedValue([receipt()])

    const wait = waitForIncomingPayment({ paymentRequest: INVOICE, timeoutMs: 60_000 })
    await jest.advanceTimersByTimeAsync(0)

    await expect(wait).resolves.toBe("arrived")
  })

  it("resolves timeout, not a failure, when nothing arrives in time, and stops checking", async () => {
    const wait = waitForIncomingPayment({
      paymentRequest: INVOICE,
      timeoutMs: 10_000,
      pollMs: 1_000,
    })
    await jest.advanceTimersByTimeAsync(10_000)
    await expect(wait).resolves.toBe("timeout")

    const reads = mockListPayments.mock.calls.length
    await jest.advanceTimersByTimeAsync(30_000)
    expect(mockListPayments.mock.calls).toHaveLength(reads)
    expect(mockRemoveEventListener).toHaveBeenCalledWith("listener-1")
  })

  it("reads the wallet one last time at the deadline, so a payment that landed while the phone slept is not called missing", async () => {
    // Asleep through the wait: no event, and no poll ran until the deadline.
    mockListPayments.mockResolvedValueOnce([]).mockResolvedValue([receipt()])

    const wait = waitForIncomingPayment({
      paymentRequest: INVOICE,
      timeoutMs: 10_000,
      pollMs: 60_000,
    })
    await jest.advanceTimersByTimeAsync(10_000)

    await expect(wait).resolves.toBe("arrived")
  })

  it("keeps waiting through a payment list read that throws", async () => {
    mockListPayments
      .mockRejectedValueOnce(new Error("sdk busy"))
      .mockResolvedValue([receipt()])

    const wait = waitForIncomingPayment({
      paymentRequest: INVOICE,
      timeoutMs: 60_000,
      pollMs: 1_000,
    })
    await jest.advanceTimersByTimeAsync(1_000)

    await expect(wait).resolves.toBe("arrived")
  })

  it("still times out when the listener cannot be added", async () => {
    mockAddEventListener.mockRejectedValue(new Error("sdk not connected"))

    const wait = waitForIncomingPayment({ paymentRequest: INVOICE, timeoutMs: 5_000 })
    await jest.advanceTimersByTimeAsync(5_000)

    await expect(wait).resolves.toBe("timeout")
  })

  it("ends at once, releasing its listener and timers, when the caller aborts", async () => {
    const controller = new AbortController()
    const wait = waitForIncomingPayment({
      paymentRequest: INVOICE,
      timeoutMs: 60_000,
      pollMs: 1_000,
      signal: controller.signal,
    })
    await jest.advanceTimersByTimeAsync(1_500)
    const reads = mockListPayments.mock.calls.length
    controller.abort()

    await expect(wait).resolves.toBe("timeout")
    expect(mockRemoveEventListener).toHaveBeenCalledTimes(1)
    expect(jest.getTimerCount()).toBe(0)
    await jest.advanceTimersByTimeAsync(60_000)
    expect(mockListPayments).toHaveBeenCalledTimes(reads)
  })

  it("does not start watching for a caller that has already aborted", async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      waitForIncomingPayment({
        paymentRequest: INVOICE,
        timeoutMs: 60_000,
        signal: controller.signal,
      }),
    ).resolves.toBe("timeout")
    expect(mockAddEventListener).not.toHaveBeenCalled()
    expect(mockListPayments).not.toHaveBeenCalled()
    expect(jest.getTimerCount()).toBe(0)
  })
})
