// The home screen's balance card: the old WalletOverview's behaviour on the
// new card. Cash always, Bitcoin in advanced mode only; balances floored to
// what can be spent (#690); a cached card balance kept until the price is in
// (ENG-512); the attached card's picture and amount (Done means 4); hidden
// balances; and every card tap routed by the shared rule (ENG-616).
import * as React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen } from "@testing-library/react-native"
import type { ReactTestInstance } from "react-test-renderer"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { HomeBalance } from "../../../app/screens/home-screen/home-balance"
import type { TapFlashcardOptions } from "../../../app/hooks/use-tap-flashcard"
import type { KnownCard } from "../../../app/store/redux/slices/flashcardV2Slice"

loadLocale("en")
const LL = i18nObject("en")

const card = (over: Partial<KnownCard> = {}): KnownCard => ({
  pubkey: "02" + "51".repeat(32),
  version: "2.0",
  pinState: "unset",
  owned: true,
  needsUpdate: false,
  limits: { day: 0, allowance: 0 },
  lastBalance: 1289,
  lastSeenAt: 1_000,
  unit: "sat",
  ...over,
})

let mockAttachedCard: KnownCard | undefined
let mockFedimint: { version: string } | undefined
let mockSessionCard: { pubkey: string; design?: string | null } | undefined
let mockLnurl: string | undefined
let mockBalanceInSats: number | undefined
let mockAdvanced = false
let mockHidden = false
let mockUsdBalance = 109.9346
let mockWalletsLoaded = true
let mockPersisted: Record<string, string> = {}
const mockTap = jest.fn((_options?: TapFlashcardOptions) => undefined)
const mockOpen = jest.fn()
const mockNavigate = jest.fn()
const mockMoneyToDisplay = jest.fn()

jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: ({ moneyAmount }: { moneyAmount: { amount: number } }) =>
      `${moneyAmount.amount} sats`,
    displayCurrency: "USD",
    moneyAmountToDisplayCurrencyString: mockMoneyToDisplay,
  }),
}))
jest.mock("@app/hooks", () => ({
  useBreez: () => ({ btcWallet: { balance: 2_100 } }),
  useFlashcard: () => ({
    lnurl: mockLnurl,
    balanceInSats: mockBalanceInSats,
    cashuCard: mockSessionCard,
    fedimintCard: mockFedimint,
  }),
  useOpenFlashcard: () => mockOpen,
  useTapFlashcard: (options?: TapFlashcardOptions) => () => mockTap(options),
  useAttachedCashuCard: () => mockAttachedCard,
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { isAdvanceMode: mockAdvanced },
    updateState: jest.fn(),
  }),
  useSavedBalances: () => mockPersisted,
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useWalletOverviewScreenQuery: () => ({
    data: mockWalletsLoaded
      ? {
          me: {
            defaultAccount: {
              wallets: [
                { id: "usd-wallet", walletCurrency: "USD", balance: mockUsdBalance },
              ],
            },
          },
        }
      : undefined,
  }),
  useHideBalanceQuery: () => ({ data: { hideBalance: mockHidden } }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}))

/** All the text inside a node, nested text included. */
const textOf = (node: ReactTestInstance): string =>
  node.children
    .map((child) => (typeof child === "string" ? child : textOf(child)))
    .join("")

const renderBalance = async (mode: "light" | "dark" = "light") => {
  render(
    <ThemeProvider theme={createTheme({ mode })}>
      <HomeBalance />
    </ThemeProvider>,
  )
  await act(async () => {})
}

/**
 * Dollars for a USD amount in cents, "$1.08" for the card's 1289 sats, "$1.76"
 * for the Bitcoin wallet's 2,100 sats, "$0.00" else.
 */
const dollars = ({
  moneyAmount,
}: {
  moneyAmount: { amount: number; currency: string }
}) =>
  moneyAmount.currency === "USD"
    ? `$${(Math.floor(moneyAmount.amount) / 100).toFixed(2)}`
    : moneyAmount.amount === 1289
    ? "$1.08"
    : moneyAmount.amount === 2100
    ? "$1.76"
    : "$0.00"

