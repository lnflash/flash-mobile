import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render } from "@testing-library/react-native"
import { PaymentStatus, PaymentType } from "@breeztech/breez-sdk-spark-react-native"

import { TxItem } from "@app/components/transaction-item"
import type { UnifiedTransaction } from "@app/types/transactions"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"

loadLocale("en")
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

let mockHidden = false
const mockNavigate = jest.fn()
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useHideBalanceQuery: () => ({ data: { hideBalance: mockHidden } }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}))
jest.mock("@app/hooks", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: () => "secondary fixture amount",
    moneyAmountToDisplayCurrencyString: () => "primary fixture amount",
  }),
  usePriceConversion: () => ({ convertMoneyAmount: undefined }),
}))

const ibex = {
  source: "ibex",
  transaction: {
    id: "local-ibex",
    direction: "RECEIVE",
    status: "SUCCESS",
    createdAt: 1,
    memo: "Local activity fixture",
    settlementAmount: 200,
    settlementCurrency: "USD",
    settlementFee: 0,
  },
} as UnifiedTransaction

const breez = {
  source: "breez",
  payment: {
    id: "local-breez",
    amount: BigInt(86),
    timestamp: BigInt(1),
    status: PaymentStatus.Pending,
    paymentType: PaymentType.Send,
  },
} as UnifiedTransaction

;(["light", "dark"] as const).forEach((mode) =>
  describe(`History in ${mode}`, () => {
    const show = (tx: UnifiedTransaction) =>
      render(
        <ThemeProvider theme={createTheme({ mode })}>
          <TxItem tx={tx} />
        </ThemeProvider>,
      )

    beforeEach(() => {
      mockHidden = false
      mockNavigate.mockClear()
    })
    ;[ibex, breez].forEach((tx) =>
      it(`opens the existing receipt for each transaction source (${tx.source})`, () => {
        const screen = show(tx)
        fireEvent.press(screen.getByText(/primary fixture amount/))
        if (tx.source === "ibex") {
          expect(mockNavigate).toHaveBeenCalledWith("transactionDetail", {
            tx: tx.transaction,
          })
        } else {
          expect(mockNavigate).toHaveBeenCalledWith("breezTransactionDetail", {
            payment: tx.payment,
          })
        }
      }),
    )
    it("keeps the outgoing fee private when balances are hidden", () => {
      const sent = {
        ...ibex,
        transaction: {
          ...(ibex as { transaction: object }).transaction,
          direction: "SEND",
          settlementFee: 1,
        },
      } as UnifiedTransaction
      mockHidden = true
      const view = show(sent)
      expect(view.queryByText(/^Fee /)).toBeNull()
      expect(view.queryByLabelText(/Fee /)).toBeNull()
      mockHidden = false
      expect(show(sent).getByText("Fee secondary fixture amount")).toBeTruthy()
    })
    ;[ibex, breez].forEach((tx) =>
      it(`hides both formatted amounts from the accessibility tree (${tx.source})`, () => {
        mockHidden = true
        const screen = show(tx)
        expect(screen.queryByText(/fixture amount/)).toBeNull()
        expect(screen.queryByLabelText(/fixture amount/)).toBeNull()
      }),
    )
  }),
)

describe("Flash-to-Flash titles in the activity list", () => {
  const flash = (direction: "SEND" | "RECEIVE", via: object, init: object = via) =>
    ({
      source: "ibex",
      transaction: {
        ...(ibex as { transaction: object }).transaction,
        direction,
        memo: null,
        settlementVia: via,
        initiationVia: init,
      },
    } as unknown as UnifiedTransaction)
  const render1 = (tx: UnifiedTransaction) =>
    render(
      <ThemeProvider theme={createTheme({ mode: "light" })}>
        <TxItem tx={tx} />
      </ThemeProvider>,
    )
  const intra = (counterPartyUsername?: string | null) => ({
    __typename: "SettlementViaIntraLedger",
    counterPartyUsername,
  })

  it("shows Sent to @username and Received from @username", () => {
    expect(render1(flash("SEND", intra("bola"))).getByText("sent to @bola")).toBeTruthy()
    expect(
      render1(
        flash("RECEIVE", intra(null), {
          __typename: "InitiationViaIntraLedger",
          counterPartyUsername: "ada",
        }),
      ).getByText("received from @ada"),
    ).toBeTruthy()
  })

  it("names the Flash user on real Lightning rows in both directions", () => {
    const ln = { __typename: "SettlementViaLn", paymentSecret: null }
    const sent = flash("SEND", ln) as unknown as { transaction: object }
    sent.transaction = { ...sent.transaction, flashCounterpartyUsername: "bola" }
    const got = flash("RECEIVE", ln) as unknown as { transaction: object }
    got.transaction = { ...got.transaction, flashCounterpartyUsername: "ada" }
    expect(
      render1(sent as unknown as UnifiedTransaction).getByText("sent to @bola"),
    ).toBeTruthy()
    expect(
      render1(got as unknown as UnifiedTransaction).getByText("received from @ada"),
    ).toBeTruthy()
  })

  it("keeps the rail title with no username, and for Lightning", () => {
    expect(render1(flash("SEND", intra(undefined))).getByText("Sent USD")).toBeTruthy()
    const ln = render1(
      flash("SEND", { __typename: "SettlementViaLn", counterPartyUsername: "x" }),
    )
    expect(ln.getByText("Sent USD")).toBeTruthy()
    expect(ln.queryByText(/@/)).toBeNull()
  })

  it("still hides amounts and keeps the username when balances are hidden", () => {
    mockHidden = true
    const screen = render1(flash("SEND", intra("bola")))
    expect(screen.getByText("sent to @bola")).toBeTruthy()
    expect(screen.queryByText(/fixture amount/)).toBeNull()
    mockHidden = false
  })
})
