// Checks the app makes before it pays an eCash Card order, apart from the page.
//
// The order page asks the app to pay an invoice. The page could be wrong or
// tampered with, so before the app shows its own confirm screen it asks the
// order service, over its own connection, for the order and checks that the
// invoice is that order's open invoice. The amount shown and paid is always
// the one in the invoice itself.

import { CARD_ORDER_ORIGIN } from "@app/config/appinfo"

import { isOrderId } from "./card-order-bridge"

export const ORDER_CHECK_TIMEOUT_MS = 8000

type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>

export const orderUrl = (orderId: string): string =>
  `${CARD_ORDER_ORIGIN}/api/cards/orders/${encodeURIComponent(orderId)}`

const field = (obj: unknown, key: string): unknown =>
  typeof obj === "object" &&
  obj !== null &&
  Object.prototype.hasOwnProperty.call(obj, key)
    ? (obj as Record<string, unknown>)[key]
    : undefined

// True only when the order service says this order is waiting for payment
// and its invoice on show is exactly this one. Anything else, including no
// answer in time, is false: the app does not pay what it could not check.
export const orderInvoiceMatches = async ({
  orderId,
  invoice,
  fetchFn = fetch as unknown as FetchLike,
  timeoutMs = ORDER_CHECK_TIMEOUT_MS,
  basicAuth,
}: {
  orderId: string
  invoice: string
  fetchFn?: FetchLike
  timeoutMs?: number
  /** Staging only: the same login the WebView is handed (staging-login.ts). */
  basicAuth?: { username: string; password: string }
}): Promise<boolean> => {
  if (!isOrderId(orderId) || typeof invoice !== "string" || invoice.length === 0) {
    return false
  }
  const controller = typeof AbortController === "function" ? new AbortController() : null
  const timer = setTimeout(() => controller?.abort(), timeoutMs)
  try {
    const res = await fetchFn(orderUrl(orderId), {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...(basicAuth
          ? {
              Authorization: `Basic ${Buffer.from(
                `${basicAuth.username}:${basicAuth.password}`,
                "utf8",
              ).toString("base64")}`,
            }
          : {}),
      },
      signal: controller?.signal,
    })
    if (!res.ok || res.status !== 200) return false
    const body = await res.json()
    if (field(body, "id") !== orderId) return false
    if (field(body, "status") !== "awaiting_payment") return false
    const payment = field(body, "payment")
    if (field(payment, "status") !== "pending") return false
    const request = field(payment, "paymentRequest")
    return typeof request === "string" && request.toLowerCase() === invoice.toLowerCase()
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

// The account email and the phone's region, for the order page to fill in
// empty fields. Each value is checked here, and again by the page.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const COUNTRY_PATTERN = /^[A-Z]{2}$/

export type CardOrderPrefill = { email?: string; country?: string }

export const cardOrderPrefill = ({
  email,
  country,
}: {
  email?: string | null
  country?: string | null
}): CardOrderPrefill => {
  const out: CardOrderPrefill = {}
  if (typeof email === "string" && email.length <= 160 && EMAIL_PATTERN.test(email)) {
    out.email = email
  }
  const code = typeof country === "string" ? country.toUpperCase() : ""
  if (COUNTRY_PATTERN.test(code)) out.country = code
  return out
}

// The one line the app injects to hand the page its prefill. The values go in
// as JSON, with the two characters JSON allows but a script does not escaped,
// and the line carries nothing else.
export const prefillScript = (prefill: CardOrderPrefill): string | null => {
  if (!prefill.email && !prefill.country) return null
  const json = JSON.stringify(prefill)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/</g, "\\u003c")
  return `window.fcEmbed&&window.fcEmbed.prefill&&window.fcEmbed.prefill(${json});true;`
}