beforeEach(() => {
  jest.clearAllMocks()
  mockAttachedCard = undefined
  mockFedimint = undefined
  mockSessionCard = undefined
  mockLnurl = undefined
  mockBalanceInSats = undefined
  mockAdvanced = false
  mockHidden = false
  mockUsdBalance = 109.9346
  mockWalletsLoaded = true
  mockPersisted = {}
  mockMoneyToDisplay.mockImplementation(dollars)
})

describe("the balance card", () => {
  it("shows the Cash balance floored to what can be spent, never rounded up (#690)", async () => {
    await renderBalance()
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("$1.09")
    expect(screen.queryByText(/\$1\.10/)).toBeNull()
  })

  it("shows sub-cent residue as $0.00, not $0.01 (#690)", async () => {
    mockUsdBalance = 0.9346
    await renderBalance()
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("$0.00")
  })

  it("shows the Cash balance and no switch outside advanced mode, and both coins in advanced mode", async () => {
    await renderBalance()
    expect(screen.queryByTestId("two-way-switch")).toBeNull()
    expect(screen.queryAllByRole("tab")).toHaveLength(0)
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("$1.09")
    screen.unmount()

    mockAdvanced = true
    await renderBalance("dark")
    expect(screen.getByRole("tab", { name: LL.HomeScreen.cash() })).toBeTruthy()
    const bitcoin = screen.getByRole("tab", { name: LL.HomeScreen.bitcoin() })
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("$1.09")

    fireEvent.press(bitcoin)
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("2100 sats")

    fireEvent.press(screen.getByRole("tab", { name: LL.HomeScreen.cash() }))
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("$1.09")
  })

  it("opens the chosen wallet's history from the balance", async () => {
    await renderBalance()
    fireEvent.press(screen.getByTestId("home-balance-amount"))
    expect(mockNavigate).toHaveBeenCalledWith("USDTransactionHistory")
    screen.unmount()

    mockAdvanced = true
    await renderBalance()
    fireEvent.press(screen.getByRole("tab", { name: LL.HomeScreen.bitcoin() }))
    fireEvent.press(screen.getByTestId("home-balance-amount"))
    expect(mockNavigate).toHaveBeenLastCalledWith("TransactionHistoryTabs", {
      initialRouteName: "BTCTransactionHistory",
    })
  })

  it("hides the balance and the card's amount while balances are hidden", async () => {
    mockHidden = true
    mockAttachedCard = card()
    await renderBalance()
    expect(screen.queryByText(/\$1\.09/)).toBeNull()
    expect(screen.queryByText(/\$1\.08/)).toBeNull()
    expect(screen.getAllByText("••••")).toHaveLength(2)
  })
})

describe("a balance that has not loaded (ENG-488)", () => {
  it("shows a blank amount of full height, with no 0, NaN or undefined", async () => {
    mockWalletsLoaded = false
    await renderBalance()
    const amount = screen.getByTestId("home-balance-amount")
    expect(textOf(amount)).toBe("\u00A0")
    expect(textOf(amount)).not.toMatch(/0|NaN|undefined|\$/)
    expect(amount.props.accessibilityLabel).toBe(LL.HomeScreen.cash())
  })

  it("shows a loaded zero balance as zero", async () => {
    mockUsdBalance = 0
    await renderBalance()
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("$0.00")
  })

  it("shows the remembered balance while the wallets have not loaded", async () => {
    mockWalletsLoaded = false
    mockPersisted = { cashDisplayBalance: "$5.00" }
    await renderBalance()
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("$5.00")
  })
})

