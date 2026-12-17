/**
 * `appendAmountKey` with a limit on decimals (round three): the card top-up
 * types cents with it, as many as the display currency has; the Visa card
 * load passes no limits and keeps two.
 */
import { Key } from "../../app/components/amount-input-screen/number-pad-reducer"
import { appendAmountKey } from "../../app/utils/amount-keys"

const typeAll = (keys: Key[], limits?: Parameters<typeof appendAmountKey>[2]) =>
  keys.reduce((text, key) => appendAmountKey(text, key, limits), "")

describe("appendAmountKey decimals", () => {
  it("the default still takes two decimals, as the Visa card load does", () => {
    expect(typeAll([Key[1], Key.Decimal, Key[2], Key[3], Key[4]])).toBe("1.23")
    expect(appendAmountKey("", Key.Decimal)).toBe("0.")
    expect(appendAmountKey("1.2", Key.Decimal)).toBe("1.2")
    expect(typeAll([Key[1], Key[2], Key[3], Key[4], Key[5]])).toBe("1234")
  })

  it("maxFraction 0 ignores the decimal key", () => {
    expect(appendAmountKey("", Key.Decimal, { maxFraction: 0 })).toBe("")
    expect(appendAmountKey("12", Key.Decimal, { maxFraction: 0 })).toBe("12")
    expect(typeAll([Key[1], Key.Decimal, Key[5]], { maxFraction: 0 })).toBe("15")
  })

  it("maxFraction 1 takes one decimal", () => {
    expect(typeAll([Key[0], Key.Decimal, Key[5], Key[5]], { maxFraction: 1 })).toBe("0.5")
    expect(appendAmountKey("0.5", Key.Backspace, { maxFraction: 1 })).toBe("0.")
  })

  it("maxWhole and maxFraction together", () => {
    const limits = { maxWhole: 9, maxFraction: 2 }
    expect(typeAll("1234567890".split("") as Key[], limits)).toBe("123456789")
    expect(appendAmountKey("123456789", Key.Decimal, limits)).toBe("123456789.")
    expect(appendAmountKey("123456789.9", Key[9], limits)).toBe("123456789.99")
    expect(appendAmountKey("123456789.99", Key[9], limits)).toBe("123456789.99")
    // Two whole digits and no decimals: the point and a third digit are refused.
    expect(
      typeAll([Key[1], Key[2], Key.Decimal, Key[3]], { maxWhole: 2, maxFraction: 0 }),
    ).toBe("12")
  })
})
