import {
  claimSent,
  feeRoseAfterChoice,
  FORGET_AFTER_MS,
  isDepositLink,
  MAX_ANNOUNCE_PER_PASS,
  parseDepositLink,
  planDeposits,
  recordChoice,
  RETRY_EVERY_MS,
  type DepositSeen,
} from "@app/live-status/deposit-alerts"

const deposit = (id: string, over: Partial<DepositSeen> = {}): DepositSeen => ({
  id,
  sats: 21_554,
  isMature: false,
  otherError: false,
  ...over,
})

describe("planDeposits", () => {
  it("announces a new deposit once", () => {
    const first = planDeposits([deposit("a:0")], [], 1_000)
    expect(first.steps).toEqual([{ kind: "announce", deposit: deposit("a:0") }])
    expect(first.memos).toEqual([{ id: "a:0", firstSeenAt: 1_000, lastSeenAt: 1_000 }])
    const second = planDeposits([deposit("a:0", { isMature: true })], first.memos, 2_000)
    expect(second.steps).toEqual([])
    expect(second.memos[0]).toMatchObject({ firstSeenAt: 1_000, lastSeenAt: 2_000 })
  })

  it("asks about a fee over the limit once, showing that fee", () => {
    const over = deposit("a:0", { isMature: true, feeSats: 3_120 })
    const first = planDeposits([over], [], 1_000)
    expect(first.steps).toEqual([
      { kind: "announce", deposit: over },
      { kind: "ask-fee", deposit: over, feeSats: 3_120 },
    ])
    expect(first.memos[0].askedFeeSats).toBe(3_120)
    // Unanswered: not asked again, even at a new fee.
    const again = planDeposits([{ ...over, feeSats: 4_000 }], first.memos, 2_000)
    expect(again.steps).toEqual([])
  })

  it("never announces or asks about a deposit stuck for another reason", () => {
    const stuck = deposit("a:0", { feeSats: 3_120, otherError: true })
    const plan = planDeposits([stuck], [], 1)
    expect(plan.steps).toEqual([])
    expect(plan.memos.map((m) => m.id)).toEqual(["a:0"])
  })

  it("on the very first pass, records what was waiting without announcing it", () => {
    const waiting = deposit("a:0")
    const over = deposit("b:0", { feeSats: 3_120 })
    const first = planDeposits([waiting, over], null, 1)
    // A fee over the limit is still put to the person.
    expect(first.steps).toEqual([{ kind: "ask-fee", deposit: over, feeSats: 3_120 }])
    expect(first.memos.map((m) => m.id)).toEqual(["a:0", "b:0"])
    const next = planDeposits([waiting, over, deposit("c:0")], first.memos, 2)
    expect(next.steps).toEqual([{ kind: "announce", deposit: deposit("c:0") }])
  })

  it("claims at the fee the person agreed to, not a newer one", () => {
    const asked = planDeposits([deposit("a:0", { feeSats: 3_120 })], [], 1).memos
    const memos = recordChoice(asked, "a:0", "claim", 2)
    const plan = planDeposits([deposit("a:0", { feeSats: 5_000 })], memos, 3)
    expect(plan.steps).toEqual([
      { kind: "claim", deposit: deposit("a:0", { feeSats: 5_000 }), feeSats: 3_120 },
    ])
  })

  it("will not agree to a fee nobody was shown", () => {
    const memos = recordChoice(
      [{ id: "a:0", firstSeenAt: 1, lastSeenAt: 1 }],
      "a:0",
      "claim",
      2,
    )
    expect(memos[0].choice).toBeUndefined()
  })

  it("while waiting, tries a claim within the usual limit every ten minutes", () => {
    const asked = planDeposits([deposit("a:0", { feeSats: 3_120 })], [], 0).memos
    const memos = recordChoice(asked, "a:0", "wait", 1_000)
    const over = [deposit("a:0", { feeSats: 3_120 })]
    expect(planDeposits(over, memos, 1_000 + RETRY_EVERY_MS - 1).steps).toEqual([])
    const due = planDeposits(over, memos, 1_000 + RETRY_EVERY_MS)
    expect(due.steps.map((s) => s.kind)).toEqual(["retry"])
    expect(due.memos[0].lastRetryAt).toBe(1_000 + RETRY_EVERY_MS)
  })

  it("asks again after the fee rose past the agreed one", () => {
    const asked = planDeposits([deposit("a:0", { feeSats: 3_120 })], [], 0).memos
    const rose = feeRoseAfterChoice(recordChoice(asked, "a:0", "claim", 1), "a:0")
    const plan = planDeposits([deposit("a:0", { feeSats: 5_000 })], rose, 2)
    expect(plan.steps).toEqual([
      { kind: "ask-fee", deposit: deposit("a:0", { feeSats: 5_000 }), feeSats: 5_000 },
    ])
  })

  it("does not claim twice once a claim was sent", () => {
    const asked = planDeposits([deposit("a:0", { feeSats: 3_120 })], [], 0).memos
    const sent = claimSent(recordChoice(asked, "a:0", "claim", 1), "a:0", 2)
    expect(sent[0]).toMatchObject({ choice: "wait", lastRetryAt: 2 })
    expect(planDeposits([deposit("a:0", { feeSats: 3_120 })], sent, 3).steps).toEqual([])
  })

  it("limits arrival notices per pass and catches up on the next", () => {
    const many = Array.from({ length: MAX_ANNOUNCE_PER_PASS + 2 }, (_, i) =>
      deposit(String(i) + ":0"),
    )
    const first = planDeposits(many, [], 1)
    expect(first.steps).toHaveLength(MAX_ANNOUNCE_PER_PASS)
    expect(planDeposits(many, first.memos, 2).steps).toHaveLength(2)
  })

  it("forgets a deposit a week after it left the list", () => {
    const { memos } = planDeposits([deposit("a:0")], [], 0)
    expect(planDeposits([], memos, FORGET_AFTER_MS - 1).memos).toHaveLength(1)
    expect(planDeposits([], memos, FORGET_AFTER_MS).memos).toHaveLength(0)
  })
})

describe("deposit links", () => {
  const key = "a".repeat(64)
  it("reads the lock screen's two links", () => {
    expect(parseDepositLink("flash://deposit/claim?f=" + key)).toEqual({
      choice: "claim",
      flightKey: key,
    })
    expect(parseDepositLink("flash://deposit/wait?f=" + key)?.choice).toBe("wait")
  })

  it("refuses anything else", () => {
    expect(parseDepositLink("flash://deposit/refund?f=" + key)).toBeUndefined()
    expect(parseDepositLink("flash://deposit/claim?f=xyz")).toBeUndefined()
    expect(parseDepositLink("flash://alice")).toBeUndefined()
    expect(parseDepositLink(null)).toBeUndefined()
    expect(isDepositLink("flash://deposit/claim?f=" + key)).toBe(true)
    expect(isDepositLink("flash://alice")).toBe(false)
  })
})