describe("the Bitcoin balance in the display currency", () => {
  const chooseBitcoin = async () => {
    mockAdvanced = true
    await renderBalance()
    fireEvent.press(screen.getByRole("tab", { name: LL.HomeScreen.bitcoin() }))
  }

  it("shows the sats balance converted to the display currency under it", async () => {
    await chooseBitcoin()
    expect(textOf(screen.getByTestId("home-balance-amount"))).toContain("2100 sats")
    expect(textOf(screen.getByTestId("home-balance-converted"))).toBe("$1.76")
    expect(mockMoneyToDisplay).toHaveBeenCalledWith({
      moneyAmount: expect.objectContaining({ amount: 2100, currency: "BTC" }),
    })
    expect(
      screen.getByLabelText(`${LL.HomeScreen.bitcoin()}, 2100 sats, $1.76`),
    ).toBeTruthy()
  })

  it("shows no converted figure on Cash", async () => {
    mockAdvanced = true
    await renderBalance()
    expect(textOf(screen.getByTestId("home-balance-converted"))).toBe("\u00A0")
  })

  it("adds no line outside advanced mode", async () => {
    await renderBalance()
    expect(screen.queryByTestId("home-balance-converted")).toBeNull()
  })

  it("shows nothing, not $0, when there is no price", async () => {
    mockMoneyToDisplay.mockReturnValue(undefined)
    mockPersisted = { btcDisplayBalance: "$9.99" }
    await chooseBitcoin()
    expect(textOf(screen.getByTestId("home-balance-converted"))).toBe("\u00A0")
    expect(screen.queryByText(/\$0\.00/)).toBeNull()
    expect(screen.queryByText(/\$9\.99/)).toBeNull()
  })

  it("hides the converted figure while balances are hidden", async () => {
    mockHidden = true
    await chooseBitcoin()
    expect(textOf(screen.getByTestId("home-balance-converted"))).toBe("\u00A0")
    expect(screen.queryByText(/\$1\.76/)).toBeNull()
    expect(screen.getByTestId("home-balance-amount").props.accessibilityLabel).toBe(
      LL.HomeScreen.bitcoin(),
    )
  })
})

describe("the card picture (Done means 4)", () => {
  it("shows no card when none is attached", async () => {
    await renderBalance()
    expect(screen.queryByTestId("home-cashu-card")).toBeNull()
    expect(screen.queryByTestId("home-flashcard")).toBeNull()
  })

  it("draws the Cashu card's own face for an attached Cashu card", async () => {
    mockAttachedCard = card()
    await renderBalance()
    expect(screen.getByTestId("home-card-picture-cashu")).toBeTruthy()
    expect(screen.queryByTestId("home-card-picture-flashcard")).toBeNull()
    expect(textOf(screen.getByTestId("home-cashu-card"))).toContain("$1.08")
  })

  it("draws the older Flashcard's picture for a BoltCard", async () => {
    mockLnurl = "lnurl1abc"
    mockBalanceInSats = 1289
    await renderBalance()
    expect(screen.getByTestId("home-card-picture-flashcard")).toBeTruthy()
    expect(textOf(screen.getByTestId("home-flashcard"))).toContain("$1.08")
  })

  it("shows the Cashu card when both are known; the Flashcard stays in Settings", async () => {
    mockAttachedCard = card()
    mockLnurl = "lnurl1abc"
    await renderBalance()
    expect(screen.getByTestId("home-cashu-card")).toBeTruthy()
    expect(screen.queryByTestId("home-flashcard")).toBeNull()
  })
})

describe("the Cashu card's amount", () => {
  it("reads a USD card's balance as cents", async () => {
    mockAttachedCard = card({ unit: "usd", lastBalance: 250 })
    await renderBalance()
    expect(mockMoneyToDisplay).toHaveBeenCalledWith({
      moneyAmount: expect.objectContaining({ amount: 250, currency: "USD" }),
    })
  })

  it("shows the card's own figure, with no currency code, before the price is in", async () => {
    mockMoneyToDisplay.mockReturnValue(undefined)
    mockAttachedCard = card()
    await renderBalance()
    expect(textOf(screen.getByTestId("home-cashu-card"))).toBe("1289 sats")
  })

  it("says the unit is unknown for a card whose unit the mint has not named", async () => {
    mockAttachedCard = card({ unit: undefined, lastBalance: 500 })
    await renderBalance()
    expect(screen.getByText(LL.FlashcardV2.unitUnknown({ amount: "500" }))).toBeTruthy()
  })

  it("shows an empty card as zero in the display currency, though the mint named no unit", async () => {
    mockAttachedCard = card({ unit: undefined, lastBalance: 0 })
    await renderBalance()
    expect(textOf(screen.getByTestId("home-cashu-card"))).toContain("$0.00")
  })

  it("says a card recorded before protocol 2.0 needs an update, with no amount (ENG-675)", async () => {
    mockAttachedCard = card({ version: "0.6", needsUpdate: true })
    await renderBalance()
    expect(textOf(screen.getByTestId("home-cashu-card"))).toBe(
      LL.FlashcardV2.needsUpdateShort(),
    )
  })
})

