/* eslint-disable camelcase -- the *_Tags names are the Spark SDK's own. */
import {
  PaymentDetails_Tags,
  PaymentStatus,
  PaymentType,
  SdkEvent_Tags,
} from "@breeztech/breez-sdk-spark-react-native"

import { isReceiptOfInvoice, waitForIncomingPayment } from "../wait-for-incoming-payment"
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

  it("does not match a payment with no Lightning details", () => {
    expect(isReceiptOfInvoice(receipt({ details: undefined }), INVOICE)).toBe(false)
    expect(
      isReceiptOfInvoice(
        receipt({ details: { tag: PaymentDetails_Tags.Spark, inner: {} } }),
        INVOICE,
      ),
    ).toBe(false)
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
})
