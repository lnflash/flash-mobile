// Home's balances before and after they load (ENG-488): a balance that has
// not loaded is undefined, never "0"; a balance that loaded as zero is a
// formatted zero; the last good figure stays through a failed or missing load
// (ENG-512); a remembered figure shows until a real one arrives.
import { renderHook } from "@testing-library/react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { useHomeWallets } from "../../../app/screens/home-screen/use-home-wallets"

loadLocale("en")

type Wallet = { id: string; walletCurrency: string; balance: number }
type OverviewData = { me: { defaultAccount: { wallets: Wallet[] } } }

let mockData: OverviewData | undefined
let mockBtcBalance: number | undefined
let mockPersisted: Record<string, string> = {}

const isMissing = (amount: number): boolean => Number.isNaN(amount)

jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: ({ moneyAmount }: { moneyAmount: { amount: number } }) =>
      isMissing(moneyAmount.amount) ? "" : `${moneyAmount.amount} sats`,
    displayCurrency: "USD",
    moneyAmountToDisplayCurrencyString: ({
      moneyAmount,
    }: {
      moneyAmount: { amount: number; currency: string }
    }) =>
      isMissing(moneyAmount.amount)
        ? ""
        : `$${(Math.floor(moneyAmount.amount) / 100).toFixed(2)}`,
  }),
}))
jest.mock("@app/hooks", () => ({
  useBreez: () => ({
    btcWallet: mockBtcBalance === undefined ? undefined : { balance: mockBtcBalance },
  }),
  useFlashcard: () => ({}),
  useOpenFlashcard: () => jest.fn(),
  useTapFlashcard: () => jest.fn(),
  useAttachedCashuCard: () => undefined,
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: {},
    updateState: jest.fn(),
  }),
  useSavedBalances: () => mockPersisted,
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useWalletOverviewScreenQuery: () => ({ data: mockData }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: jest.fn() }),
}))

/** The overview query's data with one USD wallet holding the given cents. */
const withCash = (cents: number): OverviewData => ({
  me: {
    defaultAccount: {
      wallets: [{ id: "usd-wallet", walletCurrency: "USD", balance: cents }],
    },
  },
})

beforeEach(() => {
  mockData = undefined
  mockBtcBalance = undefined
  mockPersisted = {}
})

describe("useHomeWallets before and after a balance loads (ENG-488)", () => {
  it("leaves the balances undefined, not 0, when nothing has loaded or been remembered", () => {
    const { result } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBeUndefined()
    expect(result.current.bitcoinAmount).toBeUndefined()
  })

  it("shows a balance that loaded as zero as zero", () => {
    mockData = withCash(0)
    mockBtcBalance = 0
    const { result } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBe("$0.00")
    expect(result.current.bitcoinAmount).toBe("0 sats")
  })

  it("keeps the last good balance when the next load has no data (ENG-512)", () => {
    mockData = withCash(10_993)
    const { result, rerender } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBe("$109.93")

    mockData = undefined
    rerender({})
    expect(result.current.cashAmount).toBe("$109.93")
  })

  it("keeps the last good balance when the Cash wallet is missing from a load (ENG-512)", () => {
    mockData = withCash(10_993)
    const { result, rerender } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBe("$109.93")

    mockData = { me: { defaultAccount: { wallets: [] } } }
    rerender({})
    expect(result.current.cashAmount).toBe("$109.93")
  })

  it('ignores a bare "0" saved by earlier builds before any balance loaded', () => {
    mockPersisted = { cashDisplayBalance: "0", btcDisplayBalance: "0" }
    const { result } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBeUndefined()
  })

  it("keeps a remembered zero that carries its currency sign", () => {
    mockPersisted = { cashDisplayBalance: "$0.00" }
    const { result } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBe("$0.00")
  })

  it('replaces a saved bare "0" with the balance once it loads', () => {
    mockPersisted = { cashDisplayBalance: "0" }
    const { result, rerender } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBeUndefined()

    mockData = withCash(250)
    rerender({})
    expect(result.current.cashAmount).toBe("$2.50")
  })

  it("shows the remembered balance while nothing has loaded, then the loaded one", () => {
    mockPersisted = { cashDisplayBalance: "$5.00", btcBalance: "700 sats" }
    const { result, rerender } = renderHook(() => useHomeWallets())
    expect(result.current.cashAmount).toBe("$5.00")
    expect(result.current.bitcoinAmount).toBe("700 sats")

    mockData = withCash(250)
    rerender({})
    expect(result.current.cashAmount).toBe("$2.50")
  })
})
