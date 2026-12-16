import { Key } from "@app/components/amount-input-screen/number-pad-reducer"

/** How much the amount keys take; the defaults are the Visa card load's. */
export type AmountKeyLimits = { maxWhole?: number; maxFraction?: number }

/**
 * One key from the currency keyboard applied to the amount being typed: digits
 * only, one decimal point, at most `maxFraction` decimals (two unless given; at
 * 0 the decimal key leaves the text unchanged), at most `maxWhole` whole digits
 * (four unless given), and no leading zeros except a lone "0" before the point.
 * Backspace removes one character. An invalid key leaves the text unchanged.
 */
export const appendAmountKey = (
  text: string,
  key: Key,
  { maxWhole = 4, maxFraction = 2 }: AmountKeyLimits = {},
): string => {
  if (key === Key.Backspace) return text.slice(0, -1)
  if (key === Key.Decimal) {
    if (maxFraction <= 0 || text.includes(".")) return text
    return text === "" ? "0." : `${text}.`
  }
  const [whole = "", fraction] = text.split(".")
  if (fraction !== undefined) {
    if (fraction.length >= maxFraction) return text
    return `${whole}.${fraction}${key}`
  }
  if (whole.length >= maxWhole) return text
  if (whole === "0") return key === "0" ? text : key
  return `${whole}${key}`
}

/** The keypad key for a digit the PIN pad sends; undefined for anything else. */
export const digitKey = (digit: string): Key | undefined =>
  (Object.values(Key) as Key[]).find((key) => key === digit && key >= "0" && key <= "9")
