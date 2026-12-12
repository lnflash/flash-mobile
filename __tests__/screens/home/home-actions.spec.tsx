// Send, Receive and More on the home screen. More holds what the old header
// and button row offered: Swap in advanced mode, Top up and cash out with an
// account level and the flag, Price, and Ask Flash with its flag.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen } from "@testing-library/react-native"
import { Modal } from "react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { HomeActions } from "../../../app/screens/home-screen/home-actions"

import { moreRowLengths } from "../../../app/screens/home-screen/more-sheet"

loadLocale("en")
const LL = i18nObject("en")

const mockNavigate = jest.fn()
const mockScanCard = jest.fn()
const mockModeRequest = jest.fn()
let mockAvailable = true
let mockHasPhrase = false
jest.mock("@app/hooks/use-bitcoin-wallet-mode", () => ({
  useBitcoinWalletMode: () => ({
    available: mockAvailable,
    enabled: mockAdvanced,
    setupVisible: false,
    hasRecoveryPhrase: mockHasPhrase,
    request: mockModeRequest,
    setSetupVisible: jest.fn(),
  }),
}))
let mockAuthed = true
let mockAdvanced = false
let mockLevel = "ONE"
let mockTransferEnabled = true
let mockAssistantEnabled = false
let mockPrompted = false
let mockVisaCard = false

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => mockAuthed }))
jest.mock("@app/graphql/level-context", () => ({
  useLevel: () => ({ currentLevel: mockLevel }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { isAdvanceMode: mockAdvanced },
    updateState: jest.fn(),
  }),
}))
jest.mock("@app/hooks", () => ({
  useTapFlashcard: () => mockScanCard,
  useTransferFlags: () => ({ transferEnabled: mockTransferEnabled }),
}))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useHasPromptedSetDefaultAccountQuery: () => ({
    data: { hasPromptedSetDefaultAccount: mockPrompted },
  }),
}))
jest.mock("@app/hooks/use-visa-card-enabled", () => ({
  useVisaCardEnabled: () => mockVisaCard,
}))
jest.mock("@app/config/feature-flags-context", () => ({
  useFeatureFlags: () => ({ assistantEnabled: mockAssistantEnabled }),
}))
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("../../helpers/safe-area-context-mock").build(),
)
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const setModalVisible = jest.fn()
const setDefaultAccountModalVisible = jest.fn()

const show = (mode: "light" | "dark" = "light") =>
  render(
    <ThemeProvider theme={createTheme({ mode })}>
      <HomeActions
        setModalVisible={setModalVisible}
        setDefaultAccountModalVisible={setDefaultAccountModalVisible}
      />
    </ThemeProvider>,
  )

const openMore = () =>
  fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.more() }))

/** What the sheet's library calls once its closing animation has ended. */
const hideMore = () =>
  act(() => {
    screen.UNSAFE_getByType(Modal).props.onDismiss()
  })

const moreKeys = () =>
  screen
    .queryAllByTestId(/^home-more-/)
    .map((node) => node.props.testID)
    .filter((id: string) => id !== "home-more-sheet" && id !== "home-more-dismiss")

beforeEach(() => {
  jest.clearAllMocks()
  mockAuthed = true
  mockAdvanced = false
  mockLevel = "ONE"
  mockTransferEnabled = true
  mockAssistantEnabled = false
  mockPrompted = false
  mockVisaCard = false
  mockAvailable = true
  mockHasPhrase = false
  mockScanCard.mockResolvedValue({})
  mockModeRequest.mockResolvedValue(undefined)
})

describe("Send and Receive", () => {
  it("open their screens for a signed-in user", () => {
    show()
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.send() }))
    expect(mockNavigate).toHaveBeenCalledWith("sendBitcoinDestination")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.receive() }))
    expect(mockNavigate).toHaveBeenCalledWith("receiveBitcoin")
  })

  it("ask a signed-out user to make an account first", () => {
    mockAuthed = false
    show()
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.send() }))
    expect(setModalVisible).toHaveBeenCalledWith(true)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("ask for the default account before a first Receive in advanced mode", () => {
    mockAdvanced = true
    show("dark")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.receive() }))
    expect(setDefaultAccountModalVisible).toHaveBeenCalledWith(true)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("carry the page's one glint on Send", () => {
    show()
    expect(screen.getAllByTestId("pill-button-glint")).toHaveLength(1)
  })
})

