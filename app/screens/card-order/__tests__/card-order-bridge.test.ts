import { Linking, Platform } from "react-native"
// The library's own gate in front of onShouldStartLoadWithRequest: what the
// WebView runs on every navigation, on both platforms.
import { createOnShouldStartLoadWithRequest } from "react-native-webview/lib/WebViewShared"
import { CARD_ORDER_ORIGIN, CARD_ORDER_URL } from "@app/config/appinfo"

import {
  INJECT_BACK,
  INJECT_POLL,
  MAX_MESSAGE_LENGTH,
  buildCardOrderUrl,
  isAllowedPageUrl,
  isInvoice,
  isOrderPageUrl,
  parseCardOrderMessage,
  routeNavigation,
  cardOrderRoutingProps,
  isOrderOrigin,
} from "../card-order-bridge"

const PAGE = "https://getflash.io/cards/"
const STATUS_PAGE = "https://getflash.io/cards/order/?id=abc_123"
const INVOICE = "lnbc2500n1p" + "q".repeat(40)
const ORDER_ID = "ord_AB-12"
// Hostile script addresses, built in two parts so the lint rule against
// writing script addresses in code does not fire on test input.
const SCRIPT = ["java", "script:"].join("")

const msg = (body: unknown): string => JSON.stringify(body)
const pay = (fields: Record<string, unknown> = {}): string =>
  msg({ v: 1, type: "pay", orderId: ORDER_ID, invoice: INVOICE, ...fields })

// One test per row; each "%s" in the name takes the next value of the row.
const eachRow =
  <Row extends unknown[]>(rows: Row[]) =>
  (name: string, fn: (...row: Row) => void): void => {
    for (const row of rows) {
      const title = row.reduce<string>(
        (text, value) => text.replace("%s", String(value)),
        name,
      )
      it(title, () => fn(...row))
    }
  }

describe("card order constants", () => {
  it("uses the order page address from the app config", () => {
    expect(CARD_ORDER_ORIGIN).toBe("https://getflash.io")
    expect(CARD_ORDER_URL).toBe("https://getflash.io/cards/")
  })

  it("injects only the two fixed lines", () => {
    expect(INJECT_BACK).toBe("window.fcEmbed&&window.fcEmbed.back();true;")
    expect(INJECT_POLL).toBe("window.fcEmbed&&window.fcEmbed.poll();true;")
  })
})

describe("isInvoice", () => {
  it("accepts a Lightning invoice in either case", () => {
    expect(isInvoice(INVOICE)).toBe(true)
    expect(isInvoice(INVOICE.toUpperCase())).toBe(true)
    expect(isInvoice("lnbc1" + "q".repeat(17))).toBe(true)
    expect(isInvoice("lnbc1" + "q".repeat(1997))).toBe(true)
  })

  eachRow<[string, string]>([
    ["empty", ""],
    ["too short", "ln" + "a".repeat(19)],
    ["too long", "ln" + "a".repeat(2001)],
    ["no ln prefix", "bc1" + "q".repeat(40)],
    ["a space inside", "lnbc2500n1p " + "q".repeat(40)],
    ["a trailing newline", INVOICE + "\n"],
    ["a leading space", " " + INVOICE],
    ["a scheme in front", "lightning:" + INVOICE],
    ["a second scheme inside", INVOICE + "lightning:" + INVOICE],
    ["a query", INVOICE + "?amount=1"],
    ["a look-alike letter", "lnbc2500n1p" + "q".repeat(39) + "\u0430"],
    ["punctuation", "lnbc2500n1p-" + "q".repeat(40)],
  ])("refuses %s", (_label, value) => {
    expect(isInvoice(value)).toBe(false)
  })

  it("refuses non-strings without throwing", () => {
    expect(isInvoice(42 as unknown as string)).toBe(false)
    expect(isInvoice(null as unknown as string)).toBe(false)
  })
})

