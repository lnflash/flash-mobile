import { Key } from "@app/components/amount-input-screen/number-pad-reducer"

/**
 * One key from the currency keyboard applied to the amount being typed: digits
 * only, one decimal point, at most two decimals, at most `maxWhole` whole
 * digits (four unless given), and no leading zeros except a lone "0" before the
 * point. Backspace removes one character. An invalid key leaves the text unchanged.
 */
export const appendAmountKey = (text: string, key: Key, maxWhole = 4): string => {
  if (key === Key.Backspace) return text.slice(0, -1)
  if (key === Key.Decimal) {
    if (text.includes(".")) return text
    return text === "" ? "0." : `${text}.`
  }
  const [whole = "", fraction] = text.split(".")
  if (fraction !== undefined) {
    if (fraction.length >= 2) return text
    return `${whole}.${fraction}${key}`
  }
  if (whole.length >= maxWhole) return text
  if (whole === "0") return key === "0" ? text : key
  return `${whole}${key}`
}

/** The keypad key for a digit the PIN pad sends; undefined for anything else. */
export const digitKey = (digit: string): Key | undefined =>
  (Object.values(Key) as Key[]).find((key) => key === digit && key >= "0" && key <= "9")
