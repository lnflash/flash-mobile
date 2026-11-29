import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render } from "@testing-library/react-native"
import { PaymentStatus, PaymentType } from "@breeztech/breez-sdk-spark-react-native"

import { TxItem } from "@app/components/transaction-item"
import type { UnifiedTransaction } from "@app/types/transactions"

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