describe("parseCardOrderMessage: accepted messages", () => {
  it("accepts nav with either value", () => {
    expect(
      parseCardOrderMessage(PAGE, PAGE, msg({ v: 1, type: "nav", canGoBack: true })),
    ).toEqual({
      type: "nav",
      canGoBack: true,
    })
    expect(
      parseCardOrderMessage(
        STATUS_PAGE,
        STATUS_PAGE,
        msg({ v: 1, type: "nav", canGoBack: false }),
      ),
    ).toEqual({ type: "nav", canGoBack: false })
  })

  it("accepts order and close; paid is not a message any more", () => {
    expect(
      parseCardOrderMessage(PAGE, PAGE, msg({ v: 1, type: "order", orderId: ORDER_ID })),
    ).toEqual({ type: "order", orderId: ORDER_ID })
    expect(
      parseCardOrderMessage(PAGE, PAGE, msg({ v: 1, type: "paid", orderId: ORDER_ID })),
    ).toBeNull()
    expect(parseCardOrderMessage(PAGE, PAGE, msg({ v: 1, type: "close" }))).toEqual({
      type: "close",
    })
  })

  it("accepts pay and returns the invoice in lower case", () => {
    expect(parseCardOrderMessage(PAGE, PAGE, pay())).toEqual({
      type: "pay",
      orderId: ORDER_ID,
      invoice: INVOICE,
    })
    expect(
      parseCardOrderMessage(PAGE, PAGE, pay({ invoice: INVOICE.toUpperCase() })),
    ).toEqual({
      type: "pay",
      orderId: ORDER_ID,
      invoice: INVOICE,
    })
  })

  it("keeps only the known fields", () => {
    expect(
      parseCardOrderMessage(
        PAGE,
        PAGE,
        msg({ v: 1, type: "close", token: "x", orderId: ORDER_ID }),
      ),
    ).toEqual({ type: "close" })
    expect(
      parseCardOrderMessage(PAGE, PAGE, pay({ amount: 1, extra: { a: 1 } })),
    ).toEqual({
      type: "pay",
      orderId: ORDER_ID,
      invoice: INVOICE,
    })
  })

  it("accepts a message of exactly the size limit", () => {
    const base = msg({ v: 1, type: "close" })
    const padded = base.slice(0, -1) + " ".repeat(MAX_MESSAGE_LENGTH - base.length) + "}"
    expect(padded).toHaveLength(MAX_MESSAGE_LENGTH)
    expect(parseCardOrderMessage(PAGE, PAGE, padded)).toEqual({ type: "close" })
  })

  it("accepts the same host written in upper case or with the default port", () => {
    expect(
      parseCardOrderMessage(
        "https://GETFLASH.IO/cards/",
        "https://GETFLASH.IO/cards/",
        pay(),
      ),
    ).not.toBeNull()
    expect(
      parseCardOrderMessage(
        "https://getflash.io:443/cards/",
        "https://getflash.io:443/cards/",
        pay(),
      ),
    ).not.toBeNull()
  })

  it("holds no state: a repeated message parses the same each time", () => {
    const first = parseCardOrderMessage(PAGE, PAGE, pay())
    const second = parseCardOrderMessage(PAGE, PAGE, pay())
    expect(second).toEqual(first)
    expect(second).not.toBe(first)
  })
})

