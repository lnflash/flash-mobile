/* eslint-disable camelcase -- the *_Tags names are the Spark SDK's own. */
import {
  Payment,
  PaymentDetails_Tags,
  PaymentStatus,
  PaymentType,
  SdkEvent,
  SdkEvent_Tags,
} from "@breeztech/breez-sdk-spark-react-native"

import { addEventListener, listPaymentsBreezSDK, removeEventListener } from "./spark"

export type IncomingPaymentOutcome = "arrived" | "timeout"

/** How often the wallet's own payment list is checked while waiting. */
export const INCOMING_PAYMENT_POLL_MS = 4000
/** How many of the newest payments each check reads. */
const POLL_PAGE = 20

/**
 * True when `payment` is the completed receipt of `paymentRequest` by this
 * wallet. Matched on the bolt11 itself, which is unique to the invoice: an
 * unrelated payment landing during the wait must not read as the swap.
 */
export const isReceiptOfInvoice = (payment: Payment, paymentRequest: string): boolean => {
  if (payment.paymentType !== PaymentType.Receive) return false
  if (payment.status !== PaymentStatus.Completed) return false
  const details = payment.details
  if (!details || details.tag !== PaymentDetails_Tags.Lightning) return false
  return details.inner.invoice.toLowerCase() === paymentRequest.toLowerCase()
}

/**
 * Waits until the Bitcoin wallet has received `paymentRequest`, or `timeoutMs`
 * passes.
 *
 * The backend answers a swap's payment as PENDING within a few seconds and
 * IBEX's verdict follows minutes later by webhook, which the app never sees.
 * The only outcome the phone can observe is the money arriving, so that is
 * what this watches: the SDK's PaymentSucceeded event, and the wallet's
 * payment list on an interval in case the event is missed (a listener added
 * after the event fired, or an SDK reconnect in between).
 *
 * "timeout" means "not seen to arrive", never "failed": the payment may
 * still land later, and the caller's copy has to say so.
 */
export const waitForIncomingPayment = ({
  paymentRequest,
  timeoutMs,
  pollMs = INCOMING_PAYMENT_POLL_MS,
}: {
  paymentRequest: string
  timeoutMs: number
  pollMs?: number
}): Promise<IncomingPaymentOutcome> =>
  new Promise<IncomingPaymentOutcome>((resolve) => {
    let settled = false
    let listenerId: string | undefined
    const timers: {
      poll?: ReturnType<typeof setTimeout>
      deadline?: ReturnType<typeof setTimeout>
    } = {}

    const finish = (outcome: IncomingPaymentOutcome) => {
      if (settled) return
      settled = true
      if (timers.poll) clearTimeout(timers.poll)
      if (timers.deadline) clearTimeout(timers.deadline)
      if (listenerId) removeEventListener(listenerId).catch(() => undefined)
      resolve(outcome)
    }

    const poll = async () => {
      if (settled) return
      try {
        const payments = await listPaymentsBreezSDK(0, POLL_PAGE)
        if (payments.some((payment) => isReceiptOfInvoice(payment, paymentRequest))) {
          finish("arrived")
          return
        }
      } catch {
        // A failed read is not an outcome: keep waiting for the event, the
        // next read, or the deadline.
      }
      if (!settled) timers.poll = setTimeout(poll, pollMs)
    }

    timers.deadline = setTimeout(() => finish("timeout"), timeoutMs)

    addEventListener((event: SdkEvent) => {
      if (
        event.tag === SdkEvent_Tags.PaymentSucceeded &&
        isReceiptOfInvoice(event.inner.payment, paymentRequest)
      ) {
        finish("arrived")
      }
    }).then(
      (id) => {
        listenerId = id
        // The wait ended while the listener was still being added.
        if (settled) removeEventListener(id).catch(() => undefined)
      },
      () => undefined,
    )

    // The first read runs at once: the payment can already be there.
    poll()
  })
