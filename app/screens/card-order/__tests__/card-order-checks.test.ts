import {
  cardOrderPrefill,
  checkOrderInvoice,
  orderInvoiceMatches,
  orderUrl,
  prefillScript,
  fetchOrderSummary,
  orderSummary,
} from "../card-order-checks"

const INVOICE = "lnbc2500n1p" + "q".repeat(40)
const ORDER = "ord_AB-12"

const answer = (body: unknown, status = 200) =>
  jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }))

const open = (overrides: Record<string, unknown> = {}) => ({
  id: ORDER,
  status: "awaiting_payment",
  payment: { status: "pending", paymentRequest: INVOICE },
  ...overrides,
})

describe("orderInvoiceMatches", () => {
  it("asks the order service at its own origin for that order", async () => {
    const fetchFn = answer(open())
    await expect(
      orderInvoiceMatches({ orderId: ORDER, invoice: INVOICE, fetchFn }),
    ).resolves.toBe(true)
    expect(fetchFn).toHaveBeenCalledWith(
      orderUrl(ORDER),
      expect.objectContaining({ method: "GET" }),
    )
    expect(orderUrl(ORDER)).toBe("https://getflash.io/api/cards/orders/ord_AB-12")
  })

  it("matches the invoice in either case", async () => {
    const fetchFn = answer(open())
    await expect(
      orderInvoiceMatches({ orderId: ORDER, invoice: INVOICE.toUpperCase(), fetchFn }),
    ).resolves.toBe(true)
  })

  const refusals: Array<[string, unknown, number?]> = [
    [
      "another invoice",
      open({ payment: { status: "pending", paymentRequest: "lnbc1p" + "z".repeat(40) } }),
    ],
    [
      "a paid order",
      open({ status: "paid", payment: { status: "paid", paymentRequest: null } }),
    ],
    [
      "an expired invoice",
      open({ payment: { status: "expired", paymentRequest: INVOICE } }),
    ],
    ["another order", open({ id: "ord_other" })],
    ["no payment", open({ payment: undefined })],
    ["an error answer", { error: "nf" }, 404],
    ["not an object", "nope"],
  ]
  for (const [name, body, status] of refusals) {
    it(`refuses ${name}`, async () => {
      await expect(
        orderInvoiceMatches({
          orderId: ORDER,
          invoice: INVOICE,
          fetchFn: answer(body, status),
        }),
      ).resolves.toBe(false)
    })
  }

  it("refuses when the service cannot be reached", async () => {
    const fetchFn = jest.fn(async () => {
      throw new Error("offline")
    })
    await expect(
      orderInvoiceMatches({ orderId: ORDER, invoice: INVOICE, fetchFn }),
    ).resolves.toBe(false)
  })

  it("asks nothing for an order id the page may not send", async () => {
    const fetchFn = answer(open())
    await expect(
      orderInvoiceMatches({ orderId: "../admin", invoice: INVOICE, fetchFn }),
    ).resolves.toBe(false)
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe("checkOrderInvoice", () => {
  it("returns the order's own dollar total with a match", async () => {
    const fetchFn = answer(open({ totals: { totalCents: 1700 } }))
    await expect(
      checkOrderInvoice({ orderId: ORDER, invoice: INVOICE, fetchFn }),
    ).resolves.toEqual({ totalCents: 1700 })
  })

  it("leaves the total out when the order has none it can trust", async () => {
    const fetchFn = answer(open({ totals: { totalCents: "17" } }))
    await expect(
      checkOrderInvoice({ orderId: ORDER, invoice: INVOICE, fetchFn }),
    ).resolves.toEqual({ totalCents: undefined })
  })

  it("is null when the invoice is not the order's", async () => {
    const fetchFn = answer(
      open({ payment: { status: "pending", paymentRequest: "lnbc1other" } }),
    )
    await expect(
      checkOrderInvoice({ orderId: ORDER, invoice: INVOICE, fetchFn }),
    ).resolves.toBeNull()
  })
})

describe("orderInvoiceMatches on staging", () => {
  it("sends the staging login the WebView uses", async () => {
    const fetchFn = answer(open())
    await orderInvoiceMatches({
      orderId: ORDER,
      invoice: INVOICE,
      fetchFn,
      basicAuth: { username: "u", password: "p" },
    })
    expect(fetchFn).toHaveBeenCalledWith(
      orderUrl(ORDER),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Basic dTpw" }),
      }),
    )
  })
})

describe("prefill", () => {
  it("keeps only a plain email and a two-letter region", () => {
    expect(cardOrderPrefill({ email: "a@b.co", country: "jm" })).toEqual({
      email: "a@b.co",
      country: "JM",
    })
    expect(cardOrderPrefill({ email: "not an email", country: "Jamaica" })).toEqual({})
    expect(cardOrderPrefill({ email: null, country: undefined })).toEqual({})
    expect(cardOrderPrefill({ email: "x".repeat(160) + "@b.co" })).toEqual({})
  })

  it("builds one line of data, or none", () => {
    expect(prefillScript({})).toBeNull()
    expect(prefillScript({ country: "US" })).toBe(
      'window.fcEmbed&&window.fcEmbed.prefill&&window.fcEmbed.prefill({"country":"US"});true;',
    )
  })

  it("escapes what could end a script or a line", () => {
    const line = prefillScript({ email: "a\u2028</script>@b.co" }) as string
    expect(line).not.toContain("\u2028")
    expect(line).not.toContain("<")
  })
})

describe("order summary for My card orders", () => {
  const ok = (body: unknown, status = 200) =>
    jest.fn(async () => ({ ok: status === 200, status, json: async () => body }))
  const order = (over: Record<string, unknown> = {}) => ({
    id: "ord_1",
    cards: 2,
    createdAt: "2026-12-19T10:00:00Z",
    totals: { totalCents: 2700 },
    payment: { status: "paid" },
    steps: [
      { key: "paid", done: true },
      { key: "label", done: false },
      { key: "dropped_off", done: false },
      { key: "delivered", done: false },
    ],
    ...over,
  })

  it("reads where a paid order stands", async () => {
    expect(await fetchOrderSummary({ orderId: "ord_1", fetchFn: ok(order()) })).toEqual({
      state: "paid",
      cards: 2,
      totalCents: 2700,
      createdAt: "2026-12-19T10:00:00Z",
    })
    const shipped = order({
      steps: [
        { key: "paid", done: true },
        { key: "dropped_off", done: true },
      ],
    })
    expect(orderSummary(shipped, "ord_1").state).toBe("shipped")
    const delivered = order({ steps: [{ key: "delivered", done: true }] })
    expect(orderSummary(delivered, "ord_1").state).toBe("delivered")
  })

  it("keeps an unpaid order that can still be paid, forgets one that cannot", () => {
    expect(orderSummary(order({ payment: { status: "pending" } }), "ord_1").state).toBe(
      "awaitingPayment",
    )
    expect(
      orderSummary(order({ payment: { status: "expired", renewable: true } }), "ord_1")
        .state,
    ).toBe("awaitingPayment")
    expect(orderSummary(order({ payment: { status: "expired" } }), "ord_1").state).toBe(
      "gone",
    )
  })

  it("forgets an order the service does not have; keeps it when there is no answer", async () => {
    expect(
      (await fetchOrderSummary({ orderId: "ord_1", fetchFn: ok({}, 404) })).state,
    ).toBe("gone")
    expect(
      (await fetchOrderSummary({ orderId: "ord_1", fetchFn: ok({}, 500) })).state,
    ).toBe("unknown")
    const fails = jest.fn(async () => {
      throw new Error("offline")
    })
    expect((await fetchOrderSummary({ orderId: "ord_1", fetchFn: fails })).state).toBe(
      "unknown",
    )
  })

  it("does not trust an answer for another order or odd values", () => {
    expect(orderSummary(order({ id: "ord_2" }), "ord_1").state).toBe("unknown")
    expect(
      orderSummary(order({ cards: -1, totals: { totalCents: "1" } }), "ord_1"),
    ).toEqual({
      state: "paid",
      cards: undefined,
      totalCents: undefined,
      createdAt: "2026-12-19T10:00:00Z",
    })
  })
})