describe("parseCardOrderMessage: refused sources", () => {
  eachRow<[string, string]>([
    [
      "a look-alike host with the real name in front",
      "https://getflash.io.evil.example/cards/",
    ],
    ["a look-alike host with the real name at the end", "https://evilgetflash.io/cards/"],
    ["a subdomain", "https://www.getflash.io/cards/"],
    ["user info before another host", "https://getflash.io@evil.example/cards/"],
    ["user info on the real host", "https://user:pw@getflash.io/cards/"],
    ["a user name only on the real host", "https://getflash.io@getflash.io/cards/"],
    ["plain http", "http://getflash.io/cards/"],
    ["another port", "https://getflash.io:8443/cards/"],
    ["the site root", "https://getflash.io/"],
    ["a path that only starts like cards", "https://getflash.io/cardsx/"],
    ["/cards with no slash", "https://getflash.io/cards"],
    ["the admin pages", "https://getflash.io/cards/admin/"],
    ["the admin page with no slash", "https://getflash.io/cards/admin"],
    ["the admin pages in upper case", "https://getflash.io/cards/ADMIN/"],
    ["dot segments to the admin pages", "https://getflash.io/cards/x/../admin/"],
    [
      "encoded dot segments to the admin pages",
      "https://getflash.io/cards/%2e%2e/cards/admin/",
    ],
    ["an encoded letter in admin", "https://getflash.io/cards/%61dmin/"],
    ["a double slash before admin", "https://getflash.io/cards//admin/"],
    ["dot segments out of cards", "https://getflash.io/cards/../index.html"],
    ["a broken percent code", "https://getflash.io/cards/%E0%A4%A/"],
    ["a scheme-relative address", "//getflash.io/cards/"],
    ["javascript", SCRIPT + "alert(1)"],
    ["a data address", "data:text/html,<script>alert(1)</script>"],
    ["about:blank", "about:blank"],
    ["a file address", "file:///cards/"],
    ["a leading space", " https://getflash.io/cards/"],
    ["a newline inside", "https://getflash.io/ca\nrds/"],
    ["an empty source", ""],
    ["not an address", "getflash.io/cards/"],
  ])("refuses %s", (_label, source) => {
    expect(isOrderPageUrl(source)).toBe(false)
    expect(parseCardOrderMessage(source, source, pay())).toBeNull()
  })

  it("refuses a source that is not a string", () => {
    expect(
      parseCardOrderMessage(
        undefined as unknown as string,
        undefined as unknown as string,
        pay(),
      ),
    ).toBeNull()
    expect(
      parseCardOrderMessage(
        { href: PAGE } as unknown as string,
        { href: PAGE } as unknown as string,
        pay(),
      ),
    ).toBeNull()
  })
})