describe("the Flashcard's amount (ENG-512)", () => {
  it("keeps the cached card balance while the price is not in", async () => {
    mockLnurl = "lnurl1abc"
    mockBalanceInSats = 12345
    mockPersisted = { cardDisplayBalance: "$5.00" }
    mockMoneyToDisplay.mockReturnValue(undefined)
    await renderBalance()
    expect(textOf(screen.getByTestId("home-flashcard"))).toContain("$5.00")
    expect(screen.queryByText(LL.HomeScreen.addFlashcard())).toBeNull()
  })
})

describe("the card's spoken name follows the card", () => {
  it("names the BoltCard Flashcard", async () => {
    mockLnurl = "lnurl1abc"
    await renderBalance()
    expect(screen.getByLabelText(/^Flashcard, /)).toBeTruthy()
  })

  it("names the attached Cashu card eCash Card", async () => {
    mockAttachedCard = card()
    await renderBalance()
    expect(screen.getByLabelText(/^eCash Card, /)).toBeTruthy()
    expect(screen.queryByLabelText(/^Flashcard, /)).toBeNull()
  })
})

describe("card taps (ENG-616)", () => {
  it("opens a BoltCard by the shared entry-point rule, and a long press reads it in place", async () => {
    mockLnurl = "lnurl1abc"
    await renderBalance()
    fireEvent.press(screen.getByTestId("home-flashcard"))
    expect(mockOpen).toHaveBeenCalledTimes(1)
    fireEvent(screen.getByTestId("home-flashcard"), "longPress")
    expect(mockTap).toHaveBeenCalledWith({ openBoltCard: false })
  })

  it("opens the Cashu card read this session at once, and otherwise asks for a tap", async () => {
    mockAttachedCard = card()
    mockSessionCard = { pubkey: card().pubkey }
    await renderBalance()
    fireEvent.press(screen.getByTestId("home-cashu-card"))
    expect(mockNavigate).toHaveBeenCalledWith("FlashcardV2")
    expect(mockTap).not.toHaveBeenCalled()
    screen.unmount()

    jest.clearAllMocks()
    mockSessionCard = undefined
    await renderBalance()
    fireEvent.press(screen.getByTestId("home-cashu-card"))
    expect(mockTap).toHaveBeenCalledWith(undefined)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("asks for a tap on a long press of the Cashu card, even with a card read this session", async () => {
    mockAttachedCard = card()
    mockSessionCard = { pubkey: card().pubkey }
    await renderBalance()
    fireEvent(screen.getByTestId("home-cashu-card"), "longPress")
    expect(mockTap).toHaveBeenCalledWith(undefined)
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})

it("shows the authenticated card's face and never opens a different card's last read", async () => {
  mockAttachedCard = card({ design: "EL1" })
  mockSessionCard = { pubkey: "other-card", design: "FL2" }
  await renderBalance()
  expect(screen.UNSAFE_getByProps({ testID: "flashcard-face-EL1" })).toBeTruthy()
  fireEvent.press(screen.getByTestId("home-cashu-card"))
  expect(mockTap).toHaveBeenCalled()
  expect(mockNavigate).not.toHaveBeenCalled()
})

it("opens the blue Fedimint card after a tap even with a Cashu card remembered", async () => {
  mockAttachedCard = card({ design: "FL2" })
  mockFedimint = { version: "4.1" }
  await renderBalance()
  fireEvent.press(screen.getByTestId("home-fedimint-card"))
  expect(mockNavigate).toHaveBeenCalledWith("FedimintCard")
  expect(screen.queryByTestId("home-cashu-card")).toBeNull()
})
