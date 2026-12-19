/* eslint-disable camelcase -- the *_Tags names are the Spark SDK's own. */
import {
  Payment,
  PaymentDetails_Tags,
  PaymentStatus,
  PaymentType,
  SdkEvent,
  SdkEvent_Tags,
} from "@breeztech/breez-sdk-spark-react-native"

import { decode } from "bolt11"

import { addEventListener, listPaymentsBreezSDK, removeEventListener } from "./spark"

export type IncomingPaymentOutcome = "arrived" | "timeout"

/** How often the wallet's own payment list is checked while waiting. */
export const INCOMING_PAYMENT_POLL_MS = 4000
/** How many of the newest payments each check reads. */
const POLL_PAGE = 20

/** The invoice's payment hash, or undefined for a string that does not decode. */
export const paymentHashOf = (paymentRequest: string): string | undefined => {
  try {
    const hash = decode(paymentRequest).tagsObject.payment_hash
    return hash ? hash.toLowerCase() : undefined
  } catch {
    return undefined
  }
}

const same = (a: string | undefined, b: string | undefined): boolean =>
  Boolean(a) && Boolean(b) && a?.toLowerCase() === b?.toLowerCase()

/**
 * True when `payment` is the completed receipt of `paymentRequest` by this
 * wallet. Matched on the invoice or its payment hash, both unique to it: an
 * unrelated payment landing during the wait must not read as the swap.
 *
 * The SDK records a received bolt11 as Lightning details, or as Spark details
 * when the payer settles over Spark, and either can carry the invoice, the
 * hash, or both, so every place they can appear is checked.
 */
export const isReceiptOfInvoice = (payment: Payment, paymentRequest: string): boolean => {
  if (payment.paymentType !== PaymentType.Receive) return false
  if (payment.status !== PaymentStatus.Completed) return false
  const details = payment.details
  if (!details) return false
  const hash = paymentHashOf(paymentRequest)

  if (details.tag === PaymentDetails_Tags.Lightning) {
    return (
      same(details.inner.invoice, paymentRequest) ||
      same(details.inner.htlcDetails?.paymentHash, hash)
    )
  }
  if (details.tag === PaymentDetails_Tags.Spark) {
    return (
      same(details.inner.invoiceDetails?.invoice, paymentRequest) ||
      same(details.inner.htlcDetails?.paymentHash, hash)
    )
  }
  return false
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
 *
 * Aborting `signal` ends the wait at once as "timeout", with the listener
 * and timers released, for a caller that learned the outcome another way.
 */
export const waitForIncomingPayment = ({
  paymentRequest,
  timeoutMs,
  pollMs = INCOMING_PAYMENT_POLL_MS,
  signal,
}: {
  paymentRequest: string
  timeoutMs: number
  pollMs?: number
  signal?: AbortSignal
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
      signal?.removeEventListener("abort", onAbort)
      resolve(outcome)
    }
    function onAbort() {
      finish("timeout")
    }
    if (signal?.aborted) {
      finish("timeout")
      return
    }
    signal?.addEventListener("abort", onAbort)

    const inWallet = async (): Promise<boolean> => {
      try {
        const payments = await listPaymentsBreezSDK(0, POLL_PAGE)
        return payments.some((payment) => isReceiptOfInvoice(payment, paymentRequest))
      } catch {
        // A failed read is not an outcome: keep waiting for the event, the
        // next read, or the deadline.
        return false
      }
    }

    const poll = async () => {
      if (settled) return
      if (await inWallet()) {
        finish("arrived")
        return
      }
      if (!settled) timers.poll = setTimeout(poll, pollMs)
    }

    // One last read before giving up. A phone that slept through the wait
    // wakes with the deadline already past and the event long gone; without
    // this, a payment sitting in the wallet would be called "not arrived".
    timers.deadline = setTimeout(async () => {
      if (settled) return
      finish((await inWallet()) ? "arrived" : "timeout")
    }, timeoutMs)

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
