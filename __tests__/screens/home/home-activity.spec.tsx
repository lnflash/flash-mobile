// The recent activity card: a name or what happened, the time, the signed
// amount, and a way to every payment.
import React from "react"
import moment from "moment"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import {
  activityTime,
  HomeActivity,
} from "../../../app/screens/home-screen/home-activity"

loadLocale("en")
const LL = i18nObject("en")

const mockNavigate = jest.fn()
let mockTransactions: unknown[] = []
let mockHidden = false

jest.mock("../../../app/screens/home-screen/use-recent-activity", () => ({
  useRecentActivity: () => ({ transactions: mockTransactions, loading: false }),
}))
jest.mock("@app/hooks", () => ({
  useDisplayCurrency: () => ({
    moneyAmountToDisplayCurrencyString: ({
      moneyAmount,
    }: {
      moneyAmount: { amount: number }
    }) => `$${(moneyAmount.amount / 100).toFixed(2)}`,
  }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: { isAdvanceMode: false } }),
}))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useHideBalanceQuery: () => ({ data: { hideBalance: mockHidden } }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}))

const ibex = (over: Record<string, unknown>) => ({
  source: "ibex",
  transaction: {
    id: "tx1",
    status: "SUCCESS",
    direction: "RECEIVE",
    memo: null,
    createdAt: moment().unix(),
    settlementAmount: 200000,
    settlementFee: 0,
    settlementCurrency: "USD",
    settlementVia: {
      __typename: "SettlementViaIntraLedger",
      counterPartyUsername: "tanya",
    },
    initiationVia: {
      __typename: "InitiationViaIntraLedger",
      counterPartyUsername: "tanya",
    },
    ...over,
  },
})

const show = () =>
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <HomeActivity
        loadingAuthed={false}
        transactionsEdges={[]}
        refreshTriggered={false}
      />
    </ThemeProvider>,
  )

beforeEach(() => {
  jest.clearAllMocks()
  mockHidden = false
  mockTransactions = [
    ibex({}),
    ibex({
      id: "tx2",
      direction: "SEND",
      settlementAmount: -65000,
      createdAt: moment("2026-11-26T10:00:00").unix(),
      settlementVia: { __typename: "SettlementViaLn", paymentSecret: null },
      initiationVia: { __typename: "InitiationViaLn", paymentHash: "h" },
    }),
  ]
})

describe("activityTime", () => {
  it("shows the clock time today and the day and month before", () => {
    const now = moment("2026-11-28T15:00:00")
    expect(activityTime(moment("2026-11-28T09:41:00").unix(), now)).toBe("9:41")
    expect(activityTime(moment("2026-11-26T09:41:00").unix(), now)).toBe("26/11")
  })
})

describe("HomeActivity", () => {
  it("names the counterparty, else says what happened, and signs the amounts", () => {
    show()
    expect(screen.getByText("tanya")).toBeTruthy()
    expect(screen.getByText("+$2000.00")).toBeTruthy()
    expect(screen.getByText(LL.HomeScreen.sent())).toBeTruthy()
    expect(screen.getByText("−$650.00")).toBeTruthy()
    expect(screen.getByText("26/11")).toBeTruthy()
  })

  it("says a payment on its way is pending", () => {
    mockTransactions = [ibex({ status: "PENDING" })]
    show()
    expect(screen.getByText(LL.HomeScreen.pending())).toBeTruthy()
  })

  it("opens a payment, and every payment from the chevron", () => {
    show()
    fireEvent.press(screen.getByTestId("home-activity-tx1"))
    expect(mockNavigate).toHaveBeenCalledWith("transactionDetail", {
      tx: expect.objectContaining({ id: "tx1" }),
    })
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.seeAllActivity() }))
    expect(mockNavigate).toHaveBeenCalledWith("USDTransactionHistory")
  })

  it("hides the amounts while balances are hidden", () => {
    mockHidden = true
    show()
    expect(screen.queryByText(/2000/)).toBeNull()
    expect(screen.getAllByText("••••")).toHaveLength(2)
  })
})

