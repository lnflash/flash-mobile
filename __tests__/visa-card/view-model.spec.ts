import type {
  VirtualCardPurchaseStatus,
  VirtualCardStep,
} from "@app/graphql/generated"
import { toVisaCardView } from "@app/screens/visa-card-screen/view-model"
import type {
  VisaCardRecentPurchaseStatus,
  VisaCardScreen,
  VisaCardViewState,
} from "@app/screens/visa-card-screen/view-model"

const baseState = (
  overrides: Partial<VisaCardViewState> = {},
): VisaCardViewState => ({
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

const stepCases: Array<
  [VirtualCardStep, VisaCardScreen, boolean, boolean, boolean]
> = [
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
  const statusCases: Array<
    [VirtualCardPurchaseStatus, VisaCardRecentPurchaseStatus]
  > = [
    ["PENDING", "pending"],
    ["SETTLED", "done"],
    ["DECLINED", "declined"],
    ["VOIDED", "declined"],
    ["FAILED", "declined"],
  ]

  // Plain loop rather than test.each: the global `test` is typed without .each.
  statusCases.forEach(([status, expected]) => {
    test(`purchase ${status} maps to ${expected}`, () => {
      const view = toVisaCardView(
        baseState({ purchases: [purchase({ status })] }),
      )
      expect(view.recent[0].status).toBe(expected)
    })
  })

  test("carries the purchase id, merchant and credit flag", () => {
    const view = toVisaCardView(
      baseState({
        purchases: [
          purchase({ id: "p-42", merchant: "TAXI", isCredit: true }),
        ],
      }),
    )
    expect(view.recent[0]).toMatchObject({
      id: "p-42",
      merchant: "TAXI",
      credit: true,
    })
  })

  test("keeps only the three newest purchases out of five", () => {
    const purchases = [1, 2, 3, 4, 5].map((n) =>
      purchase({ id: `p${n}`, createdAt: n }),
    )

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
    const view = toVisaCardView(
      baseState({ card: { expMonth: 12, expYear: null } }),
    )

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
