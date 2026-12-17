// Checks for the embedded eCash Card order page.
//
// The order page runs inside a WebView and talks to the app through
// postMessage. Everything it sends, and every address the WebView tries to
// open, passes through the pure functions below. Anything that does not pass
// is refused: the functions return null or "block" and never throw.

import { Platform } from "react-native"

import { CARD_ORDER_ORIGIN, CARD_ORDER_URL } from "@app/config/appinfo"

export type CardOrderMessage =
  | { type: "nav"; canGoBack: boolean }
  | { type: "order"; orderId: string }
  | { type: "pay"; orderId: string; invoice: string }
  | { type: "close" }

export type CardOrderRoute =
  | { kind: "load" }
  | { kind: "external"; url: string }
  | { kind: "pay"; invoice: string }
  | { kind: "block" }

// The two fixed lines the app may inject into the page. They carry no data.
export const INJECT_BACK = "window.fcEmbed&&window.fcEmbed.back();true;"
export const INJECT_POLL = "window.fcEmbed&&window.fcEmbed.poll();true;"

export const MAX_MESSAGE_LENGTH = 4096

// A BOLT11 invoice: "ln", a network (bc, tb, tbs, bcrt), an optional amount,
// the "1" separator, then the data in the bech32 alphabet (no b, i, o or 1).
// This is a shape check only; the send flow decodes the invoice in full.
const INVOICE_PATTERN =
  /^ln(?:bc|tb|tbs|bcrt)(?:[1-9][0-9]*[munp]?)?1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+$/i
// Length after "ln": the same bounds as before.
const INVOICE_MIN_LENGTH = 2 + 20
const INVOICE_MAX_LENGTH = 2 + 2000
const ORDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
// A pay link: "flash://", "flash:" or "lightning:" (any case), then the rest.
const PAY_LINK_PATTERN = /^(?:flash:(?:\/\/)?|lightning:)(.*)$/i

