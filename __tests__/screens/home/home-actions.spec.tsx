// Send, Receive and More on the home screen. More opens the islands: the eCash
// Card and the Visa card with its switches, Swap in advanced mode, Top up and
// cash out with an account level and the flag, Price, the Bitcoin switch, and
// Ask Flash with its flag.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen, within } from "@testing-library/react-native"
import { Modal, Platform } from "react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { HomeActions } from "../../../app/screens/home-screen/home-actions"
import {
  MoreIslands,
  estimateLabelWidth,
  moreCardWidth,
  stackMorePills,
} from "../../../app/screens/home-screen/more-islands"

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
jest.mock("react-native-reanimated", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mock = require("react-native-reanimated/mock")
  return { ...mock, withTiming: jest.fn(mock.withTiming) }
})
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

/** Presses More; the modal reports it is shown and the open settles. */
const openMore = () => {
  fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.more() }))
  act(() => {
    screen.UNSAFE_getByType(Modal).props.onShow?.()
  })
}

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

  /** An entry's own press handler, called directly (no pointer events involved). */
  const pressOf = (id: string): (() => void) =>
    screen
      .UNSAFE_getAllByProps({ testID: id })
      .find((node) => typeof node.props.onPress === "function")?.props.onPress

  it("drops an entry pressed in the same frame as a close request", () => {
    mockVisaCard = true
    show()
    openMore()
    const requestClose = screen.UNSAFE_getByType(Modal).props.onRequestClose
    const visa = pressOf("home-more-visa-card")
    act(() => {
      requestClose()
      visa()
    })
    hideMore()
    expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(false)
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(setModalVisible).not.toHaveBeenCalled()
  })

  it("takes only the first of two entries pressed in one frame", () => {
    show()
    openMore()
    const price = pressOf("home-more-price")
    const card = pressOf("home-more-scan-card")
    act(() => {
      price()
      card()
    })
    hideMore()
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith("priceHistory")
    expect(mockScanCard).not.toHaveBeenCalled()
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

describe("More on Android", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const reanimated = require("react-native-reanimated")
  const instant = jest.requireActual("react-native-reanimated/mock").withTiming
  /** Fades still running: where each is going and its end callback. */
  const held: Array<{ to: number; end: (done: boolean) => void }> = []
  /** Ends every running fade; a close ends with `closeDone`, an open always finishes. */
  const settle = (closeDone = true) =>
    act(() => {
      held.splice(0).forEach(({ to, end }) => end(to === 0 ? closeDone : true))
    })
  const pressMore = () =>
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.more() }))
  const shown = () =>
    act(() => {
      screen.UNSAFE_getByType(Modal).props.onShow?.()
    })
  const visible = () => screen.UNSAFE_getByType(Modal).props.visible

  beforeEach(() => {
    Platform.OS = "android"
    held.length = 0
    reanimated.withTiming.mockImplementation(
      (value: number, _config: unknown, end?: (done: boolean) => void) => {
        if (end) held.push({ to: value, end })
        return value
      },
    )
  })
  afterEach(() => {
    Platform.OS = "ios"
    reanimated.withTiming.mockImplementation(instant)
  })

  it("runs the chosen action once, after the hide is committed", () => {
    const visibleWhenRun: boolean[] = []
    mockNavigate.mockImplementation(() => visibleWhenRun.push(visible()))
    show()
    openMore()
    settle()
    expect(screen.UNSAFE_getByType(Modal).props.onDismiss).toBeUndefined()
    fireEvent.press(screen.getByTestId("home-more-price"))
    // Still fading out: nothing has run yet.
    expect(visible()).toBe(true)
    expect(mockNavigate).not.toHaveBeenCalled()
    settle()
    expect(visible()).toBe(false)
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith("priceHistory")
    expect(visibleWhenRun).toEqual([false])
    settle()
    expect(mockNavigate).toHaveBeenCalledTimes(1)
  })

  it("runs nothing when closed without a choice", () => {
    show()
    openMore()
    settle()
    fireEvent.press(screen.getByTestId("home-more-dismiss"))
    settle()
    expect(visible()).toBe(false)
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(mockScanCard).not.toHaveBeenCalled()
    expect(mockModeRequest).not.toHaveBeenCalled()
    expect(setModalVisible).not.toHaveBeenCalled()
  })

  it("ends open and usable when reopened during the close", () => {
    show()
    openMore()
    settle()
    fireEvent.press(screen.getByTestId("home-more-close"))
    expect(held).toHaveLength(1)
    pressMore()
    // The interrupted close reports that it did not finish; the open finishes.
    settle(false)
    expect(visible()).toBe(true)
    fireEvent.press(screen.getByTestId("home-more-price"))
    expect(mockNavigate).not.toHaveBeenCalled()
    settle()
    expect(visible()).toBe(false)
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith("priceHistory")
  })

  it("ignores an entry pressed before the open has settled, then takes it", () => {
    show()
    pressMore()
    shown()
    // The open is still running: a second tap where More sits does nothing.
    fireEvent.press(screen.getByTestId("home-more-price"))
    fireEvent.press(screen.getByTestId("home-more-scan-card"))
    fireEvent.press(screen.getByRole("switch", { name: "Bitcoin" }))
    expect(visible()).toBe(true)
    settle()
    expect(visible()).toBe(true)
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(mockScanCard).not.toHaveBeenCalled()
    expect(mockModeRequest).not.toHaveBeenCalled()
    fireEvent.press(screen.getByTestId("home-more-price"))
    settle()
    expect(visible()).toBe(false)
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith("priceHistory")
  })

  it("takes no touch from the moment the close starts", () => {
    mockVisaCard = true
    show()
    openMore()
    settle()
    fireEvent.press(screen.getByTestId("home-more-close"))
    expect(screen.getByTestId("home-more-islands").props.pointerEvents).toBe("none")
    // A tap where the Visa card sits, while the islands fade out.
    fireEvent.press(screen.getByTestId("home-more-visa-card"))
    settle()
    expect(visible()).toBe(false)
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(setModalVisible).not.toHaveBeenCalled()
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

describe("More pill row", () => {
  const sizes = { pillGap: 10, coin: 30, sparkle: 28, switchWidth: 44 }
  const pills = (fontSize: number) => [
    { width: estimateLabelWidth("Bitcoin", fontSize), isSwitch: true },
    { width: estimateLabelWidth("Ask Flash", fontSize), isSwitch: false },
  ]
  it("keeps the pills side by side at the default size on a small phone", () => {
    expect(stackMorePills({ groupWidth: 328, pills: pills(15), sizes })).toBe(false)
  })
  it("keeps them side by side at 1.3 on a 395 dp phone", () => {
    // 395 dp wide: the group is its full 330; labels at 15 x 1.3.
    expect(stackMorePills({ groupWidth: 330, pills: pills(15 * 1.3), sizes })).toBe(false)
  })
  it("stands them in a column at the largest size on a 360 dp phone", () => {
    // 360 dp wide: the group is 328; labels at their 1.4 cap.
    expect(stackMorePills({ groupWidth: 328, pills: pills(15 * 1.4), sizes })).toBe(true)
  })
  it("never stacks a lone pill", () => {
    expect(stackMorePills({ groupWidth: 328, pills: pills(40).slice(0, 1), sizes })).toBe(
      false,
    )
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
