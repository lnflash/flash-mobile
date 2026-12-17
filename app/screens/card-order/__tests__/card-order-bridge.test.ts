import { CARD_ORDER_ORIGIN, CARD_ORDER_URL } from "@app/config/appinfo"

import {
  INJECT_BACK,
  INJECT_POLL,
  MAX_MESSAGE_LENGTH,
  buildCardOrderUrl,
  isInvoice,
  isOrderPageUrl,
  parseCardOrderMessage,
  routeNavigation,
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
      parseCardOrderMessage(PAGE, msg({ v: 1, type: "nav", canGoBack: true })),
    ).toEqual({
      type: "nav",
      canGoBack: true,
    })
    expect(
      parseCardOrderMessage(STATUS_PAGE, msg({ v: 1, type: "nav", canGoBack: false })),
    ).toEqual({ type: "nav", canGoBack: false })
  })

  it("accepts order, paid and close", () => {
    expect(
      parseCardOrderMessage(PAGE, msg({ v: 1, type: "order", orderId: ORDER_ID })),
    ).toEqual({ type: "order", orderId: ORDER_ID })
    expect(
      parseCardOrderMessage(PAGE, msg({ v: 1, type: "paid", orderId: ORDER_ID })),
    ).toEqual({
      type: "paid",
      orderId: ORDER_ID,
    })
    expect(parseCardOrderMessage(PAGE, msg({ v: 1, type: "close" }))).toEqual({
      type: "close",
    })
  })

  it("accepts pay and returns the invoice in lower case", () => {
    expect(parseCardOrderMessage(PAGE, pay())).toEqual({
      type: "pay",
      orderId: ORDER_ID,
      invoice: INVOICE,
    })
    expect(parseCardOrderMessage(PAGE, pay({ invoice: INVOICE.toUpperCase() }))).toEqual({
      type: "pay",
      orderId: ORDER_ID,
      invoice: INVOICE,
    })
  })

  it("keeps only the known fields", () => {
    expect(
      parseCardOrderMessage(
        PAGE,
        msg({ v: 1, type: "close", token: "x", orderId: ORDER_ID }),
      ),
    ).toEqual({ type: "close" })
    expect(parseCardOrderMessage(PAGE, pay({ amount: 1, extra: { a: 1 } }))).toEqual({
      type: "pay",
      orderId: ORDER_ID,
      invoice: INVOICE,
    })
  })

  it("accepts a message of exactly the size limit", () => {
    const base = msg({ v: 1, type: "close" })
    const padded = base.slice(0, -1) + " ".repeat(MAX_MESSAGE_LENGTH - base.length) + "}"
    expect(padded).toHaveLength(MAX_MESSAGE_LENGTH)
    expect(parseCardOrderMessage(PAGE, padded)).toEqual({ type: "close" })
  })

  it("accepts the same host written in upper case or with the default port", () => {
    expect(parseCardOrderMessage("https://GETFLASH.IO/cards/", pay())).not.toBeNull()
    expect(parseCardOrderMessage("https://getflash.io:443/cards/", pay())).not.toBeNull()
  })

  it("holds no state: a repeated message parses the same each time", () => {
    const first = parseCardOrderMessage(PAGE, pay())
    const second = parseCardOrderMessage(PAGE, pay())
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
    expect(parseCardOrderMessage(source, pay())).toBeNull()
  })

  it("refuses a source that is not a string", () => {
    expect(parseCardOrderMessage(undefined as unknown as string, pay())).toBeNull()
    expect(parseCardOrderMessage({ href: PAGE } as unknown as string, pay())).toBeNull()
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
    expect(parseCardOrderMessage(PAGE, data)).toBeNull()
  })

  it("refuses a message over the size limit", () => {
    const base = msg({ v: 1, type: "close" })
    const padded =
      base.slice(0, -1) + " ".repeat(MAX_MESSAGE_LENGTH + 1 - base.length) + "}"
    expect(padded).toHaveLength(MAX_MESSAGE_LENGTH + 1)
    expect(parseCardOrderMessage(PAGE, padded)).toBeNull()
    expect(
      parseCardOrderMessage(PAGE, pay({ invoice: "ln" + "a".repeat(5000) })),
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
    expect(parseCardOrderMessage(PAGE, msg({ v: 1, type: "order", orderId }))).toBeNull()
    expect(parseCardOrderMessage(PAGE, msg({ v: 1, type: "paid", orderId }))).toBeNull()
    expect(parseCardOrderMessage(PAGE, pay({ orderId }))).toBeNull()
  })

  it("accepts an order id at the 64 character limit", () => {
    const orderId = "a".repeat(64)
    expect(parseCardOrderMessage(PAGE, msg({ v: 1, type: "paid", orderId }))).toEqual({
      type: "paid",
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
    expect(parseCardOrderMessage(PAGE, pay({ invoice }))).toBeNull()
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
      expect(() => parseCardOrderMessage(PAGE, data)).not.toThrow()
      expect(parseCardOrderMessage(PAGE, data)).toBeNull()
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
