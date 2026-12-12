import { Key } from "@app/components/amount-input-screen/number-pad-reducer"
import type {
  VirtualCardLoadStatus,
  VirtualCardPurchaseStatus,
  VirtualCardStep,
} from "@app/graphql/generated"
import {
  appendAmountKey,
  centsOf,
  loadErrorHint,
  loadHint,
  loadOutcomeHint,
  mergeActivity,
  recentActivity,
  toVisaCardView,
  type VisaCardLoad,
  type VisaCardLoadErrorHint,
  type VisaCardLoadOutcomeHint,
  type VisaCardRecentPurchaseStatus,
  type VisaCardScreen,
  type VisaCardViewState,
} from "@app/screens/visa-card-screen/view-model"

const baseState = (overrides: Partial<VisaCardViewState> = {}): VisaCardViewState => ({
  step: "NOT_STARTED",
  testTools: false,
  balance: null,
  card: null,
  purchases: [],
  terms: null,
  ...overrides,
})

type Purchase = VisaCardViewState["purchases"][number]

const purchase = (overrides: Partial<Purchase> = {}): Purchase => ({
  id: "purchase-1",
  merchant: "COFFEE",
  amountCents: 450,
  isCredit: false,
  createdAt: 1,
  status: "SETTLED",
  ...overrides,
})

const load = (overrides: Partial<VisaCardLoad> = {}): VisaCardLoad => ({
  id: "load-1",
  amountCents: 1000,
  status: "DONE",
  createdAt: 1,
  ...overrides,
})

const stepCases: Array<[VirtualCardStep, VisaCardScreen, boolean, boolean, boolean]> = [
  ["OFF", "off", false, false, false],
  ["CLOSED", "off", false, false, false],
  ["NOT_STARTED", "start", false, false, false],
  ["READY", "start", false, true, false],
  ["IDENTITY_NEEDED", "identity", false, false, false],
  ["IDENTITY_PENDING", "checking", false, false, true],
  ["IDENTITY_REJECTED", "rejected", false, false, false],
  ["ISSUING", "making", false, false, true],
  ["ACTIVE", "card", false, false, false],
  ["FROZEN", "card", true, false, false],
]

describe("toVisaCardView step mapping", () => {
  // Plain loop rather than test.each: the global `test` is typed without .each.
  stepCases.forEach(([step, screen, frozen, ready, waiting]) => {
    test(`${step} maps to ${screen}`, () => {
      const view = toVisaCardView(baseState({ step }))
      expect(view.screen).toBe(screen)
      expect(view.frozen).toBe(frozen)
      expect(view.ready).toBe(ready)
      expect(view.waiting).toBe(waiting)
    })
  })
})

describe("toVisaCardView purchases", () => {
  const statusCases: Array<[VirtualCardPurchaseStatus, VisaCardRecentPurchaseStatus]> = [
    ["PENDING", "pending"],
    ["SETTLED", "done"],
    ["DECLINED", "declined"],
    ["VOIDED", "declined"],
    ["FAILED", "declined"],
  ]

  // Plain loop rather than test.each: the global `test` is typed without .each.
  statusCases.forEach(([status, expected]) => {
    test(`purchase ${status} maps to ${expected}`, () => {
      const view = toVisaCardView(baseState({ purchases: [purchase({ status })] }))
      expect(view.recent[0].status).toBe(expected)
    })
  })

  test("carries the purchase id, merchant and credit flag", () => {
    const view = toVisaCardView(
      baseState({
        purchases: [purchase({ id: "p-42", merchant: "TAXI", isCredit: true })],
      }),
    )
    expect(view.recent[0]).toMatchObject({
      id: "p-42",
      merchant: "TAXI",
      credit: true,
    })
  })

  test("keeps only the three newest purchases out of five", () => {
    const purchases = [1, 2, 3, 4, 5].map((n) => purchase({ id: `p${n}`, createdAt: n }))

    const view = toVisaCardView(baseState({ purchases }))

    expect(view.recent.map((row) => row.id)).toEqual(["p5", "p4", "p3"])
  })
})