// Spaces, control characters and DEL have no place in an address we act on.
const hasSpaceOrControl = (s: string): boolean => {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

const ORDER_PATH_PREFIX = "/cards/"
const ADMIN_PATH_PREFIX = "/cards/admin"

// Bech32 forbids mixed case, so an invoice is all lower or all upper case.
// "lnurl" is refused by name as well as by shape.
export const isInvoice = (s: string): boolean =>
  typeof s === "string" &&
  s.length >= INVOICE_MIN_LENGTH &&
  s.length <= INVOICE_MAX_LENGTH &&
  (s === s.toLowerCase() || s === s.toUpperCase()) &&
  !s.toLowerCase().startsWith("lnurl") &&
  INVOICE_PATTERN.test(s)

export const isOrderId = (s: unknown): s is string =>
  typeof s === "string" && ORDER_ID_PATTERN.test(s)

const parseUrl = (url: string): URL | null => {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

// The path as a server could read it: percent codes decoded, repeated
// slashes collapsed, lower case. Null when it cannot be decoded.
const normalisedPath = (pathname: string): string | null => {
  try {
    return decodeURIComponent(pathname)
      .replace(/\/{2,}/g, "/")
      .toLowerCase()
  } catch {
    return null
  }
}

// True only for the order page itself: exactly the order origin over https,
// no user name or password in the address, a path under /cards/ and not
// under /cards/admin.
export const isOrderPageUrl = (url: unknown): boolean => {
  if (typeof url !== "string" || hasSpaceOrControl(url)) return false
  const parsed = parseUrl(url)
  if (!parsed) return false
  if (parsed.protocol !== "https:") return false
  if (parsed.origin !== CARD_ORDER_ORIGIN) return false
  if (parsed.username !== "" || parsed.password !== "") return false
  if (!parsed.pathname.startsWith(ORDER_PATH_PREFIX)) return false
  const path = normalisedPath(parsed.pathname)
  if (path === null || !path.startsWith(ORDER_PATH_PREFIX)) return false
  if (path.startsWith(ADMIN_PATH_PREFIX)) return false
  return true
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype

const ownField = (obj: Record<string, unknown>, key: string): unknown =>
  Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined

// True when an address belongs to the order page's origin: https, exactly
// CARD_ORDER_ORIGIN, no user name or password. The path is not read: on
// Android the WebView reports only the sending frame's origin for a message.
export const isOrderOrigin = (url: unknown): boolean => {
  if (typeof url !== "string" || hasSpaceOrControl(url)) return false
  const parsed = parseUrl(url)
  if (!parsed) return false
  if (parsed.protocol !== "https:") return false
  if (parsed.username !== "" || parsed.password !== "") return false
  return parsed.origin === CARD_ORDER_ORIGIN
}

const readMessage = (
  eventUrl: unknown,
  currentUrl: unknown,
  data: unknown,
): CardOrderMessage | null => {
  if (!isOrderOrigin(eventUrl)) return null
  if (!isOrderPageUrl(currentUrl)) return null
  if (typeof data !== "string" || data.length > MAX_MESSAGE_LENGTH) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }
  if (!isPlainObject(parsed)) return null
  if (ownField(parsed, "v") !== 1) return null

  const type = ownField(parsed, "type")
  switch (type) {
    case "nav": {
      const canGoBack = ownField(parsed, "canGoBack")
      return typeof canGoBack === "boolean" ? { type: "nav", canGoBack } : null
    }
    case "order": {
      const orderId = ownField(parsed, "orderId")
      return isOrderId(orderId) ? { type: "order", orderId } : null
    }
    case "pay": {
      const orderId = ownField(parsed, "orderId")
      const invoice = ownField(parsed, "invoice")
      if (!isOrderId(orderId) || typeof invoice !== "string" || !isInvoice(invoice)) {
        return null
      }
      return { type: "pay", orderId, invoice: invoice.toLowerCase() }
    }
    case "close":
      return { type: "close" }
    default:
      return null
  }
}

// A message from the page. Accepted only when both hold:
// - eventUrl, the address the WebView reports for the message, has exactly the
//   order page's origin. iOS reports the full address of the frame that sent
//   the message (frameInfo), not the main frame's; Android (WebMessageListener)
//   reports only the sending frame's origin, with no path.
// - currentUrl, the WebView's own address as last reported by its navigation
//   events, is the order page itself (under /cards/, not /cards/admin).
// Then every rule for its fields. Null for anything else.
export const parseCardOrderMessage = (
  eventUrl: string,
  currentUrl: string | null,
  data: unknown,
): CardOrderMessage | null => {
  try {
    return readMessage(eventUrl, currentUrl, data)
  } catch {
    return null
  }
}

export type RouteOptions = {
  // Refuse flash: and lightning: links instead of handing them to pay. Set on
  // Android, where the WebView cannot say which frame a navigation came from.
  refusePayLinks?: boolean
}

const decideRoute = (
  url: unknown,
  isTopFrame: boolean,
  { refusePayLinks = false }: RouteOptions,
): CardOrderRoute => {
  if (typeof url !== "string" || hasSpaceOrControl(url)) return { kind: "block" }
  if (url === "about:blank" || url === "about:srcdoc") return { kind: "load" }
  if (isTopFrame !== true) return { kind: "block" }

  if (isOrderPageUrl(url)) return { kind: "load" }

  const payLink = PAY_LINK_PATTERN.exec(url)
  if (payLink) {
    if (refusePayLinks) return { kind: "block" }
    const rest = payLink[1]
    return isInvoice(rest)
      ? { kind: "pay", invoice: rest.toLowerCase() }
      : { kind: "block" }
  }

  const parsed = parseUrl(url)
  if (!parsed) return { kind: "block" }
  // The order page's own admin pages are never loaded and never opened.
  if (parsed.origin === CARD_ORDER_ORIGIN) {
    const path = normalisedPath(parsed.pathname)
    if (path === null || path.startsWith(ADMIN_PATH_PREFIX)) return { kind: "block" }
  }
  if (parsed.protocol === "https:" || parsed.protocol === "mailto:") {
    return { kind: "external", url: parsed.href }
  }
  return { kind: "block" }
}

// What the WebView does with an address it is about to open: load it, open it
// outside the app, hand an invoice to the pay flow, or refuse it.
export const routeNavigation = (
  url: string,
  isTopFrame: boolean,
  options: RouteOptions = {},
): CardOrderRoute => {
  try {
    return decideRoute(url, isTopFrame, options)
  } catch {
    return { kind: "block" }
  }
}

// True when the WebView may show this address as its top-level page: the
// order page itself or about:blank. The same rule routeNavigation applies
// before a load, used again after the fact: on Android a load can start
// without that check (no answer within the library's 250 ms, or a POST).
export const isAllowedPageUrl = (url: unknown): boolean =>
  typeof url === "string" &&
  routeNavigation(url, true, { refusePayLinks: true }).kind === "load"

// Every address the WebView may open goes through the app's own routing. The
// library opens any address that fails originWhitelist with the phone's system
// (Linking.openURL) without calling onShouldStartLoadWithRequest, so the list
// must let everything through to it: flash:, lightning:, http:, tel:, intent:
// and the rest then reach routeNavigation and its guards.
export const CARD_ORDER_ORIGIN_WHITELIST: string[] = ["*"]

// The routing props the order screen passes to its WebView, built in one place
// so a test can feed them to the library's own whitelist logic. A route of
// "load" lets the WebView load; "external" opens outside the app; "pay" hands
// the invoice to the pay hand-off; everything else is refused.
//
// Android never reports isTopFrame here and never asks about an iframe's first
// load, so the frame rule cannot hold there: on Android a pay link from any
// navigation is refused, and only the page's own validated "pay" message can
// start a payment. iOS reports isTopFrame and keeps the top-frame rule.
export const cardOrderRoutingProps = ({
  onPay,
  openExternal,
}: {
  onPay: (invoice: string) => unknown
  openExternal: (url: string) => unknown
}) => {
  const handleRoute = (url: string, isTopFrame: boolean | undefined): boolean => {
    const route =
      Platform.OS === "android"
        ? routeNavigation(url, true, { refusePayLinks: true })
        : routeNavigation(url, isTopFrame ?? true)
    switch (route.kind) {
      case "load":
        return true
      case "external":
        openExternal(route.url)
        return false
      case "pay":
        onPay(route.invoice)
        return false
      default:
        return false
    }
  }
  return {
    originWhitelist: CARD_ORDER_ORIGIN_WHITELIST,
    onShouldStartLoadWithRequest: ({
      url,
      isTopFrame,
    }: {
      url: string
      isTopFrame?: boolean
    }): boolean => handleRoute(url, isTopFrame),
    onOpenWindow: ({ nativeEvent }: { nativeEvent: { targetUrl: string } }): void => {
      handleRoute(nativeEvent.targetUrl, true)
    },
  }
}

// The address the order screen opens: the start page, or the status page of
// an order when a valid order id is known.
export const buildCardOrderUrl = ({
  theme,
  orderId,
}: {
  theme: "light" | "dark"
  orderId?: string
}): string => {
  const themeWord = theme === "dark" ? "dark" : "light"
  if (isOrderId(orderId)) {
    const url = new URL("order/", CARD_ORDER_URL)
    url.searchParams.set("id", orderId)
    url.searchParams.set("embed", "flash")
    url.searchParams.set("theme", themeWord)
    return url.toString()
  }
  const url = new URL(CARD_ORDER_URL)
  url.searchParams.set("embed", "flash")
  url.searchParams.set("theme", themeWord)
  return url.toString()
}
