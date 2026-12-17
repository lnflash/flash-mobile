import { useState } from "react"

import { Key } from "@app/components/amount-input-screen/number-pad-reducer"
import { WalletCurrency } from "@app/graphql/generated"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { usePriceConversion } from "@app/hooks/use-price-conversion"
import {
  DisplayCurrency,
  MoneyAmount,
  WalletOrDisplayCurrency,
  toWalletAmount,
} from "@app/types/amounts"
import { appendAmountKey, digitKey } from "@app/utils/amount-keys"
import { PIN_MAX_LENGTH } from "@app/utils/cashu-card"

import type { EntryFocus } from "./flashcard-v2-topup-panels"

/** The amount chips, in US dollars: each shows about as much in the display currency. */
export const AMOUNT_CHIPS_USD = [5, 10, 20] as const
/**
 * Whole digits the amount keys take: room for any amount in any display
 * currency, so the top-up's own limits are what refuse a large one.
 */
export const TYPED_WHOLE_DIGITS = 9

/** A chip's amount made round: to half its leading power of ten, in whole units. */
export const roundChip = (value: number): number => {
  const step = Math.max(1, 10 ** Math.floor(Math.log10(value)) / 2)
  return Math.round(value / step) * step
}

/** Where the amount came from: a chip, or the keys after Custom. */
export type AmountSource = { kind: "chip"; usd: number } | { kind: "custom" } | undefined

/**
 * The amount in the display currency: typed on the keys after Custom
 * (`appendAmountKey`, the Visa card's rule, with as many decimals as the
 * currency has, at most two), or a chip; and the keys, which type the amount
 * only while the focus is on it, the PIN while it is on the PIN, and nothing
 * otherwise. `displayAmountOf(Number(typed))` is the one way typed text becomes
 * the amount, so the amount shown is the amount quoted.
 */
export const useEntryAmount = (initial?: MoneyAmount<WalletOrDisplayCurrency>) => {
  const { formatMoneyAmount, fractionDigits, displayCurrency } = useDisplayCurrency()
  const { convertMoneyAmount } = usePriceConversion()
  const [amount, setAmount] = useState(initial)
  // The keys typed, in the display currency's major units ("12.34").
  const [typed, setTyped] = useState("")
  const [source, setSource] = useState<AmountSource>()
  // Decimals the keys take: the currency's own, at most two; none, no point.
  const maxFraction = Math.min(2, fractionDigits)
  const displayAmountOf = (major: number): MoneyAmount<WalletOrDisplayCurrency> => ({
    amount: Math.round(major * 10 ** fractionDigits),
    currency: DisplayCurrency,
    currencyCode: displayCurrency,
  })
  const typeAmount = (next: string) => {
    setTyped(next)
    setAmount(next === "" ? undefined : displayAmountOf(Number(next)))
  }
  /** No amount and no source: a unit change starts again. */
  const clearAmount = () => {
    typeAmount("")
    setSource(undefined)
  }
  const money = (moneyAmount: MoneyAmount<WalletOrDisplayCurrency>) =>
    formatMoneyAmount({ moneyAmount })
  const typeKey = (key: Key) =>
    typeAmount(appendAmountKey(typed, key, { maxWhole: TYPED_WHOLE_DIGITS, maxFraction }))
  const keysFor = (
    focus: EntryFocus,
    editPin: (next: (entry: string) => string) => void,
  ) => ({
    onDigit: (digit: string) => {
      if (focus === "pin") {
        editPin((e) => (e.length < PIN_MAX_LENGTH ? e + digit : e))
        return
      }
      const key = digitKey(digit)
      if (focus === "amount" && key) typeKey(key)
    },
    onBackspace: () => {
      if (focus === "pin") editPin((e) => e.slice(0, -1))
      else if (focus === "amount") typeKey(Key.Backspace)
    },
    onClear: () => {
      if (focus === "pin") editPin(() => "")
      else if (focus === "amount") typeAmount("")
    },
    onDecimal:
      maxFraction > 0
        ? () => {
            if (focus === "amount") typeKey(Key.Decimal)
          }
        : undefined,
  })
  // A chip's amount in the display currency: none without a price for it.
  const chipAmount = (usd: number): number | undefined => {
    if (displayCurrency === WalletCurrency.Usd) return usd
    if (!convertMoneyAmount) return undefined
    const display = convertMoneyAmount(
      toWalletAmount({ amount: usd * 100, currency: WalletCurrency.Usd }),
      DisplayCurrency,
    )
    const major = roundChip(display.amount / 10 ** fractionDigits)
    return Number.isFinite(major) && major > 0 ? major : undefined
  }
  // A chip sets the amount and marks itself; `then` moves the keys on.
  const chips = (then: () => void) =>
    AMOUNT_CHIPS_USD.flatMap((usd) => {
      const major = chipAmount(usd)
      if (major === undefined) return []
      return [
        {
          label: money(displayAmountOf(major)),
          testID: `topup-chip-${usd}`,
          selected: source?.kind === "chip" && source.usd === usd,
          onPress: () => {
            typeAmount(String(major))
            setSource({ kind: "chip", usd })
            then()
          },
        },
      ]
    })
  // Custom always starts from nothing; `then` gives the keys to the amount.
  const custom = (then: () => void) => ({
    selected: source?.kind === "custom",
    onPress: () => {
      typeAmount("")
      setSource({ kind: "custom" })
      then()
    },
  })
  return {
    amount,
    typeAmount,
    clearAmount,
    keysFor,
    chips,
    custom,
    displayAmountOf,
    money,
  }
}