describe("parseCardOrderMessage: refused data", () => {
  eachRow<[string, unknown]>([
    ["an object instead of a string", { v: 1, type: "close" }],
    ["a number", 1],
    ["null", null],
    ["undefined", undefined],
    ["text that is not JSON", "close"],
    ["broken JSON", '{"v":1,"type":"close"'],
    ["a JSON array", msg([{ v: 1, type: "close" }])],
    ["a JSON string", msg('{"v":1,"type":"close"}')],
    ["JSON null", "null"],
    ["a JSON number", "1"],
    ["v missing", msg({ type: "close" })],
    ["v 2", msg({ v: 2, type: "close" })],
    ["v as a string", msg({ v: "1", type: "close" })],
    ["v true", msg({ v: true, type: "close" })],
    ["type missing", msg({ v: 1 })],
    ["an unknown type", msg({ v: 1, type: "send" })],
    ["a type in another case", msg({ v: 1, type: "CLOSE" })],
    ["a type that is not a string", msg({ v: 1, type: 1 })],
    ["a type from the object prototype", msg({ v: 1, type: "constructor" })],
    ["fields hidden behind __proto__", '{"__proto__":{"v":1,"type":"close"}}'],
    ["canGoBack as a string", msg({ v: 1, type: "nav", canGoBack: "true" })],
    ["canGoBack as a number", msg({ v: 1, type: "nav", canGoBack: 1 })],
    ["canGoBack missing", msg({ v: 1, type: "nav" })],
    ["canGoBack null", msg({ v: 1, type: "nav", canGoBack: null })],
  ])("refuses %s", (_label, data) => {
    expect(parseCardOrderMessage(PAGE, PAGE, data)).toBeNull()
  })

  it("refuses a message over the size limit", () => {
    const base = msg({ v: 1, type: "close" })
    const padded =
      base.slice(0, -1) + " ".repeat(MAX_MESSAGE_LENGTH + 1 - base.length) + "}"
    expect(padded).toHaveLength(MAX_MESSAGE_LENGTH + 1)
    expect(parseCardOrderMessage(PAGE, PAGE, padded)).toBeNull()
    expect(
      parseCardOrderMessage(PAGE, PAGE, pay({ invoice: "ln" + "a".repeat(5000) })),
    ).toBeNull()
  })

  eachRow<[string, unknown]>([
    ["empty", ""],
    ["too long", "a".repeat(65)],
    ["with a space", "ord 1"],
    ["with a slash", "ord/1"],
    ["with dots", "../admin"],
    ["with markup", "<script>"],
    ["with a percent code", "ord%2F1"],
    ["with an ampersand", "ord&theme=x"],
    ["a number", 123],
    ["null", null],
    ["missing", undefined],
  ])("refuses an order id that is %s", (_label, orderId) => {
    expect(
      parseCardOrderMessage(PAGE, PAGE, msg({ v: 1, type: "order", orderId })),
    ).toBeNull()
    expect(
      parseCardOrderMessage(PAGE, PAGE, msg({ v: 1, type: "paid", orderId })),
    ).toBeNull()
    expect(parseCardOrderMessage(PAGE, PAGE, pay({ orderId }))).toBeNull()
  })

  it("accepts an order id at the 64 character limit", () => {
    const orderId = "a".repeat(64)
    expect(
      parseCardOrderMessage(PAGE, PAGE, msg({ v: 1, type: "order", orderId })),
    ).toEqual({
      type: "order",
      orderId,
    })
  })

  eachRow<[string, unknown]>([
    ["too short", "ln" + "a".repeat(19)],
    ["too long", "ln" + "a".repeat(2001)],
    ["with a space", "lnbc2500n1p " + "q".repeat(40)],
    ["with a scheme in front", "lightning:" + INVOICE],
    ["with a second scheme inside", INVOICE + "lightning:" + INVOICE],
    ["with a trailing newline", INVOICE + "\n"],
    ["not alphanumeric", "lnbc2500n1p_" + "q".repeat(40)],
    ["an on-chain address", "bc1" + "q".repeat(40)],
    ["a number", 42],
    ["an array", [INVOICE]],
    ["missing", undefined],
  ])("refuses an invoice that is %s", (_label, invoice) => {
    expect(parseCardOrderMessage(PAGE, PAGE, pay({ invoice }))).toBeNull()
  })

  it("never throws on hostile input", () => {
    const hostile: unknown[] = [
      Symbol("x"),
      () => 1,
      new Proxy(
        {},
        {
          get: () => {
            throw new Error("trap")
          },
        },
      ),
      "\u0000",
      "{".repeat(4000),
      "[".repeat(4000),
    ]
    for (const data of hostile) {
      expect(() => parseCardOrderMessage(PAGE, PAGE, data)).not.toThrow()
      expect(parseCardOrderMessage(PAGE, PAGE, data)).toBeNull()
    }
  })
})

