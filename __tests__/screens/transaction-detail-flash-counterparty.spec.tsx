// The receipt names the other Flash user for both sides of an intra-ledger
// transfer, and keeps the old row when no username was typed.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { TransactionDetailScreen } from "@app/screens/transaction-detail-screen"

loadLocale("en")
const LL = i18nObject("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ goBack: jest.fn() }),
}))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useTransactionDetailsQuery: () => ({ data: undefined }),
}))
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { name: "Flash" } } }),
}))
jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: () => "$1.00",
    formatCurrency: () => "$1.00",
  }),
}))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock("@app/components/wallet-summary", () => ({ WalletSummary: () => null }))
jest.mock("@app/components/transaction-date", () => ({ TransactionDate: () => null }))
jest.mock("@app/components/icon-transactions", () => ({ IconTransaction: () => null }))

const tx = (direction: string, settlementVia: object, initiationVia: object) => ({
  id: "t1",
  direction,
  status: "SUCCESS",
  memo: null,
  createdAt: 1,
  settlementAmount: direction === "SEND" ? -100 : 100,
  settlementCurrency: "USD",
  settlementFee: 0,
  settlementDisplayAmount: "1.00",
  settlementDisplayFee: "0",
  settlementDisplayCurrency: "USD",
  settlementVia,
  initiationVia,
})
const settle = (counterPartyUsername?: string | null) => ({
  __typename: "SettlementViaIntraLedger",
  counterPartyUsername,
})
const initiate = (counterPartyUsername?: string | null) => ({
  __typename: "InitiationViaIntraLedger",
  counterPartyUsername,
})

const show = (t: object) => {
  const props = {
    route: { params: { tx: t } },
    navigation: {},
  } as unknown as React.ComponentProps<typeof TransactionDetailScreen>
  return render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <TransactionDetailScreen {...props} />
    </ThemeProvider>,
  )
}

describe("receipt counterparty", () => {
  it("shows Sent to @username for the sending side", () => {
    const s = show(tx("SEND", settle("bola"), initiate("bola")))
    expect(s.getByText("sent to @bola")).toBeTruthy()
  })

  it("shows Received from @username for the receiving side", () => {
    const s = show(tx("RECEIVE", settle(null), initiate("ada")))
    expect(s.getByText("received from @ada")).toBeTruthy()
  })

  it("keeps the generic row when no username is typed", () => {
    const s = show(tx("SEND", settle(undefined), initiate("")))
    expect(s.getByText(LL.TransactionDetailScreen.paid())).toBeTruthy()
    expect(s.getByText("Flash")).toBeTruthy()
    expect(s.queryByText(/@/)).toBeNull()
  })

  it("adds no counterparty row on Lightning", () => {
    const s = show(
      tx(
        "SEND",
        { __typename: "SettlementViaLn", paymentSecret: null },
        {
          __typename: "InitiationViaLn",
          paymentHash: "h",
        },
      ),
    )
    expect(s.queryByText(/sent to/)).toBeNull()
    expect(s.queryByText(LL.TransactionDetailScreen.paid())).toBeNull()
  })
})

describe("receipt counterparty from the server field (IBEX Lightning rows)", () => {
  const ln = (direction: string, flashCounterpartyUsername?: unknown, memo = "rent") => ({
    ...tx(
      direction,
      { __typename: "SettlementViaLn", paymentSecret: null },
      { __typename: "InitiationViaLn", paymentHash: "h" },
    ),
    memo,
    flashCounterpartyUsername,
  })

  it("names the receiver on a sent Lightning row and keeps the memo", () => {
    const s = show(ln("SEND", "bola"))
    expect(s.getByText("sent to @bola")).toBeTruthy()
    expect(s.getByText("rent")).toBeTruthy()
  })

  it("names the sender on a received Lightning row", () => {
    expect(show(ln("RECEIVE", "ada")).getByText("received from @ada")).toBeTruthy()
  })

  it("prefers the server field over a stale intra-ledger name", () => {
    const row = {
      ...tx("SEND", settle("old"), initiate("old")),
      flashCounterpartyUsername: "new",
    }
    const s = show(row)
    expect(s.getByText("sent to @new")).toBeTruthy()
    expect(s.queryByText(/@old/)).toBeNull()
  })

  for (const value of [null, undefined, "", "  ", "two words", "a@b.com", 42]) {
    it(`adds nothing for a missing or unsafe value ${JSON.stringify(value)}`, () => {
      const s = show(ln("SEND", value, "lunch with bola"))
      expect(s.queryByText(/sent to/)).toBeNull()
    })
  }
})