describe("toVisaCardView formatting", () => {
  test("formats expiry as MM/YY with a leading zero", () => {
    const view = toVisaCardView(
      baseState({
        card: { expMonth: 1, expYear: 2027, last4: "4242" },
      }),
    )

    expect(view.expiry).toBe("01/27")
    expect(view.last4).toBe("4242")
  })

  test("leaves expiry undefined without both card dates", () => {
    const view = toVisaCardView(baseState({ card: { expMonth: 12, expYear: null } }))

    expect(view.expiry).toBeUndefined()
  })

  test("formats available balance cents as dollars", () => {
    const small = toVisaCardView(
      baseState({ balance: { availableCents: 450, pendingCents: 0 } }),
    )
    const large = toVisaCardView(
      baseState({ balance: { availableCents: 5000, pendingCents: 0 } }),
    )

    expect(small.balance).toBe("$4.50")
    expect(large.balance).toBe("$50.00")
  })

  test("formats purchase amount cents as dollars", () => {
    const view = toVisaCardView(
      baseState({
        purchases: [
          purchase({ id: "old", amountCents: 450, createdAt: 1 }),
          purchase({ id: "new", amountCents: 5000, createdAt: 2 }),
        ],
      }),
    )

    expect(view.recent.map((row) => row.amount)).toEqual(["$50.00", "$4.50"])
  })

  test("passes through the pending cent amount", () => {
    const view = toVisaCardView(
      baseState({ balance: { availableCents: 450, pendingCents: 123 } }),
    )

    expect(view.pendingCents).toBe(123)
  })
})

describe("toVisaCardView terms", () => {
  test("keeps three documents in server order and the opaque version", () => {
    const version = "Opaque-Version_2024:06:01"
    const view = toVisaCardView(
      baseState({
        terms: {
          version,
          documents: [
            { kind: "USER_TERMS", url: "https://example.com/user-terms" },
            { kind: "E_SIGN", url: "https://example.com/e-sign" },
            { kind: "PRIVACY", url: "https://example.com/privacy" },
          ],
        },
      }),
    )

    expect(view.termsVersion).toBe(version)
    expect(view.termsLinks).toEqual([
      { kind: "USER_TERMS", url: "https://example.com/user-terms" },
      { kind: "E_SIGN", url: "https://example.com/e-sign" },
      { kind: "PRIVACY", url: "https://example.com/privacy" },
    ])
  })

  test("has no links and no version when terms is null", () => {
    const view = toVisaCardView(baseState({ terms: null }))

    expect(view.termsLinks).toEqual([])
    expect(view.termsVersion).toBeUndefined()
  })
})

describe("appendAmountKey", () => {
  test("appends digits", () => {
    expect(appendAmountKey("", Key[1])).toBe("1")
    expect(appendAmountKey("1", Key[2])).toBe("12")
  })

  test("accepts one decimal point and starts an empty amount at zero", () => {
    expect(appendAmountKey("12", Key.Decimal)).toBe("12.")
    expect(appendAmountKey("12.", Key.Decimal)).toBe("12.")
    expect(appendAmountKey("", Key.Decimal)).toBe("0.")
  })

  test("allows at most two decimals", () => {
    expect(appendAmountKey("1.2", Key[3])).toBe("1.23")
    expect(appendAmountKey("1.23", Key[4])).toBe("1.23")
  })

  test("allows at most four digits before the point", () => {
    expect(appendAmountKey("123", Key[4])).toBe("1234")
    expect(appendAmountKey("1234", Key[5])).toBe("1234")
    expect(appendAmountKey("1234.", Key[5])).toBe("1234.5")
  })

  test("never writes a leading zero except a lone zero before the point", () => {
    expect(appendAmountKey("", Key[0])).toBe("0")
    expect(appendAmountKey("0", Key[0])).toBe("0")
    expect(appendAmountKey("0", Key[5])).toBe("5")
    expect(appendAmountKey("0.", Key[5])).toBe("0.5")
  })

  test("backspace removes one character", () => {
    expect(appendAmountKey("12.3", Key.Backspace)).toBe("12.")
    expect(appendAmountKey("0.", Key.Backspace)).toBe("0")
    expect(appendAmountKey("", Key.Backspace)).toBe("")
  })
})

describe("centsOf", () => {
  test("reads whole cents from the typed amount", () => {
    expect(centsOf("4.50")).toBe(450)
    expect(centsOf("0.05")).toBe(5)
    expect(centsOf("12")).toBe(1200)
    expect(centsOf("0.")).toBe(0)
    expect(centsOf("")).toBe(0)
    expect(centsOf("not an amount")).toBe(0)
  })
})