describe("routeNavigation", () => {
  eachRow<[string, boolean]>([
    ["about:blank", true],
    ["about:blank", false],
    ["about:srcdoc", true],
    ["about:srcdoc", false],
    [PAGE, true],
    [STATUS_PAGE, true],
    ["https://getflash.io/cards/?embed=flash&theme=dark", true],
    ["https://getflash.io/cards/terms.html", true],
  ])("loads %s (top frame %s)", (url, isTopFrame) => {
    expect(routeNavigation(url, isTopFrame)).toEqual({ kind: "load" })
  })

  eachRow<[string, string, boolean]>([
    ["the order page in a subframe", PAGE, false],
    ["another https address in a subframe", "https://example.com/", false],
    ["a pay link in a subframe", "lightning:" + INVOICE, false],
    ["the admin pages", "https://getflash.io/cards/admin/", true],
    ["the admin page with no slash", "https://getflash.io/cards/admin", true],
    ["the admin pages in upper case", "https://getflash.io/cards/Admin/orders", true],
    ["dot segments to the admin pages", "https://getflash.io/cards/x/../admin/", true],
    [
      "encoded dot segments to the admin pages",
      "https://getflash.io/cards/%2e%2e/cards/admin/",
      true,
    ],
    ["an encoded letter in admin", "https://getflash.io/cards/%61dmin/", true],
    ["a double slash before admin", "https://getflash.io/cards//admin/", true],
    ["user info on the admin pages", "https://u:p@getflash.io/cards/admin/", true],
    ["plain http to the order page", "http://getflash.io/cards/", true],
    ["plain http elsewhere", "http://example.com/", true],
    ["javascript", SCRIPT + "alert(1)", true],
    ["javascript in upper case", SCRIPT.toUpperCase() + "alert(1)", true],
    ["javascript split by a newline", "java\nscript:alert(1)", true],
    ["a data address", "data:text/html,<script>alert(1)</script>", true],
    ["a blob address", "blob:https://getflash.io/1234", true],
    ["a file address", "file:///etc/hosts", true],
    ["an Android intent", "intent://scan/#Intent;scheme=zxing;end", true],
    ["a phone number", "tel:+18765550100", true],
    ["another about page", "about:config", true],
    ["a scheme-relative address", "//evil.example/", true],
    ["an empty address", "", true],
    ["a leading space", " https://getflash.io/cards/", true],
  ])("blocks %s", (_label, url, isTopFrame) => {
    expect(routeNavigation(url, isTopFrame)).toEqual({ kind: "block" })
  })

  eachRow<[string, string]>([
    [
      "a look-alike host with the real name in front",
      "https://getflash.io.evil.example/cards/",
    ],
    ["a look-alike host with the real name at the end", "https://evilgetflash.io/cards/"],
    ["user info before another host", "https://getflash.io@evil.example/"],
    ["user info on the order page", "https://user:pw@getflash.io/cards/"],
    ["another port", "https://getflash.io:8443/cards/"],
    ["the site root", "https://getflash.io/"],
    ["the site's terms", "https://getflash.io/terms"],
    ["another site", "https://example.com/privacy"],
    ["email", "mailto:support@getflash.io"],
  ])("opens %s outside and never loads it", (_label, url) => {
    const route = routeNavigation(url, true)
    expect(route.kind).toBe("external")
    expect(route).toEqual({ kind: "external", url: new URL(url).href })
  })

  it("sends the parsed address outside, not the raw text", () => {
    expect(routeNavigation("https://EXAMPLE.com/a/../b", true)).toEqual({
      kind: "external",
      url: "https://example.com/b",
    })
  })

  eachRow<[string, string]>([
    ["flash://", "flash://" + INVOICE],
    ["flash:", "flash:" + INVOICE],
    ["lightning:", "lightning:" + INVOICE],
    ["an upper case scheme", "LIGHTNING:" + INVOICE],
    ["a mixed case scheme", "Flash://" + INVOICE],
    ["an upper case invoice", "lightning:" + INVOICE.toUpperCase()],
  ])("turns a pay link with %s into a pay, in lower case", (_label, url) => {
    expect(routeNavigation(url, true)).toEqual({ kind: "pay", invoice: INVOICE })
  })

  eachRow<[string, string]>([
    ["lightning:// (not a form the page uses)", "lightning://" + INVOICE],
    ["no invoice", "lightning:"],
    ["flash:// with no invoice", "flash://"],
    ["a short invoice", "lightning:ln" + "a".repeat(19)],
    ["a long invoice", "lightning:ln" + "a".repeat(2001)],
    ["a space inside", "lightning:lnbc2500n1p " + "q".repeat(40)],
    ["an encoded space inside", "lightning:lnbc2500n1p%20" + "q".repeat(40)],
    ["a second scheme", "lightning:lightning:" + INVOICE],
    [
      "a second scheme after the invoice",
      "lightning:" + INVOICE + "lightning:" + INVOICE,
    ],
    ["a query", "flash://" + INVOICE + "?amount=1"],
    ["an on-chain address", "lightning:bitcoin:bc1" + "q".repeat(40)],
    ["a look-alike scheme", "flashx:" + INVOICE],
  ])("blocks a pay link with %s", (_label, url) => {
    expect(routeNavigation(url, true)).toEqual({ kind: "block" })
  })

  it("never throws and blocks what is not a string", () => {
    expect(routeNavigation(undefined as unknown as string, true)).toEqual({
      kind: "block",
    })
    expect(routeNavigation({} as unknown as string, true)).toEqual({ kind: "block" })
    expect(routeNavigation(PAGE, "yes" as unknown as boolean)).toEqual({ kind: "block" })
  })
})

