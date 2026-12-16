/**
 * How typed text becomes the amount the card top-up quotes (round three):
 * `displayAmountOf(Number(typed))` in the display currency's minor units, with
 * as many decimals as that currency has (at most two), and no decimal key for
 * a currency with none.
 */
import { act, renderHook } from "@testing-library/react-native"

import { useEntryAmount } from "../../app/screens/card-screen/use-top-up-entry"

let mockFractionDigits = 2
let mockDisplayCode = "USD"

jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: ({ moneyAmount }: { moneyAmount: { amount: number } }) =>
      String(moneyAmount.amount),
    fractionDigits: mockFractionDigits,
    displayCurrency: mockDisplayCode,
  }),
}))
jest.mock("@app/hooks/use-price-conversion", () => ({
  usePriceConversion: () => ({ convertMoneyAmount: undefined }),
}))

const noPin = jest.fn()

/** The hook, with Custom pressed: the keys type the amount. */
const typing = () => {
  const hook = renderHook(() => useEntryAmount())
  act(() => hook.result.current.custom(() => undefined).onPress())
  const type = (text: string) => {
    for (const c of text) {
      const keys = hook.result.current.keysFor("amount", noPin)
      act(() => (c === "." ? keys.onDecimal?.() : keys.onDigit(c)))
    }
  }
  return { hook, type, minor: () => hook.result.current.amount?.amount }
}

beforeEach(() => {
  mockFractionDigits = 2
  mockDisplayCode = "USD"
  noPin.mockReset()
})

describe("useEntryAmount, round three", () => {
  it("0.50 and 12.34 in US dollars are 50 and 1234 cents", () => {
    const a = typing()
    a.type("0.50")
    expect(a.minor()).toBe(50)
    const b = typing()
    b.type("12.34")
    expect(b.minor()).toBe(1234)
    // Cents that floating point would round the wrong way still land exactly.
    const c = typing()
    c.type("0.29")
    expect(c.minor()).toBe(29)
  })

  it("'0.', and nothing at all, are no amount over zero", () => {
    const a = typing()
    expect(a.minor()).toBeUndefined()
    a.type("0.")
    expect(a.minor()).toBe(0)
    a.type("5")
    expect(a.minor()).toBe(50)
  })

  it("a currency with no minor unit has no decimal key, and its digits are whole units", () => {
    mockFractionDigits = 0
    mockDisplayCode = "JPY"
    const a = typing()
    expect(a.hook.result.current.keysFor("amount", noPin).onDecimal).toBeUndefined()
    a.type("1234")
    expect(a.minor()).toBe(1234)
  })

  it("the keys type nothing while the focus is nowhere, and the PIN while it is on the PIN", () => {
    const a = typing()
    act(() => a.hook.result.current.keysFor("none", noPin).onDigit("7"))
    act(() => a.hook.result.current.keysFor("none", noPin).onDecimal?.())
    expect(a.minor()).toBeUndefined()
    expect(noPin).not.toHaveBeenCalled()
    act(() => a.hook.result.current.keysFor("pin", noPin).onDigit("7"))
    expect(a.minor()).toBeUndefined()
    expect(noPin).toHaveBeenCalledTimes(1)
  })
})