describe("loadHint", () => {
  const limits: {
    minCents: number
    maxCents: number
    leftTodayCents: number
    cashCents?: number
  } = {
    minCents: 100,
    maxCents: 10_000,
    leftTodayCents: 5000,
    cashCents: 4000,
  }

  const hint = (
    cents: number,
    overrides: {
      limits?: typeof limits
      frozen?: boolean
      lastLoad?: { status: VirtualCardLoadStatus } | null
    } = {},
  ) => loadHint({ cents, limits, frozen: false, ...overrides })

  test("a pending load is busy before anything else", () => {
    expect(hint(500, { frozen: true, lastLoad: { status: "PENDING" } })).toEqual({
      hint: "busy",
      canConfirm: false,
    })
  })

  test("a checking load is checking before frozen and amounts", () => {
    expect(hint(0, { frozen: true, lastLoad: { status: "CHECKING" } })).toEqual({
      hint: "checking",
      canConfirm: false,
    })
  })

  test("a frozen card asks to unfreeze before an empty amount", () => {
    expect(hint(0, { frozen: true })).toEqual({
      hint: "unfreeze",
      canConfirm: false,
    })
  })

  test("an empty amount is up to the person, not confirmable", () => {
    expect(hint(0)).toEqual({ hint: "upTo", canConfirm: false })
  })

  test("an amount below the minimum is at least", () => {
    expect(hint(99)).toEqual({ hint: "atLeast", canConfirm: false })
  })

  test("an amount above the maximum is up to the maximum", () => {
    expect(hint(10_001)).toEqual({ hint: "upTo", canConfirm: false })
  })

  test("the maximum is checked before what is left today", () => {
    expect(
      hint(9000, {
        limits: { ...limits, maxCents: 6000, leftTodayCents: 3000 },
      }),
    ).toEqual({ hint: "upTo", canConfirm: false })
  })

  test("an amount above what is left today is leftToday", () => {
    expect(hint(5001)).toEqual({ hint: "leftToday", canConfirm: false })
  })

  test("an amount above the known cash is notEnough", () => {
    expect(hint(4001, { limits: { ...limits, cashCents: 4000 } })).toEqual({
      hint: "notEnough",
      canConfirm: false,
    })
  })

  test("an unknown cash does not block the amount", () => {
    expect(hint(4001, { limits: { ...limits, cashCents: undefined } })).toEqual({
      hint: "upTo",
      canConfirm: true,
    })
  })

  test("an amount within every limit confirms", () => {
    expect(hint(500)).toEqual({ hint: "upTo", canConfirm: true })
  })

  test("the bounds themselves confirm", () => {
    expect(hint(100, { limits: { ...limits, cashCents: undefined } })).toEqual({
      hint: "upTo",
      canConfirm: true,
    })
    expect(
      hint(10_000, {
        limits: { ...limits, leftTodayCents: 10_000, cashCents: 10_000 },
      }),
    ).toEqual({
      hint: "upTo",
      canConfirm: true,
    })
    expect(hint(5000, { limits: { ...limits, cashCents: 5000 } })).toEqual({
      hint: "upTo",
      canConfirm: true,
    })
  })

  test("a settled last load does not block the next amount", () => {
    expect(hint(500, { lastLoad: { status: "DONE" } })).toEqual({
      hint: "upTo",
      canConfirm: true,
    })
  })
})

describe("loadOutcomeHint", () => {
  const cases: Array<[VirtualCardLoadStatus, VisaCardLoadOutcomeHint]> = [
    ["DONE", "done"],
    ["RETURNED", "returned"],
    ["FAILED", "failed"],
    ["CHECKING", "checking"],
    ["PENDING", "busy"],
  ]

  cases.forEach(([status, expected]) => {
    test(`load status ${status} reads as ${expected}`, () => {
      expect(loadOutcomeHint(status)).toBe(expected)
    })
  })
})

describe("loadErrorHint", () => {
  const cases: Array<[string | null | undefined, VisaCardLoadErrorHint]> = [
    ["VIRTUAL_CARD_LOAD_OFF", "off"],
    ["VIRTUAL_CARD_LOAD_TOO_SMALL", "atLeast"],
    ["VIRTUAL_CARD_LOAD_OVER_LIMIT", "leftToday"],
    ["VIRTUAL_CARD_LOAD_NOT_ENOUGH_CASH", "notEnough"],
    ["VIRTUAL_CARD_FROZEN", "unfreeze"],
    ["VIRTUAL_CARD_LOAD_BUSY", "busy"],
    ["VIRTUAL_CARD_LOAD_NOT_ALLOWED", "notAllowed"],
    ["SOMETHING_ELSE", "generic"],
    [null, "generic"],
    [undefined, "generic"],
  ]

  cases.forEach(([code, expected]) => {
    test(`load error ${String(code)} reads as ${expected}`, () => {
      expect(loadErrorHint(code)).toBe(expected)
    })
  })
})