describe("buildCardOrderUrl", () => {
  it("builds the start page for each theme", () => {
    expect(buildCardOrderUrl({ theme: "light" })).toBe(
      "https://getflash.io/cards/?embed=flash&theme=light",
    )
    expect(buildCardOrderUrl({ theme: "dark" })).toBe(
      "https://getflash.io/cards/?embed=flash&theme=dark",
    )
  })

  it("builds the status page for a valid order id", () => {
    expect(buildCardOrderUrl({ theme: "dark", orderId: ORDER_ID })).toBe(
      "https://getflash.io/cards/order/?id=ord_AB-12&embed=flash&theme=dark",
    )
  })

  eachRow<[string, string]>([
    ["empty", ""],
    ["with query words", "x&theme=evil"],
    ["a path", "../admin/"],
    ["too long", "a".repeat(65)],
  ])("falls back to the start page for an order id that is %s", (_label, orderId) => {
    expect(buildCardOrderUrl({ theme: "light", orderId })).toBe(
      "https://getflash.io/cards/?embed=flash&theme=light",
    )
  })

  it("uses light for an unknown theme word", () => {
    expect(buildCardOrderUrl({ theme: "x&id=1" as unknown as "light" })).toBe(
      "https://getflash.io/cards/?embed=flash&theme=light",
    )
  })

  it("builds only addresses the web view will load", () => {
    for (const url of [
      buildCardOrderUrl({ theme: "light" }),
      buildCardOrderUrl({ theme: "dark", orderId: ORDER_ID }),
    ]) {
      expect(isOrderPageUrl(url)).toBe(true)
      expect(routeNavigation(url, true)).toEqual({ kind: "load" })
    }
  })
})

describe("messages: the two platforms' shapes (B2)", () => {
  // iOS reports the main frame's full address; Android (WebMessageListener)
  // reports only the sending frame's origin, with no path.
  const IOS_EVENT_URL = STATUS_PAGE
  const ANDROID_EVENT_URL = "https://getflash.io"

  it("accepts an Android message (origin only) while the WebView is on the order page", () => {
    expect(isOrderOrigin(ANDROID_EVENT_URL)).toBe(true)
    expect(parseCardOrderMessage(ANDROID_EVENT_URL, PAGE, pay())).toEqual({
      type: "pay",
      orderId: ORDER_ID,
      invoice: INVOICE.toLowerCase(),
    })
    expect(
      parseCardOrderMessage(ANDROID_EVENT_URL, STATUS_PAGE, msg({ v: 1, type: "close" })),
    ).toEqual({ type: "close" })
  })

  it("accepts an iOS message (full address) while the WebView is on the order page", () => {
    expect(parseCardOrderMessage(IOS_EVENT_URL, STATUS_PAGE, pay())).not.toBeNull()
  })

  eachRow<[string, string | null]>([
    ["unknown (no navigation event yet)", null],
    ["the site's home page", "https://getflash.io/"],
    ["an admin page", "https://getflash.io/cards/admin/"],
    ["another host", "https://evil.example/cards/"],
    ["a look-alike host", "https://getflash.io.evil.example/cards/"],
  ])(
    "refuses a message from the right origin while the WebView is on %s",
    (_l, current) => {
      expect(parseCardOrderMessage(ANDROID_EVENT_URL, current, pay())).toBeNull()
      expect(parseCardOrderMessage(IOS_EVENT_URL, current, pay())).toBeNull()
    },
  )

  eachRow<[string, string]>([
    ["another host", "https://evil.example"],
    ["a look-alike host", "https://getflash.io.evil.example"],
    ["http", "http://getflash.io"],
    ["a user name", "https://user@getflash.io"],
    ["another port", "https://getflash.io:8443"],
    ["a sub-domain", "https://www.getflash.io"],
    ["about:blank", "about:blank"],
    ["an empty string", ""],
  ])("refuses a message whose origin is %s, even on the order page", (_l, eventUrl) => {
    expect(isOrderOrigin(eventUrl)).toBe(false)
    expect(parseCardOrderMessage(eventUrl, PAGE, pay())).toBeNull()
  })
})

