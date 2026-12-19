import { planSwapParts } from "../swap-split"

const on = { enabled: true, partCents: 10_000, maxParts: 10 }

describe("planSwapParts", () => {
  it("sends one payment when splitting is off, whatever the amount", () => {
    expect(planSwapParts(47_500, { ...on, enabled: false })).toEqual([47_500])
  })

  it("sends one payment when the amount fits in a part", () => {
    expect(planSwapParts(10_000, on)).toEqual([10_000])
    expect(planSwapParts(2_800, on)).toEqual([2_800])
  })

  it("splits the 19 December swap, US$475, into five parts of US$95", () => {
    expect(planSwapParts(47_500, on)).toEqual([9_500, 9_500, 9_500, 9_500, 9_500])
  })

  it("uses the fewest parts and never a part over the part size", () => {
    const parts = planSwapParts(10_001, on)
    expect(parts).toEqual([5_001, 5_000])
    expect(Math.max(...parts)).toBeLessThanOrEqual(on.partCents)
  })

  it("always adds up to the amount, to the cent", () => {
    for (const amount of [10_001, 33_333, 47_501, 99_999, 100_000, 123_457]) {
      const parts = planSwapParts(amount, on)
      expect(parts.reduce((sum, cents) => sum + cents, 0)).toBe(amount)
      expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
    }
  })

  it("stops at the maximum number of parts and lets them grow instead", () => {
    const parts = planSwapParts(500_000, on)
    expect(parts).toHaveLength(10)
    expect(parts.every((cents) => cents === 50_000)).toBe(true)
  })

  it("drops a fraction of a cent rather than plan an amount the wallet lacks", () => {
    expect(planSwapParts(20_000.9, on)).toEqual([10_000, 10_000])
  })

  it("plans nothing for an amount that is not a positive number", () => {
    expect(planSwapParts(0, on)).toEqual([])
    expect(planSwapParts(-5, on)).toEqual([])
    expect(planSwapParts(NaN, on)).toEqual([])
  })

  it("falls back to one payment on settings that cannot split anything", () => {
    expect(planSwapParts(47_500, { ...on, partCents: 0 })).toEqual([47_500])
    expect(planSwapParts(47_500, { ...on, maxParts: 1 })).toEqual([47_500])
    expect(planSwapParts(47_500, { ...on, partCents: NaN })).toEqual([47_500])
  })
})
