// Send, Receive and More on the home screen. More opens the islands: the eCash
// Card and the Visa card with its switches, Swap in advanced mode, Top up and
// cash out with an account level and the flag, Price, the Bitcoin switch, and
// Ask Flash with its flag.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen, within } from "@testing-library/react-native"
import { Modal } from "react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { HomeActions } from "../../../app/screens/home-screen/home-actions"
import { MoreIslands, moreCardWidth } from "../../../app/screens/home-screen/more-islands"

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
jest.mock("@app/hooks/use-reduce-motion", () => ({ useReduceMotion: () => false }))
jest.mock("react-native-reanimated", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("react-native-reanimated/mock"),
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

/** What iOS calls once the islands' modal has gone. */
const hideMore = () =>
  act(() => {
    screen.UNSAFE_getByType(Modal).props.onDismiss()
  })

const moreKeys = () =>
  screen
    .queryAllByTestId(/^home-more-/)
    .map((node) => node.props.testID)
    .filter((id: string) =>
      /^home-more-(?!sheet$|dismiss$|close$|islands$|cards$|tools$|visa-picture$)/.test(
        id,
      ),
    )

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
  it("opens on the first press and reopens after a veil tap or the close button", () => {
    show()
    const closers = ["home-more-dismiss", "home-more-close", "home-more-dismiss"]
    closers.forEach((closer) => {
      openMore()
      expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(true)
      expect(screen.getByRole("button", { name: "eCash Card" })).toBeTruthy()
      fireEvent.press(screen.getByTestId(closer))
      hideMore()
      expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(false)
    })
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("closes on Android back", () => {
    show()
    openMore()
    act(() => {
      screen.UNSAFE_getByType(Modal).props.onRequestClose()
    })
    expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(false)
  })

  const switchCases = [
    [false, false],
    [false, true],
    [true, true],
  ] as const
  switchCases.forEach(([enabled, recovery]) => {
    it(`shows the Bitcoin switch ${
      enabled ? "on" : "off"
    } with recovery=${recovery} and flips it`, () => {
      mockAdvanced = enabled
      mockHasPhrase = recovery
      show()
      openMore()
      const toggle = screen.getByRole("switch", { name: "Bitcoin" })
      expect(toggle.props.accessibilityState).toEqual({ checked: enabled })
      fireEvent.press(toggle)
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
      "home-more-scan-card",
      "home-more-topup-cashout",
      "home-more-price",
      "home-more-bitcoin-mode",
    ])
  })

  it("adds Swap in advanced mode and Ask Flash with its flag", () => {
    mockAdvanced = true
    mockAssistantEnabled = true
    show()
    openMore()
    expect(moreKeys()).toEqual([
      "home-more-scan-card",
      "home-more-swap",
      "home-more-topup-cashout",
      "home-more-price",
      "home-more-bitcoin-mode",
      "home-more-ask-flash",
    ])
  })

  it("leaves out Top up and cash out at level zero or with the flag off", () => {
    mockLevel = "ZERO"
    show()
    openMore()
    expect(moreKeys()).toEqual([
      "home-more-scan-card",
      "home-more-price",
      "home-more-bitcoin-mode",
    ])
    screen.unmount()
    mockLevel = "ONE"
    mockTransferEnabled = false
    show()
    openMore()
    expect(moreKeys()).toEqual([
      "home-more-scan-card",
      "home-more-price",
      "home-more-bitcoin-mode",
    ])
  })

  const signedInStates = [true, false]
  signedInStates.forEach((authed) => {
    it(`starts one fresh card read after dismissal (signed in: ${authed})`, () => {
      mockAuthed = authed
      show()
      openMore()
      fireEvent.press(screen.getByRole("button", { name: "eCash Card" }))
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

  it("acts only once the islands have hidden, so iOS can open the next sheet", () => {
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

describe("More islands", () => {
  it("draws a lone card centred and leaves out an empty island", () => {
    mockAuthed = false
    mockLevel = "ZERO"
    show()
    openMore()
    const cards = screen.getByTestId("home-more-cards")
    expect(within(cards).getAllByRole("button")).toHaveLength(1)
    expect(screen.queryByTestId("home-more-visa-picture")).toBeNull()
    expect(moreKeys()).toEqual(["home-more-scan-card", "home-more-price"])
    // Price alone holds the tools island; no pill means no pill row.
    expect(
      within(screen.getByTestId("home-more-tools")).getAllByRole("button"),
    ).toHaveLength(1)
    expect(screen.queryByRole("switch")).toBeNull()
  })

  it("draws the bare Visa card beside the eCash Card", () => {
    mockVisaCard = true
    show("dark")
    openMore()
    const cards = screen.getByTestId("home-more-cards")
    expect(within(cards).getAllByRole("button")).toHaveLength(2)
    const picture = screen.getByTestId("home-more-visa-picture")
    expect(within(picture).getByText("VISA")).toBeTruthy()
    expect(within(picture).queryByText(/\d/)).toBeNull()
  })

  it("leaves out the tools island when it holds nothing", () => {
    const items = [
      {
        key: "scan-card",
        group: "card" as const,
        icon: "contactlessCard" as const,
        label: "eCash Card",
        onPress: jest.fn(),
      },
    ]
    render(
      <ThemeProvider theme={createTheme({ mode: "light" })}>
        <MoreIslands isVisible onClose={jest.fn()} items={items} />
      </ThemeProvider>,
    )
    expect(screen.getByTestId("home-more-cards")).toBeTruthy()
    expect(screen.queryByTestId("home-more-tools")).toBeNull()
  })
})

describe("More card size", () => {
  const base = { full: 148, min: 96, padSide: 14, gap: 12 }
  it("keeps the full size where there is room", () => {
    expect(moreCardWidth({ ...base, islandWidth: 358, room: 400 })).toBe(148)
  })
  it("fits the column on a narrow phone", () => {
    expect(moreCardWidth({ ...base, islandWidth: 328, room: 400 })).toBe(144)
  })
  it("shrinks on a short screen, but not below the floor", () => {
    expect(moreCardWidth({ ...base, islandWidth: 358, room: 70 })).toBe(111)
    expect(moreCardWidth({ ...base, islandWidth: 358, room: 10 })).toBe(96)
  })
})