describe("routing through the props the screen passes, in the library's own gate (S1)", () => {
  const setupRouting = () => {
    const onPay = jest.fn()
    const openExternal = jest.fn()
    const loadRequest = jest.fn()
    const canOpen = jest.spyOn(Linking, "canOpenURL").mockResolvedValue(true)
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true)
    const props = cardOrderRoutingProps({ onPay, openExternal })
    const gate = createOnShouldStartLoadWithRequest(
      loadRequest,
      props.originWhitelist,
      props.onShouldStartLoadWithRequest,
    )
    const navigate = (url: string, isTopFrame = true) =>
      gate({ nativeEvent: { url, isTopFrame, lockIdentifier: 7 } } as never)
    return { onPay, openExternal, loadRequest, canOpen, open, navigate }
  }

  afterEach(() => jest.restoreAllMocks())

  it("passes every scheme to routeNavigation; the library never opens one itself", () => {
    const r = setupRouting()
    const urls = [
      PAGE,
      "flash:" + INVOICE,
      "lightning:" + INVOICE,
      "http://getflash.io/cards/",
      "tel:+15555550100",
      "intent://scan#Intent;scheme=zxing;end",
      "data:text/html,hello",
      "https://example.com/terms",
    ]
    urls.forEach((url) => r.navigate(url))
    expect(r.canOpen).not.toHaveBeenCalled()
    expect(r.open).not.toHaveBeenCalled()
    expect(
      r.loadRequest.mock.calls.map(([shouldStart, url]) => [url, shouldStart]),
    ).toEqual(urls.map((url) => [url, url === PAGE]))
  })

  it("hands a flash: or lightning: invoice link to the pay hand-off and loads nothing", () => {
    const r = setupRouting()
    r.navigate("flash:" + INVOICE)
    r.navigate("lightning:" + INVOICE.toUpperCase())
    expect(r.onPay.mock.calls).toEqual([[INVOICE.toLowerCase()], [INVOICE.toLowerCase()]])
    expect(r.openExternal).not.toHaveBeenCalled()
  })

  it("blocks http:, tel: and intent: without opening them anywhere", () => {
    const r = setupRouting()
    r.navigate("http://getflash.io/cards/")
    r.navigate("tel:+15555550100")
    r.navigate("intent://scan#Intent;scheme=zxing;end")
    expect(r.onPay).not.toHaveBeenCalled()
    expect(r.openExternal).not.toHaveBeenCalled()
    expect(r.open).not.toHaveBeenCalled()
  })

  it("opens another https address outside the app through the app's own route", () => {
    const r = setupRouting()
    r.navigate("https://example.com/terms")
    expect(r.openExternal).toHaveBeenCalledWith("https://example.com/terms")
    expect(r.open).not.toHaveBeenCalled()
  })

  it("blocks a sub-frame load of the order page", () => {
    const r = setupRouting()
    r.navigate(PAGE, false)
    expect(r.loadRequest).toHaveBeenCalledWith(false, PAGE, 7)
  })

  it("sends a new window's address through the same route", () => {
    const r = setupRouting()
    r.onPay.mockClear()
    cardOrderRoutingProps({ onPay: r.onPay, openExternal: r.openExternal }).onOpenWindow({
      nativeEvent: { targetUrl: "flash:" + INVOICE },
    })
    expect(r.onPay).toHaveBeenCalledWith(INVOICE.toLowerCase())
  })

  it("the old https-only whitelist would have sent flash: links to the phone (regression)", () => {
    const loadRequest = jest.fn()
    const open = jest.spyOn(Linking, "canOpenURL").mockReturnValue(
      new Promise<boolean>(() => {
        // never settles: the test only needs to see the call
      }),
    )
    const onShould = jest.fn(() => true)
    createOnShouldStartLoadWithRequest(
      loadRequest,
      ["https://*"],
      onShould,
    )({
      nativeEvent: { url: "flash:" + INVOICE, isTopFrame: true, lockIdentifier: 1 },
    } as never)
    expect(onShould).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalled()
  })
})

