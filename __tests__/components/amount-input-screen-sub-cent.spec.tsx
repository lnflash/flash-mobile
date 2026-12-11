import * as React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render } from "@testing-library/react-native"

import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { AmountInputScreen } from "../../app/components/amount-input-screen"
import { WalletCurrency } from "../../app/graphql/generated"
import { ConvertMoneyAmount } from "../../app/screens/send-bitcoin-screen/payment-details"
import { MoneyAmount, WalletOrDisplayCurrency } from "../../app/types/amounts"

// Test rate: 1 sat = 2 display minor units (cents).
const SAT_TO_CENTS = 2

const currencyInfo = {
  DisplayCurrency: {
    symbol: "$",
    minorUnitToMajorUnitOffset: 2,
    showFractionDigits: true,
    currencyCode: "USD",
  },
  BTC: {
    symbol: "",
    minorUnitToMajorUnitOffset: 0,
    showFractionDigits: false,
    currencyCode: "SAT",
  },
  USD: {
    symbol: "$",
    minorUnitToMajorUnitOffset: 2,
    showFractionDigits: true,
    currencyCode: "USD",
  },
}

const zeroDisplayAmount = {
  amount: 0,
  currency: "DisplayCurrency",
  currencyCode: "USD",
}

const mockUseDisplayCurrency = () => ({
  currencyInfo,
  zeroDisplayAmount,
  formatMoneyAmount: ({
    moneyAmount,
  }: {
    moneyAmount: MoneyAmount<WalletOrDisplayCurrency>
  }) => `${moneyAmount.amount} ${moneyAmount.currencyCode}`,
  getSecondaryAmountIfCurrencyIsDifferent: ({
    primaryAmount,
    walletAmount,
    displayAmount,
  }: {
    primaryAmount: MoneyAmount<WalletOrDisplayCurrency>
    walletAmount: MoneyAmount<WalletOrDisplayCurrency>
    displayAmount: MoneyAmount<WalletOrDisplayCurrency>
  }) => (primaryAmount.currency === walletAmount.currency ? displayAmount : walletAmount),
  moneyAmountToDisplayCurrencyString: () => "$100.00",
})

// AmountInputScreen imports from the concrete module…
jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => mockUseDisplayCurrency(),
}))
// …while AmountInputScreenUI imports from the hooks barrel.
jest.mock("@app/hooks", () => ({
  useBreez: () => ({ btcWallet: { balance: 5_000 } }),
  useDisplayCurrency: () => mockUseDisplayCurrency(),
}))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useWalletOverviewScreenQuery: () => ({ data: undefined }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
// A single stand-in key so tests can simulate the user editing the amount.
jest.mock("@app/components/currency-keyboard", () => {
  const mockReact = jest.requireActual<typeof React>("react")
  const { Pressable } = jest.requireActual("react-native")
  return {
    CurrencyKeyboard: ({ onPress }: { onPress: (key: string) => void }) =>
      mockReact.createElement(Pressable, {
        testID: "key-1",
        onPress: () => onPress("1"),
      }),
  }
})

const convertMoneyAmount = (<W extends WalletOrDisplayCurrency>(
  moneyAmount: MoneyAmount<WalletOrDisplayCurrency>,
  toCurrency: W,
): MoneyAmount<W> => {
  const inSats =
    moneyAmount.currency === "BTC"
      ? moneyAmount.amount
      : moneyAmount.amount / SAT_TO_CENTS
  const amount = toCurrency === "BTC" ? inSats : inSats * SAT_TO_CENTS
  return {
    amount,
    currency: toCurrency,
    currencyCode: toCurrency === "BTC" ? "SAT" : "USD",
  }
}) as ConvertMoneyAmount

beforeAll(() => {
  loadLocale("en")
})

// Reproduced on a Pixel (0.9.3 build 121): a Cash Account balance of 90.2651
// cents ($0.902651 at IBEX) reached the pad as the amount, and splitting the
// string "90.2651" showed "$90.26.51", 100 times the real amount.
describe("AmountInputScreen with a sub-cent amount", () => {
  const renderWith = (amount: number) =>
    render(
      <ThemeProvider theme={createTheme({})}>
        <AmountInputScreen
          goBack={jest.fn()}
          setAmount={jest.fn()}
          walletCurrency={WalletCurrency.Usd}
          convertMoneyAmount={convertMoneyAmount}
          initialAmount={{ amount, currency: WalletCurrency.Usd, currencyCode: "USD" }}
        />
      </ThemeProvider>,
    )

  it("shows whole cents, never the residue as more digits", () => {
    const { getByText, queryByText } = renderWith(90.2651)

    expect(getByText("$0.90")).toBeTruthy()
    expect(queryByText(/90\.26/)).toBeNull()
  })

  it("rounds to the nearest cent, as the amount field does", () => {
    const { getByText } = renderWith(90.9999)

    expect(getByText("$0.91")).toBeTruthy()
  })

  it("keeps the cent that float arithmetic shaves off", () => {
    const { getByText } = renderWith(0.57 * 100)

    expect(getByText("$0.57")).toBeTruthy()
  })

  it("leaves a whole-cent amount as it is", () => {
    const { getByText } = renderWith(1250)

    expect(getByText("$12.50")).toBeTruthy()
  })
})