describe("toVisaCardView loads", () => {
  test("a pending load keeps the screen waiting", () => {
    const view = toVisaCardView(
      baseState({ step: "ACTIVE", lastLoad: load({ status: "PENDING" }) }),
    )

    expect(view.waiting).toBe(true)
  })

  test("a checking load does not add waiting on its own", () => {
    const view = toVisaCardView(
      baseState({ step: "ACTIVE", lastLoad: load({ status: "CHECKING" }) }),
    )

    expect(view.waiting).toBe(false)
  })

  test("carries the last load and the loads, defaulting to none", () => {
    const lastLoad = load({ id: "last", status: "DONE" })
    const loads = [load({ id: "l1", createdAt: 2 }), load({ id: "l2", createdAt: 1 })]

    expect(toVisaCardView(baseState({ lastLoad, loads })).loads).toEqual(loads)
    expect(toVisaCardView(baseState({ lastLoad })).lastLoad).toEqual(lastLoad)
    expect(toVisaCardView(baseState()).loads).toEqual([])
    expect(toVisaCardView(baseState()).lastLoad).toBeUndefined()
  })

  test("exposes limits only when the server enables loads", () => {
    const limits = {
      enabled: true,
      minCents: 100,
      maxCents: 10_000,
      leftTodayCents: 5000,
      cashCents: 4000,
    }

    expect(toVisaCardView(baseState({ loadLimits: limits })).load).toEqual({
      minCents: 100,
      maxCents: 10_000,
      leftTodayCents: 5000,
      cashCents: 4000,
    })
    expect(
      toVisaCardView(baseState({ loadLimits: { ...limits, enabled: false } })).load,
    ).toBeUndefined()
    expect(toVisaCardView(baseState({ loadLimits: null })).load).toBeUndefined()
  })
})

describe("mergeActivity", () => {
  test("places loads between purchases and leaves older loads for the end", () => {
    const purchases = [
      purchase({ id: "p2", createdAt: 200 }),
      purchase({ id: "p1", createdAt: 100 }),
    ]
    const loads = [
      load({ id: "l3", createdAt: 300 }),
      load({ id: "l1", createdAt: 150 }),
      load({ id: "l0", createdAt: 50 }),
    ]

    expect(mergeActivity({ purchases, loads, reachedEnd: false })).toEqual([
      { ...loads[0], kind: "load" },
      { ...purchases[0], kind: "purchase" },
      { ...loads[1], kind: "load" },
      { ...purchases[1], kind: "purchase" },
    ])
  })

  test("the end of history brings the older loads back", () => {
    const purchases = [purchase({ id: "p1", createdAt: 100 })]
    const loads = [load({ id: "l2", createdAt: 150 }), load({ id: "l1", createdAt: 50 })]

    expect(mergeActivity({ purchases, loads, reachedEnd: true })).toEqual([
      { ...loads[0], kind: "load" },
      { ...purchases[0], kind: "purchase" },
      { ...loads[1], kind: "load" },
    ])
  })

  test("a load at the oldest purchase's time waits unless history ended", () => {
    const purchases = [purchase({ id: "p1", createdAt: 100 })]
    const loads = [load({ id: "l1", createdAt: 100 })]

    expect(mergeActivity({ purchases, loads, reachedEnd: false })).toEqual([
      { ...purchases[0], kind: "purchase" },
    ])
    expect(mergeActivity({ purchases, loads, reachedEnd: true })).toEqual([
      { ...purchases[0], kind: "purchase" },
      { ...loads[0], kind: "load" },
    ])
  })

  test("at equal times a purchase comes first, then the rows sort by id", () => {
    const purchases = [
      purchase({ id: "p2", createdAt: 100 }),
      purchase({ id: "p1", createdAt: 100 }),
    ]
    const loads = [load({ id: "l1", createdAt: 100 })]

    expect(
      mergeActivity({ purchases, loads, reachedEnd: true }).map(
        (row) => `${row.kind}:${row.id}`,
      ),
    ).toEqual(["purchase:p1", "purchase:p2", "load:l1"])
  })

  test("never draws the same row twice", () => {
    const purchases = [
      purchase({ id: "p1", createdAt: 300 }),
      purchase({ id: "p1", createdAt: 300 }),
    ]
    const loads = [load({ id: "l1", createdAt: 200 }), load({ id: "l1", createdAt: 200 })]

    const rows = mergeActivity({ purchases, loads, reachedEnd: true })

    expect(rows).toHaveLength(2)
    expect(rows.map((row) => `${row.kind}:${row.id}`)).toEqual(["purchase:p1", "load:l1"])
  })

  test("with no purchases every load is new", () => {
    const loads = [load({ id: "l1", createdAt: 100 }), load({ id: "l2", createdAt: 200 })]

    expect(mergeActivity({ purchases: [], loads, reachedEnd: false })).toEqual([
      { ...loads[1], kind: "load" },
      { ...loads[0], kind: "load" },
    ])
  })
})

describe("recentActivity", () => {
  test("keeps the newest three of purchases and loads together", () => {
    const purchases = [
      purchase({ id: "p2", createdAt: 200 }),
      purchase({ id: "p1", createdAt: 100 }),
    ]
    const loads = [load({ id: "l2", createdAt: 250 }), load({ id: "l1", createdAt: 150 })]

    expect(
      recentActivity(purchases, loads).map((row) => `${row.kind}:${row.id}`),
    ).toEqual(["load:l2", "purchase:p2", "load:l1"])
  })
})
