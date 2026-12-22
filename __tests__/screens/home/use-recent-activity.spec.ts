// Saved payments show at once; nothing waits for the refresh behind them.
import { renderHook } from "@testing-library/react-hooks"

import { useRecentActivity } from "@app/screens/home-screen/use-recent-activity"

jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: { isAdvanceMode: false } }),
}))
jest.mock("@app/hooks", () => ({
  usePriceConversion: () => ({ convertMoneyAmount: jest.fn() }),
  useBreez: () => ({ refreshBreez: jest.fn() }),
}))
const mockNameCounterparties = jest.fn()
jest.mock("@app/screens/transaction-history/use-counterparty-names", () => ({
  useCounterpartyNames: () => mockNameCounterparties,
}))

const edge = (id: string, createdAt: number) =>
  ({ cursor: id, node: { id, createdAt } } as never)

const show = (loadingAuthed: boolean, transactionsEdges: never[]) =>
  renderHook((props) => useRecentActivity(props), {
    initialProps: { loadingAuthed, transactionsEdges, refreshTriggered: false },
  })
const ids = (transactions: { transaction?: { id: string } }[]) =>
  transactions.map((tx) => tx.transaction?.id)

describe("useRecentActivity", () => {
  it("shows saved payments while fresh ones load, then the fresh ones", () => {
    const { result, rerender } = show(true, [edge("old", 1)])
    expect(ids(result.current.transactions as never)).toEqual(["old"])
    rerender({
      loadingAuthed: false,
      transactionsEdges: [edge("old", 1), edge("new", 2)],
      refreshTriggered: false,
    })
    expect(ids(result.current.transactions as never)).toEqual(["new", "old"])
  })

  it("keeps loading when nothing is saved", () => {
    const { result } = show(true, [])
    expect(result.current.transactions).toEqual([])
    expect(result.current.loading).toBe(true)
  })

  it("asks for missing names once the server has answered", () => {
    mockNameCounterparties.mockClear()
    const { rerender } = show(true, [edge("old", 1)])
    expect(mockNameCounterparties).not.toHaveBeenCalled()
    const edges = [edge("new", 2)]
    rerender({ loadingAuthed: false, transactionsEdges: edges, refreshTriggered: false })
    expect(mockNameCounterparties).toHaveBeenCalledTimes(1)
    expect(mockNameCounterparties).toHaveBeenCalledWith([{ id: "new", createdAt: 2 }], {
      first: 3,
    })
  })
})
