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

const authHeader = (basicAuth?: {
  username: string
  password: string
}): Record<string, string> =>
  basicAuth
    ? {
        Authorization: `Basic ${Buffer.from(
          `${basicAuth.username}:${basicAuth.password}`,
          "utf8",
        ).toString("base64")}`,
      }
    : {}

type OrderFetch = {
  orderId: string
  fetchFn?: FetchLike
  timeoutMs?: number
  /** Staging only: the same login the WebView is handed (staging-login.ts). */
  basicAuth?: { username: string; password: string }
}

// The order as the order service shows it, over the app's own connection.
// "missing" is a 404; null is anything else that is not a 200 with JSON,
// including no answer in time.
const fetchOrder = async ({
  orderId,
  fetchFn = fetch as unknown as FetchLike,
  timeoutMs = ORDER_CHECK_TIMEOUT_MS,
  basicAuth,
}: OrderFetch): Promise<unknown | "missing" | null> => {
  if (!isOrderId(orderId)) return null
  const controller = typeof AbortController === "function" ? new AbortController() : null
  const timer = setTimeout(() => controller?.abort(), timeoutMs)
  try {
    const res = await fetchFn(orderUrl(orderId), {
      method: "GET",
      headers: { Accept: "application/json", ...authHeader(basicAuth) },
      signal: controller?.signal,
    })
    if (res.status === 404) return "missing"
    if (!res.ok || res.status !== 200) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// True only when the order service says this order is waiting for payment
// and its invoice on show is exactly this one. Anything else, including no
// answer in time, is false: the app does not pay what it could not check.
export const checkOrderInvoice = async ({
  invoice,
  ...rest
}: OrderFetch & { invoice: string }): Promise<{ totalCents?: number } | null> => {
  if (!isOrderId(rest.orderId) || typeof invoice !== "string" || invoice.length === 0) {
    return null
  }
  const body = await fetchOrder(rest)
  if (body === null || body === "missing") return null
  if (field(body, "id") !== rest.orderId) return null
  if (field(body, "status") !== "awaiting_payment") return null
  const payment = field(body, "payment")
  if (field(payment, "status") !== "pending") return null
  const request = field(payment, "paymentRequest")
  if (typeof request !== "string" || request.toLowerCase() !== invoice.toLowerCase()) {
    return null
  }
  // The order's own dollar total, shown on the confirm screen in place of the
  // invoice's sats converted at the app's price (which can be a few cents off).
  const total = field(field(body, "totals"), "totalCents")
  return {
    totalCents:
      typeof total === "number" && Number.isInteger(total) && total > 0
        ? total
        : undefined,
  }
}

export const orderInvoiceMatches = async (
  args: OrderFetch & { invoice: string },
): Promise<boolean> => (await checkOrderInvoice(args)) !== null

// Where a saved order stands, for the "My card orders" list. "gone" means the
// order can no longer be paid or does not exist, so the list forgets it;
// "unknown" means no answer this time, so the list keeps it.
export type CardOrderState =
  | "awaitingPayment"
  | "paid"
  | "shipped"
  | "delivered"
  | "gone"
  | "unknown"

export type CardOrderSummary = {
  state: CardOrderState
  cards?: number
  totalCents?: number
  createdAt?: string
}

const SHIPPED_STEPS = ["dropped_off", "in_transit", "out_for_delivery"]

export const orderSummary = (body: unknown, orderId: string): CardOrderSummary => {
  if (field(body, "id") !== orderId) return { state: "unknown" }
  const payment = field(body, "payment")
  const paymentStatus = field(payment, "status")
  const cards = field(body, "cards")
  const total = field(field(body, "totals"), "totalCents")
  const created = field(body, "createdAt")
  const base = {
    cards:
      typeof cards === "number" && Number.isInteger(cards) && cards > 0
        ? cards
        : undefined,
    totalCents:
      typeof total === "number" && Number.isInteger(total) && total >= 0
        ? total
        : undefined,
    createdAt:
      typeof created === "string" && !Number.isNaN(Date.parse(created))
        ? created
        : undefined,
  }
  if (paymentStatus === "pending") return { state: "awaitingPayment", ...base }
  if (paymentStatus === "expired") {
    return field(payment, "renewable") === true
      ? { state: "awaitingPayment", ...base }
      : { state: "gone" }
  }
  if (paymentStatus !== "paid") return { state: "unknown" }
  const steps = field(body, "steps")
  const done = (key: string) =>
    Array.isArray(steps) &&
    steps.some((s) => field(s, "key") === key && field(s, "done") === true)
  if (done("delivered")) return { state: "delivered", ...base }
  if (SHIPPED_STEPS.some(done)) return { state: "shipped", ...base }
  return { state: "paid", ...base }
}

export const fetchOrderSummary = async (args: OrderFetch): Promise<CardOrderSummary> => {
  const body = await fetchOrder(args)
  if (body === "missing") return { state: "gone" }
  if (body === null) return { state: "unknown" }
  return orderSummary(body, args.orderId)
}

// The account email and the phone's region, for the order page to fill in
// empty fields. Each value is checked here, and again by the page.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const COUNTRY_PATTERN = /^[A-Z]{2}$/

// savesOrders tells the page that this app keeps the order on the phone
// (card-order-history.ts), so the page can say where to find it again.
export type CardOrderPrefill = { email?: string; country?: string; savesOrders?: true }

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
  if (!prefill.email && !prefill.country && !prefill.savesOrders) return null
  const json = JSON.stringify(prefill)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/</g, "\\u003c")
  return `window.fcEmbed&&window.fcEmbed.prefill&&window.fcEmbed.prefill(${json});true;`
}