// Android's shape: react-native-webview never sends isTopFrame on Android and
// never asks about an iframe's first load, so a navigation cannot be tied to
// the top frame there. Only the page's own "pay" message may start a payment.
describe("routing on Android: no isTopFrame, no pay links (second review, finding 1)", () => {
  const setupAndroid = () => {
    const os = jest.replaceProperty(Platform, "OS", "android")
    const onPay = jest.fn()
    const openExternal = jest.fn()
    const loadRequest = jest.fn()
    jest.spyOn(Linking, "canOpenURL").mockResolvedValue(true)
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true)
    const props = cardOrderRoutingProps({ onPay, openExternal })
    const gate = createOnShouldStartLoadWithRequest(
      loadRequest,
      props.originWhitelist,
      props.onShouldStartLoadWithRequest,
    )
    // No isTopFrame field at all, as RNCWebViewClient sends it.
    const navigate = (url: string) =>
      gate({ nativeEvent: { url, lockIdentifier: 9 } } as never)
    return { os, onPay, openExternal, loadRequest, open, navigate, props }
  }

  afterEach(() => jest.restoreAllMocks())

  it("refuses a lightning: invoice link and never hands it to pay", () => {
    const r = setupAndroid()
    r.navigate("lightning:" + INVOICE)
    r.os.restore()
    expect(r.onPay).not.toHaveBeenCalled()
    expect(r.openExternal).not.toHaveBeenCalled()
    expect(r.open).not.toHaveBeenCalled()
    expect(r.loadRequest).toHaveBeenCalledWith(false, "lightning:" + INVOICE, 9)
  })

  it("refuses flash: links in every form", () => {
    const r = setupAndroid()
    r.navigate("flash:" + INVOICE)
    r.navigate("flash://" + INVOICE)
    r.navigate("LIGHTNING:" + INVOICE.toUpperCase())
    r.os.restore()
    expect(r.onPay).not.toHaveBeenCalled()
    expect(r.loadRequest.mock.calls.map(([shouldStart]) => shouldStart)).toEqual([
      false,
      false,
      false,
    ])
  })

  it("refuses a pay link from a new window too", () => {
    const r = setupAndroid()
    r.props.onOpenWindow({ nativeEvent: { targetUrl: "lightning:" + INVOICE } })
    r.os.restore()
    expect(r.onPay).not.toHaveBeenCalled()
  })

  it("still loads the order page and opens https links outside", () => {
    const r = setupAndroid()
    r.navigate(PAGE)
    r.navigate("https://example.com/terms")
    r.os.restore()
    expect(r.loadRequest).toHaveBeenCalledWith(true, PAGE, 9)
    expect(r.openExternal).toHaveBeenCalledWith("https://example.com/terms")
  })

  it("iOS, top frame, keeps handing a pay link to pay", () => {
    const onPay = jest.fn()
    const props = cardOrderRoutingProps({ onPay, openExternal: jest.fn() })
    expect(
      props.onShouldStartLoadWithRequest({
        url: "lightning:" + INVOICE,
        isTopFrame: true,
      }),
    ).toBe(false)
    expect(onPay).toHaveBeenCalledWith(INVOICE)
  })

  it("routeNavigation with refusePayLinks blocks pay links and nothing else", () => {
    expect(
      routeNavigation("lightning:" + INVOICE, true, { refusePayLinks: true }),
    ).toEqual({
      kind: "block",
    })
    expect(routeNavigation(PAGE, true, { refusePayLinks: true })).toEqual({
      kind: "load",
    })
  })
})

describe("isAllowedPageUrl (second review, finding 2)", () => {
  it("allows the order page, its status page and about:blank", () => {
    expect(isAllowedPageUrl(PAGE)).toBe(true)
    expect(isAllowedPageUrl(STATUS_PAGE)).toBe(true)
    expect(isAllowedPageUrl("about:blank")).toBe(true)
  })

  it("refuses everything else as a top-level page", () => {
    const refused = [
      "https://example.com/",
      "https://getflash.io/cards/admin/",
      "https://getflash.io/",
      "http://getflash.io/cards/",
      "lightning:" + INVOICE,
      "data:text/html,hello",
      undefined,
    ]
    expect(refused.map((url) => isAllowedPageUrl(url))).toEqual(refused.map(() => false))
  })
})