describe("More", () => {
  it("opens on the first press and reopens after a backdrop dismissal", () => {
    show()
    for (let cycle = 0; cycle < 3; cycle += 1) {
      openMore()
      expect(screen.getByRole("button", { name: "Scan card" })).toBeTruthy()
      fireEvent.press(screen.getByTestId("home-more-dismiss"))
      hideMore()
      expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(false)
    }
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  const labelCases = [
    [false, false, "Show Bitcoin"],
    [false, true, "Show Bitcoin"],
    [true, true, "Hide Bitcoin"],
  ] as const
  labelCases.forEach(([enabled, recovery, label]) => {
    it(`offers ${label} with enabled=${enabled} and recovery=${recovery}`, () => {
      mockAdvanced = enabled
      mockHasPhrase = recovery
      show()
      openMore()
      fireEvent.press(screen.getByRole("button", { name: label }))
      expect(mockModeRequest).not.toHaveBeenCalled()
      hideMore()
      hideMore()
      expect(mockModeRequest).toHaveBeenCalledTimes(1)
      expect(mockModeRequest).toHaveBeenCalledWith(!enabled)
    })
  })
  const hiddenCases = [
    [false, true],
    [true, false],
  ]
  hiddenCases.forEach(([authed, available]) => {
    it(`omits the mode action with auth=${authed} and availability=${available}`, () => {
      mockAuthed = authed
      mockAvailable = available
      show()
      openMore()
      expect(screen.queryByTestId("home-more-bitcoin-mode")).toBeNull()
    })
  })
  it("holds Top up and cash out and Price for a level-one user with the flag", () => {
    show()
    openMore()
    expect(moreKeys()).toEqual([
      "home-more-bitcoin-mode",
      "home-more-scan-card",
      "home-more-topup-cashout",
      "home-more-price",
    ])
  })

  it("adds Swap in advanced mode and Ask Flash with its flag", () => {
    mockAdvanced = true
    mockAssistantEnabled = true
    show()
    openMore()
    expect(moreKeys()).toEqual([
      "home-more-bitcoin-mode",
      "home-more-scan-card",
      "home-more-swap",
      "home-more-topup-cashout",
      "home-more-price",
      "home-more-ask-flash",
    ])
  })

  it("leaves out Top up and cash out at level zero or with the flag off", () => {
    mockLevel = "ZERO"
    show()
    openMore()
    expect(moreKeys()).toEqual([
      "home-more-bitcoin-mode",
      "home-more-scan-card",
      "home-more-price",
    ])
    screen.unmount()
    mockLevel = "ONE"
    mockTransferEnabled = false
    show()
    openMore()
    expect(moreKeys()).toEqual([
      "home-more-bitcoin-mode",
      "home-more-scan-card",
      "home-more-price",
    ])
  })

  const signedInStates = [true, false]
  signedInStates.forEach((authed) => {
    it(`starts one fresh card read after dismissal (signed in: ${authed})`, () => {
      mockAuthed = authed
      show()
      openMore()
      fireEvent.press(screen.getByRole("button", { name: "Scan card" }))
      expect(mockScanCard).not.toHaveBeenCalled()
      hideMore()
      hideMore()
      expect(mockScanCard).toHaveBeenCalledTimes(1)
      expect(setModalVisible).not.toHaveBeenCalled()
      expect(mockNavigate).not.toHaveBeenCalled()
    })
  })

  it("opens each screen", () => {
    mockAdvanced = true
    mockAssistantEnabled = true
    mockPrompted = true
    show()
    const pick = (id: string) => {
      openMore()
      fireEvent.press(screen.getByTestId(id))
      hideMore()
    }
    pick("home-more-swap")
    expect(mockNavigate).toHaveBeenLastCalledWith("conversionDetails")
    pick("home-more-topup-cashout")
    expect(mockNavigate).toHaveBeenLastCalledWith("TopupCashout")
    pick("home-more-price")
    expect(mockNavigate).toHaveBeenLastCalledWith("priceHistory")
    pick("home-more-ask-flash")
    expect(mockNavigate).toHaveBeenLastCalledWith("askFlash")
  })

  it("shows Price to a signed-out user and asks for an account for Ask Flash", () => {
    mockAuthed = false
    mockAssistantEnabled = true
    show()
    openMore()
    fireEvent.press(screen.getByTestId("home-more-price"))
    hideMore()
    expect(mockNavigate).toHaveBeenLastCalledWith("priceHistory")
    openMore()
    fireEvent.press(screen.getByTestId("home-more-ask-flash"))
    expect(setModalVisible).not.toHaveBeenCalled()
    hideMore()
    expect(setModalVisible).toHaveBeenCalledWith(true)
  })

  it("holds the Visa card only when its switches agree, and opens it after hiding", () => {
    show()
    openMore()
    expect(screen.queryByTestId("home-more-visa-card")).toBeNull()
    screen.unmount()

    mockVisaCard = true
    show()
    openMore()
    fireEvent.press(screen.getByTestId("home-more-visa-card"))
    expect(mockNavigate).not.toHaveBeenCalled()
    hideMore()
    expect(mockNavigate).toHaveBeenCalledWith("VisaCard")
  })

  it("asks a signed-out user for an account before the Visa card", () => {
    mockAuthed = false
    mockVisaCard = true
    show()
    openMore()
    fireEvent.press(screen.getByTestId("home-more-visa-card"))
    hideMore()
    expect(setModalVisible).toHaveBeenCalledWith(true)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("acts only once the sheet has hidden, so iOS can open the next sheet", () => {
    show()
    openMore()
    fireEvent.press(screen.getByTestId("home-more-price"))
    expect(mockNavigate).not.toHaveBeenCalled()
    hideMore()
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith("priceHistory")
    hideMore()
    expect(mockNavigate).toHaveBeenCalledTimes(1)
  })
})

describe("More action rows", () => {
  const cases: Array<[number, number, number[]]> = [
    [5, 5, [5]],
    [5, 4, [3, 2]],
    [4, 3, [2, 2]],
    [5, 2, [2, 2, 1]],
    [2, 0, [1, 1]],
    [0, 5, []],
  ]
  for (const [count, capacity, rows] of cases) {
    it(`balances ${count} actions at a capacity of ${capacity}`, () => {
      expect(moreRowLengths(count, capacity)).toEqual(rows)
    })
  }
})
