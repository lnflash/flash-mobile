/**
 * The Visa card's wiring: the switch hook asks the server only off Main and
 * with the app flag on, and every button on the screen talks to the server. The
 * screen walks start to card in one render, polls only while the server says
 * it is still working, and keeps itself current by focus, foreground return,
 * webhook messages and timed refetches.
 */
import React from "react"
import { AppState, AppStateStatus, Linking, StyleSheet } from "react-native"
import { MockedProvider, MockedResponse } from "@apollo/client/testing"
import { createTheme, ThemeProvider } from "@rneui/themed"
import {
  act,
  fireEvent,
  render,
  renderHook,
  RenderAPI,
  within,
} from "@testing-library/react-native"
import type { ReactTestInstance } from "react-test-renderer"

import {
  VisaCardGlobalsDocument,
  VisaCardIssueDocument,
  VisaCardRevealDocument,
  VisaCardStartDocument,
  VisaCardStateDocument,
  VisaCardTestAddMoneyDocument,
  VisaCardTestPurchaseDocument,
} from "@app/graphql/generated"
import { useVisaCardReveal } from "@app/hooks/use-visa-card"
import { useVisaCardEnabled } from "@app/hooks/use-visa-card-enabled"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import {
  RevealFace,
  REVEAL_LOAD_TIMEOUT_MS,
  REVEAL_SECONDS,
} from "@app/screens/visa-card-screen/card-reveal"
import { VisaCardScreen } from "@app/screens/visa-card-screen/visa-card-screen"
import { VisaCardView } from "@app/screens/visa-card-screen/visa-card-view"
import {
  allowNavigation,
  httpsOrigin,
  WebSheet,
} from "@app/screens/visa-card-screen/web-sheet"
import { toastShow } from "@app/utils/toast"

loadLocale("en")
const LL = i18nObject("en")
const mockToastShow = toastShow as jest.Mock

let mockVirtualCardEnabled = true
const mockNavigate = jest.fn()
let mockInstanceId = "Local"
/** Blurs and refocuses the screen, as leaving and coming back would. */
let mockSetFocused: ((focused: boolean) => void) | undefined
let mockMessageListener: ((message: { data?: { type?: string } }) => void) | undefined
const mockOnMessage = jest.fn(
  (listener: (message: { data?: { type?: string } }) => void) => {
    mockMessageListener = listener
    return jest.fn()
  },
)

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject: i18n } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18n("en") }) }
})
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
jest.mock("@app/components/screen", () => {
  const { View } = jest.requireActual("react-native")
  return { Screen: View }
})
jest.mock("@app/config/feature-flags-context", () => ({
  useFeatureFlags: () => ({ virtualCardEnabled: mockVirtualCardEnabled }),
}))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { id: mockInstanceId, name: "Flash" } },
  }),
}))
jest.mock("react-native-device-info", () => ({ getReadableVersion: () => "1.0.0" }))
jest.mock("@app/components/contact-modal/contact-modal", () => {
  const react = jest.requireActual("react")
  const { View } = jest.requireActual("react-native")
  return {
    __esModule: true,
    SupportChannels: { Mattermost: "mattermost" },
    default: ({ isVisible }: { isVisible: boolean }) =>
      react.createElement(View, { testID: "contact-modal", isVisible }),
  }
})
jest.mock("@react-navigation/native", () => {
  const actual = jest.requireActual("@react-navigation/native")
  const react = jest.requireActual("react")
  return {
    ...actual,
    useFocusEffect: (callback: () => void | (() => void)) => {
      const [focused, setFocused] = react.useState(true)
      mockSetFocused = setFocused
      react.useEffect(() => (focused ? callback() : undefined), [callback, focused])
    },
    useNavigation: () => ({ navigate: mockNavigate }),
  }
})
jest.mock("@react-native-firebase/messaging", () => ({
  getMessaging: () => ({ onMessage: mockOnMessage }),
}))
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("../helpers/safe-area-context-mock").build(),
)
jest.mock("react-native-webview", () => {
  const react = jest.requireActual("react")
  const { View } = jest.requireActual("react-native")
  return {
    WebView: (props: Record<string, unknown>) =>
      react.createElement(View, { ...props, testID: "webview" }),
  }
})

const globalsMock = (enabled: boolean): MockedResponse => ({
  request: { query: VisaCardGlobalsDocument },
  result: jest.fn(() => ({
    data: { globals: { __typename: "Globals", virtualCardEnabled: enabled } },
  })),
})

const activeCard = () => ({
  __typename: "VirtualCard",
  brand: "VISA",
  expMonth: 12,
  expYear: 2030,
  id: "card-1",
  last4: "4242",
  status: "ACTIVE",
})

const state = (step: string, overrides: Record<string, unknown> = {}) => ({
  __typename: "VirtualCardState",
  step,
  testTools: true,
  balance: {
    __typename: "VirtualCardBalance",
    availableCents: 0,
    currency: "USD",
    pendingCents: 0,
  },
  card: null,
  purchases: [],
  loadLimits: null,
  lastLoad: null,
  loads: [],
  terms: {
    __typename: "VirtualCardTerms",
    version: "v1",
    documents: [
      {
        __typename: "VirtualCardTermsDocument",
        kind: "USER_TERMS",
        url: "https://example.com/terms",
      },
    ],
  },
  ...overrides,
})

const activeState = (availableCents = 0) =>
  state("ACTIVE", {
    balance: {
      __typename: "VirtualCardBalance",
      availableCents,
      currency: "USD",
      pendingCents: 0,
    },
    card: activeCard(),
  })

/**
 * One state query that answers with a fresh value on every network call. The
 * call count is the honest measure of polling: cache reads do not touch it.
 */
const stateQuery = (next: (call: number) => unknown): MockedResponse => {
  let calls = 0
  const result = jest.fn(() => {
    const data = next(calls)
    calls += 1
    return { data: { virtualCard: data } }
  })
  return {
    request: { query: VisaCardStateDocument },
    result,
    maxUsageCount: 1000,
  }
}

const queryCount = (mock: MockedResponse) => (mock.result as jest.Mock).mock.calls.length

const startMock = (stateValue: unknown): MockedResponse => ({
  request: {
    query: VisaCardStartDocument,
    variables: { legalName: "Ada Lovelace", termsVersion: "v1", acceptTerms: true },
  },
  result: {
    data: {
      virtualCardStart: {
        __typename: "VirtualCardPayload",
        errors: [],
        state: stateValue,
      },
    },
  },
})

const issueMock = (stateValue: unknown): MockedResponse => ({
  request: { query: VisaCardIssueDocument },
  result: {
    data: {
      virtualCardIssue: {
        __typename: "VirtualCardPayload",
        errors: [],
        state: stateValue,
      },
    },
  },
})

const addMoneyMock = (stateValue: unknown): MockedResponse => ({
  request: {
    query: VisaCardTestAddMoneyDocument,
    variables: { amountCents: 5000 },
  },
  result: {
    data: {
      virtualCardTestAddMoney: {
        __typename: "VirtualCardPayload",
        errors: [],
        state: stateValue,
      },
    },
  },
})

const testPurchaseMock = (stateValue: unknown): MockedResponse => ({
  request: {
    query: VisaCardTestPurchaseDocument,
    variables: { amountCents: 450, merchant: "COFFEE" },
  },
  result: {
    data: {
      virtualCardTestPurchase: {
        __typename: "VirtualCardPayload",
        errors: [],
        state: stateValue,
      },
    },
  },
})

const revealMock = (
  errors: ReadonlyArray<{ code?: string | null }>,
  url?: string,
): MockedResponse => ({
  request: { query: VisaCardRevealDocument },
  result: {
    data: {
      virtualCardReveal: {
        __typename: "VirtualCardLinkPayload",
        errors: errors.map((error) => ({
          __typename: "GraphQLApplicationError",
          message: "server message",
          code: error.code ?? null,
        })),
        expiresAt: null,
        url,
      },
    },
  },
})

const resultCalls = (mock: MockedResponse) => (mock.result as jest.Mock).mock.calls.length

const wrapper = (mocks: MockedResponse[]) =>
  function Wrapped({ children }: { children: React.ReactNode }) {
    return <MockedProvider mocks={mocks}>{children}</MockedProvider>
  }

const themed = (node: React.ReactNode) => (
  <ThemeProvider theme={createTheme({})}>{node}</ThemeProvider>
)

const renderScreen = (mocks: MockedResponse[]) =>
  render(themed(<MockedProvider mocks={mocks}>{<VisaCardScreen />}</MockedProvider>))

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms)
  })
}

/**
 * MockLink answers on a zero-delay timer, and the fake clock schedules a
 * zero-delay timer created inside a running timer one millisecond later. A
 * chain such as mutation, refetch, cache broadcast therefore never settles on
 * zero-time ticks: each round moves the clock by one millisecond.
 */
const flush = async (times = 20) => {
  for (let i = 0; i < times; i += 1) await advance(1)
}

/** Advance wall time in poll-sized steps so promises settle between ticks. */
const advancePolling = async (ms: number, step = 2000) => {
  let elapsed = 0
  while (elapsed < ms) {
    const by = Math.min(step, ms - elapsed)
    await advance(by)
    // Deliver the poll's answer at the moment it was asked for, so the next
    // poll is scheduled from that moment and not from the next step.
    await flush()
    elapsed += by
  }
}

/**
 * The balance is split into a large whole part and a smaller fraction, so read
 * both children rather than looking for one text node.
 */
const balanceText = (tree: RenderAPI) => {
  const [whole, fraction] = tree.getByTestId("visa-card-balance").props.children
  return `${whole}${fraction?.props?.children ?? ""}`
}

/** The press handler a button was given, to tap twice before any re-render. */
const handlerOf = (tree: RenderAPI, testID: string): (() => void) =>
  (tree.UNSAFE_getAllByProps({ testID })[0] as ReactTestInstance).props.onPress

const beginStart = (tree: RenderAPI) => {
  fireEvent.changeText(tree.getByTestId("visa-card-name"), "Ada Lovelace")
  fireEvent.press(tree.getByTestId("visa-card-terms-tick"))
  fireEvent.press(tree.getByTestId("visa-card-get"))
}

let appStateHandlers: Array<(nextState: AppStateStatus) => void> = []

const emitAppState = async (nextState: AppStateStatus) => {
  await act(async () => {
    AppState.currentState = nextState
    appStateHandlers.forEach((handler) => handler(nextState))
  })
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  mockVirtualCardEnabled = true
  mockInstanceId = "Local"
  mockMessageListener = undefined
  appStateHandlers = []
  AppState.currentState = "active"
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, handler) => {
    appStateHandlers.push(handler)
    return { remove: jest.fn() }
  })
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe("useVisaCardEnabled", () => {
  it("is on only when the app flag, the server flag and a non-Main instance agree", async () => {
    const cases: Array<[boolean, boolean, string, boolean]> = [
      [true, true, "Local", true],
      [false, true, "Local", false],
      [true, false, "Local", false],
      [true, true, "Main", false],
    ]

    for (const [appFlag, serverFlag, instance, expected] of cases) {
      mockVirtualCardEnabled = appFlag
      mockInstanceId = instance
      const hook = renderHook(() => useVisaCardEnabled(), {
        wrapper: wrapper([globalsMock(serverFlag)]),
      })
      await flush()
      expect(hook.result.current).toBe(expected)
      hook.unmount()
    }
  })
})

describe("useVisaCardEnabled requests", () => {
  const cases: Array<[boolean, string]> = [
    [true, "Main"],
    [false, "Local"],
  ]
  cases.forEach(([appFlag, instance]) => {
    it(`never asks the server with app flag ${appFlag} on ${instance}`, async () => {
      mockVirtualCardEnabled = appFlag
      mockInstanceId = instance
      const globals = globalsMock(true)
      const hook = renderHook(() => useVisaCardEnabled(), {
        wrapper: wrapper([globals]),
      })
      await flush()
      expect(hook.result.current).toBe(false)
      expect(resultCalls(globals)).toBe(0)
      hook.unmount()
    })
  })
})

describe("VisaCardScreen", () => {
  it("walks from start to card without a remount", async () => {
    const query = stateQuery((call) => {
      if (call === 0) return state("NOT_STARTED")
      if (call === 1) return state("READY")
      if (call === 2) return state("ISSUING")
      return activeState()
    })
    const tree = renderScreen([
      query,
      startMock(state("READY")),
      issueMock(state("ISSUING")),
    ])
    await flush()

    expect(tree.getByTestId("visa-card-name")).toBeTruthy()
    beginStart(tree)
    await flush()

    await advancePolling(2000)
    expect(tree.getByTestId("visa-card-eye")).toBeTruthy()
    expect(tree.getByTestId("visa-card-view")).toBeTruthy()
    expect(queryCount(query)).toBe(4)
  })

  it("add money shows the new balance without a remount", async () => {
    const query = stateQuery((call) => (call === 0 ? activeState(0) : activeState(5000)))
    const tree = renderScreen([query, addMoneyMock(activeState(5000))])
    await flush()

    expect(balanceText(tree)).toBe("$0.00")
    fireEvent.press(tree.getByTestId("visa-card-add-money"))
    await flush()

    expect(balanceText(tree)).toBe("$50.00")
    expect(queryCount(query)).toBe(2)
  })

  it("the test purchase sends the coffee amount and merchant", async () => {
    const query = stateQuery(() => activeState(9550))
    const tree = renderScreen([query, testPurchaseMock(activeState(9550))])
    await flush()

    fireEvent.press(tree.getByTestId("visa-card-test-purchase"))
    await flush()

    expect(queryCount(query)).toBe(2)
  })

  it("polling stops after 60 seconds", async () => {
    const query = stateQuery(() => state("ISSUING"))
    renderScreen([query])
    await flush()

    await advancePolling(60_000)
    const atDeadline = queryCount(query)
    await advancePolling(10_000)
    expect(queryCount(query)).toBe(atDeadline)
  })

  it("a second waiting period gets a fresh 60 second window", async () => {
    const query = stateQuery(() => state("ISSUING"))
    renderScreen([query])
    await flush()

    await advancePolling(60_000)
    expect(queryCount(query)).toBeGreaterThan(1)

    await emitAppState("active")
    await flush()

    await emitAppState("active")
    await flush()

    const secondStart = queryCount(query)
    await advancePolling(40_000)
    expect(queryCount(query)).toBeGreaterThan(secondStart)

    await advancePolling(20_000)
    const secondDeadline = queryCount(query)
    await advancePolling(10_000)
    expect(queryCount(query)).toBe(secondDeadline)
  })

  it("polling stops when waiting turns false", async () => {
    const query = stateQuery((call) => (call < 2 ? state("ISSUING") : activeState()))
    renderScreen([query])
    await flush()

    await advancePolling(4000)
    expect(queryCount(query)).toBe(3)
    await advancePolling(20_000)
    expect(queryCount(query)).toBe(3)
  })

  it("an ACTIVE issue result shows the card without polling", async () => {
    const query = stateQuery((call) => {
      if (call === 0) return state("NOT_STARTED")
      if (call === 1) return state("READY")
      return activeState()
    })
    const tree = renderScreen([
      query,
      startMock(state("READY")),
      issueMock(activeState()),
    ])
    await flush()

    beginStart(tree)
    await flush()

    expect(tree.getByTestId("visa-card-eye")).toBeTruthy()
    expect(queryCount(query)).toBe(3)
    await advancePolling(10_000)
    expect(queryCount(query)).toBe(3)
  })

  it("a terms link opens its URL", async () => {
    const openURL = jest
      .spyOn(Linking, "openURL")
      .mockImplementation(() => Promise.resolve())
    const tree = renderScreen([stateQuery(() => state("NOT_STARTED"))])
    await flush()

    fireEvent.press(tree.getByTestId("visa-card-terms-user-terms"))
    expect(openURL).toHaveBeenCalledWith("https://example.com/terms")
  })

  it("a failing reveal shows the unavailable toast", async () => {
    const tree = renderScreen([
      stateQuery(() => activeState()),
      revealMock([{ code: "SOMETHING_ELSE" }]),
    ])
    await flush()

    fireEvent.press(tree.getByTestId("visa-card-eye"))
    await flush()

    expect(mockToastShow).toHaveBeenCalledWith({
      type: "error",
      message: LL.VisaCard.errorUnavailable(),
    })
  })

  it("refetches on a virtual_card message and ignores other messages", async () => {
    const query = stateQuery((call) => (call === 0 ? activeState(0) : activeState(5000)))
    const tree = renderScreen([query])
    await flush()
    expect(mockMessageListener).toBeDefined()

    await act(async () => {
      mockMessageListener?.({ data: { type: "something_else" } })
    })
    await flush()
    expect(queryCount(query)).toBe(1)
    expect(balanceText(tree)).toBe("$0.00")

    await act(async () => {
      mockMessageListener?.({ data: { type: "virtual_card" } })
    })
    await flush()
    expect(queryCount(query)).toBe(2)
    expect(balanceText(tree)).toBe("$50.00")
  })

  it("sends one add money for two quick taps and dims the card buttons meanwhile", async () => {
    const query = stateQuery((call) => (call === 0 ? activeState(0) : activeState(5000)))
    const addMoney = addMoneyMock(activeState(5000))
    const payload = addMoney.result
    addMoney.result = jest.fn(() => payload) as unknown as MockedResponse["result"]
    const tree = renderScreen([query, addMoney])
    await flush()

    const press = handlerOf(tree, "visa-card-add-money")
    await act(async () => {
      press()
      press()
    })
    for (const id of [
      "visa-card-eye",
      "visa-card-freeze",
      "visa-card-add-money",
      "visa-card-test-purchase",
    ]) {
      expect(tree.getByTestId(id).props.accessibilityState?.disabled).toBe(true)
    }
    await flush()

    expect(resultCalls(addMoney)).toBe(1)
    expect(mockToastShow).not.toHaveBeenCalled()
    expect(balanceText(tree)).toBe("$50.00")
    expect(
      tree.getByTestId("visa-card-add-money").props.accessibilityState?.disabled,
    ).toBe(false)
  })

  it("stops polling in the background and catches up on return", async () => {
    const query = stateQuery(() => state("ISSUING"))
    renderScreen([query])
    await flush()
    await advancePolling(4000)

    await emitAppState("background")
    const atBackground = queryCount(query)
    await advancePolling(10_000)
    expect(queryCount(query)).toBe(atBackground)

    await emitAppState("active")
    await flush()
    expect(queryCount(query)).toBe(atBackground + 1)
    await advancePolling(4000)
    expect(queryCount(query)).toBeGreaterThan(atBackground + 1)
  })

  it("leaves nothing running after the screen is left", async () => {
    const query = stateQuery(() => state("ISSUING"))
    const tree = renderScreen([query])
    await flush()
    await advancePolling(2000)

    tree.unmount()
    const atExit = queryCount(query)
    await advancePolling(10_000)
    expect(queryCount(query)).toBe(atExit)
    // React's own act() leaves one microtask in the count. Timers would stay.
    jest.runAllTicks()
    expect(jest.getTimerCount()).toBe(0)
  })

  it("never opens a reveal URL that is not https, inside the app or out", async () => {
    const openURL = jest
      .spyOn(Linking, "openURL")
      .mockImplementation(() => Promise.resolve())
    const tree = renderScreen([
      stateQuery(() => activeState()),
      revealMock([], "http://example.com/reveal"),
    ])
    await flush()

    fireEvent.press(tree.getByTestId("visa-card-eye"))
    await flush()

    expect(tree.queryByTestId("visa-card-sheet")).toBeNull()
    expect(tree.queryByTestId("visa-card-revealed")).toBeNull()
    expect(tree.queryByTestId("webview")).toBeNull()
    expect(openURL).not.toHaveBeenCalled()
    expect(mockToastShow).toHaveBeenCalledWith({
      type: "error",
      message: LL.VisaCard.errorUnavailable(),
    })
  })

  const revealUrl = "https://reveal.example.com/card?t=1"
  /** A reveal answer that counts how often the server was asked. */
  const countedReveal = (): MockedResponse => {
    const mock = revealMock([], revealUrl)
    const answer = mock.result
    return { ...mock, result: jest.fn(() => answer) } as MockedResponse
  }
  const openReveal = async () => {
    const mock = countedReveal()
    const tree = renderScreen([stateQuery(() => activeState()), mock])
    await flush()
    fireEvent.press(tree.getByTestId("visa-card-eye"))
    await flush()
    return { tree, mock }
  }
  const revealGone = (tree: RenderAPI) => {
    expect(tree.queryByTestId("visa-card-revealed")).toBeNull()
    expect(tree.queryByTestId("webview")).toBeNull()
    expect(tree.queryByTestId("visa-card-reveal-ring")).toBeNull()
    // The one-time link is forgotten with it.
    expect(JSON.stringify(tree.toJSON())).not.toContain("reveal.example.com")
  }

  it("draws the number on the card face, with no sheet, and the eye carries the ring", async () => {
    const { tree } = await openReveal()

    expect(tree.queryByTestId("visa-card-sheet")).toBeNull()
    const zone = tree.getByTestId("visa-card-revealed")
    expect(
      within(tree.getByTestId("visa-card-art")).getByTestId("visa-card-revealed"),
    ).toBe(zone)
    expect(zone.props.pointerEvents).toBe("none")
    expect(within(zone).getByTestId("webview").props.source).toEqual({ uri: revealUrl })
    expect(tree.getByTestId("visa-card-reveal-ring")).toBeTruthy()
    expect(tree.getByTestId("visa-card-eye").props.accessibilityLabel).toBe(
      LL.VisaCard.hideNumber(),
    )
  })

  it("a second press on the eye hides the number without asking the server", async () => {
    const { tree, mock } = await openReveal()
    fireEvent.press(tree.getByTestId("visa-card-eye"))
    await flush()
    revealGone(tree)
    expect(resultCalls(mock)).toBe(1)
    expect(tree.getByTestId("visa-card-eye").props.accessibilityLabel).toBe(
      LL.VisaCard.showNumber(),
    )
  })

  it("hides the number at 60 seconds by its own timer", async () => {
    const { tree } = await openReveal()
    // The page loaded, so the 15 second load timeout is out of the way.
    await act(async () => {
      tree.getByTestId("webview").props.onLoadEnd({ nativeEvent: {} })
    })
    await advance(REVEAL_SECONDS * 1000 - 100)
    expect(tree.getByTestId("webview")).toBeTruthy()
    await advance(100)
    revealGone(tree)
  })

  it("hides the number when the app leaves the foreground", async () => {
    const { tree } = await openReveal()
    await emitAppState("background")
    revealGone(tree)
  })

  it("hides the number and says so when the provider's page fails", async () => {
    const { tree } = await openReveal()
    await act(async () => {
      tree.getByTestId("webview").props.onError({ nativeEvent: {} })
    })
    revealGone(tree)
    expect(mockToastShow).toHaveBeenCalledWith({
      type: "error",
      message: LL.VisaCard.errorUnavailable(),
    })
  })

  it("disables the eye while the reveal is in flight and sends one request", async () => {
    const mock = countedReveal()
    const tree = renderScreen([stateQuery(() => activeState()), mock])
    await flush()
    const press = handlerOf(tree, "visa-card-eye")
    act(() => {
      press()
      press()
    })
    expect(tree.getByTestId("visa-card-eye").props.accessibilityState?.disabled).toBe(
      true,
    )
    await flush()
    expect(resultCalls(mock)).toBe(1)
    expect(tree.getByTestId("webview")).toBeTruthy()
  })

  /** Presses the eye and leaves the reveal request unanswered. */
  const pressRevealInFlight = async () => {
    const mock = countedReveal()
    const tree = renderScreen([stateQuery(() => activeState()), mock])
    await flush()
    fireEvent.press(tree.getByTestId("visa-card-eye"))
    expect(resultCalls(mock)).toBe(0)
    return { tree, mock }
  }

  it("drops a link that lands after the app went to the background", async () => {
    const { tree, mock } = await pressRevealInFlight()
    await emitAppState("background")
    await flush()
    expect(resultCalls(mock)).toBe(1)
    revealGone(tree)
    await emitAppState("active")
    await flush()
    revealGone(tree)
    expect(tree.getByTestId("visa-card-eye").props.accessibilityLabel).toBe(
      LL.VisaCard.showNumber(),
    )
  })

  it("drops a link when the app left and came back before it landed", async () => {
    const { tree, mock } = await pressRevealInFlight()
    await emitAppState("background")
    await emitAppState("active")
    await flush()
    expect(resultCalls(mock)).toBe(1)
    revealGone(tree)
  })

  it("drops a link that lands after the screen lost focus", async () => {
    const { tree, mock } = await pressRevealInFlight()
    act(() => mockSetFocused?.(false))
    await flush()
    expect(resultCalls(mock)).toBe(1)
    revealGone(tree)
    act(() => mockSetFocused?.(true))
    await flush()
    revealGone(tree)
  })

  it("a hide during the reveal request wins over the link", async () => {
    const { tree, mock } = await pressRevealInFlight()
    act(() => {
      tree.UNSAFE_getByType(VisaCardView).props.onHideNumber()
    })
    await flush()
    expect(resultCalls(mock)).toBe(1)
    revealGone(tree)
  })

  it("gives up a page that has not loaded in 15 seconds, and says so", async () => {
    const { tree } = await openReveal()
    expect(tree.getByTestId("webview")).toBeTruthy()
    await advance(REVEAL_LOAD_TIMEOUT_MS)
    revealGone(tree)
    expect(mockToastShow).toHaveBeenCalledWith({
      type: "error",
      message: LL.VisaCard.errorUnavailable(),
    })
  })

  it("keeps a page that loaded in time past the load timeout", async () => {
    const { tree } = await openReveal()
    await act(async () => {
      tree.getByTestId("webview").props.onLoad({ nativeEvent: {} })
      tree.getByTestId("webview").props.onLoadEnd({ nativeEvent: {} })
    })
    await advance(REVEAL_LOAD_TIMEOUT_MS + 1000)
    expect(tree.getByTestId("webview")).toBeTruthy()
    expect(mockToastShow).not.toHaveBeenCalled()
  })

  it("says what the eye does and hides the masked details from screen readers", async () => {
    const { tree } = await openReveal()
    const eye = tree.getByTestId("visa-card-eye")
    expect(eye.props.accessibilityLabel).toBe(LL.VisaCard.hideNumber())
    expect(eye.props.accessibilityState?.selected).toBe(true)
    for (const id of ["visa-card-masked-number", "visa-card-expiry"]) {
      const masked = tree.getByTestId(id)
      expect(masked.props.accessibilityElementsHidden).toBe(true)
      expect(masked.props.importantForAccessibility).toBe("no-hide-descendants")
    }

    fireEvent.press(eye)
    await flush()
    revealGone(tree)
    const shown = tree.getByTestId("visa-card-eye")
    expect(shown.props.accessibilityLabel).toBe(LL.VisaCard.showNumber())
    expect(shown.props.accessibilityState?.selected).toBe(false)
    for (const id of ["visa-card-masked-number", "visa-card-expiry"]) {
      const masked = tree.getByTestId(id)
      expect(masked.props.accessibilityElementsHidden).toBe(false)
      expect(masked.props.importantForAccessibility).toBe("auto")
    }
  })

  it("hides the number and says so when the page's renderer is gone", async () => {
    const { tree } = await openReveal()
    let handled: unknown
    await act(async () => {
      handled = tree
        .getByTestId("webview")
        .props.onRenderProcessGone({ nativeEvent: { didCrash: true } })
    })
    expect(handled).toBe(true)
    revealGone(tree)
    expect(mockToastShow).toHaveBeenCalledWith({
      type: "error",
      message: LL.VisaCard.errorUnavailable(),
    })
  })

  it("hides the number when iOS ends the page's content process", async () => {
    const { tree } = await openReveal()
    await act(async () => {
      tree.getByTestId("webview").props.onContentProcessDidTerminate({ nativeEvent: {} })
    })
    revealGone(tree)
    expect(mockToastShow).toHaveBeenCalledWith({
      type: "error",
      message: LL.VisaCard.errorUnavailable(),
    })
  })

  it("Support opens the contact modal", async () => {
    const tree = renderScreen([stateQuery(() => state("IDENTITY_REJECTED"))])
    await flush()

    expect(tree.getByTestId("contact-modal").props.isVisible).toBe(false)
    fireEvent.press(tree.getByTestId("visa-card-support"))
    expect(tree.getByTestId("contact-modal").props.isVisible).toBe(true)
  })

  it("the purchases arrow and the purchases header open the whole history", async () => {
    const tree = renderScreen([stateQuery(() => activeState(1000))])
    await flush()

    const recent = within(tree.getByTestId("visa-card-recent"))
    fireEvent.press(recent.getByTestId("activity-see-all"))
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenLastCalledWith("VisaCardHistory")

    fireEvent.press(recent.getByTestId("activity-header"))
    expect(mockNavigate).toHaveBeenCalledTimes(2)
    expect(mockNavigate).toHaveBeenLastCalledWith("VisaCardHistory")
  })

  it("a failed state query offers Try again, which loads the card", async () => {
    const failed: MockedResponse = {
      request: { query: VisaCardStateDocument },
      error: new Error("down"),
    }
    const query = stateQuery(() => activeState())
    const tree = renderScreen([failed, query])
    await flush()

    expect(tree.getByTestId("visa-card-error")).toBeTruthy()
    expect(tree.getByText(LL.VisaCard.errorUnavailable())).toBeTruthy()
    fireEvent.press(tree.getByTestId("visa-card-retry"))
    await flush()

    expect(tree.queryByTestId("visa-card-error")).toBeNull()
    expect(tree.getByTestId("visa-card-view")).toBeTruthy()
  })
})

describe("Link mutations", () => {
  it("keep the reveal URL out of the hook's result state", async () => {
    const hook = renderHook(() => useVisaCardReveal(), {
      wrapper: wrapper([revealMock([], "https://reveal.example.com/card?t=1")]),
    })
    let url: string | null | undefined
    await act(async () => {
      const pending = hook.result.current[0]()
      jest.advanceTimersByTime(1)
      url = (await pending).data?.virtualCardReveal.url
    })

    expect(url).toBe("https://reveal.example.com/card?t=1")
    expect(hook.result.current[1].data).toBeUndefined()
    hook.unmount()
  })
})

describe("WebSheet navigation", () => {
  const origin = "https://reveal.example.com"
  const top = (url: string) => ({ url, isTopFrame: true })

  it("reads only https origins", () => {
    expect(httpsOrigin("https://Reveal.Example.com/a?b=1")).toBe(origin)
    expect(httpsOrigin("https://reveal.example.com:8443")).toBe(
      "https://reveal.example.com:8443",
    )
    expect(httpsOrigin("http://reveal.example.com/")).toBeUndefined()
    expect(httpsOrigin("data:text/html,hi")).toBeUndefined()
    expect(httpsOrigin("https://reveal.example.com@evil.example/")).toBeUndefined()
    expect(httpsOrigin("file:///etc/hosts")).toBeUndefined()
  })

  it("keeps a reveal on the origin the server returned", () => {
    expect(allowNavigation("reveal", origin, top(`${origin}/card`))).toBe(true)
    expect(allowNavigation("reveal", origin, top("https://evil.example/"))).toBe(false)
    expect(
      allowNavigation("reveal", origin, top("https://reveal.example.com.evil.example/")),
    ).toBe(false)
    expect(allowNavigation("reveal", origin, top("http://reveal.example.com/"))).toBe(
      false,
    )
    expect(allowNavigation("reveal", origin, top("data:text/html,hi"))).toBe(false)
    expect(allowNavigation("reveal", origin, top("about:blank"))).toBe(false)
    expect(
      allowNavigation("reveal", origin, {
        url: "https://vault.example/frame",
        isTopFrame: false,
      }),
    ).toBe(true)
    expect(
      allowNavigation("reveal", origin, {
        url: "http://vault.example/frame",
        isTopFrame: false,
      }),
    ).toBe(false)
  })

  it("lets an identity check follow https hosts, never anything else", () => {
    expect(allowNavigation("identity", origin, top("https://verify.example/step"))).toBe(
      true,
    )
    expect(allowNavigation("identity", origin, top("http://verify.example/step"))).toBe(
      false,
    )
    expect(allowNavigation("identity", origin, top("data:text/html,hi"))).toBe(false)
  })

  it("closes at once and loads nothing for a URL that is not https", () => {
    const onClose = jest.fn()
    const tree = render(
      themed(<WebSheet url="http://example.com/hosted" onClose={onClose} />),
    )
    expect(tree.queryByTestId("webview")).toBeNull()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("the card face loads nothing for a link that is not https", () => {
    const onFail = jest.fn()
    const tree = render(
      themed(
        <RevealFace
          url="http://example.com/hosted"
          onShown={jest.fn()}
          onFail={onFail}
        />,
      ),
    )
    expect(tree.queryByTestId("webview")).toBeNull()
    expect(onFail).toHaveBeenCalledTimes(1)
  })
})

describe("The card face host", () => {
  const top = (url: string) => ({ url, isTopFrame: true })

  it("keeps the page on the link's origin, transparent, private and untouched", () => {
    const tree = render(
      themed(
        <RevealFace
          url="https://example.com/hosted"
          onShown={jest.fn()}
          onFail={jest.fn()}
        />,
      ),
    )
    const webview = tree.getByTestId("webview")
    expect(webview.props.cacheEnabled).toBe(false)
    expect(webview.props.incognito).toBe(true)
    expect(webview.props.setSupportMultipleWindows).toBe(false)
    expect(webview.props.allowFileAccess).toBe(false)
    expect(webview.props.allowFileAccessFromFileURLs).toBe(false)
    expect(webview.props.allowUniversalAccessFromFileURLs).toBe(false)
    expect(webview.props.textZoom).toBe(100)
    // Nothing goes into the page and nothing comes out of it.
    expect(webview.props.injectedJavaScript).toBeUndefined()
    expect(webview.props.injectedJavaScriptBeforeContentLoaded).toBeUndefined()
    expect(webview.props.onMessage).toBeUndefined()
    expect(StyleSheet.flatten(webview.props.style).backgroundColor).toBe("transparent")
    // Everything passes the library's list so nothing reaches the system
    // browser; onShouldStartLoadWithRequest decides, and refuses off-origin.
    expect(webview.props.originWhitelist).toEqual(["*"])
    const gate = webview.props.onShouldStartLoadWithRequest
    expect(gate(top("https://example.com/next"))).toBe(true)
    expect(gate(top("https://evil.example/"))).toBe(false)
    expect(gate(top("http://example.com/next"))).toBe(false)
    expect(gate(top("data:text/html,hi"))).toBe(false)
    expect(gate({ url: "http://vault.example/frame", isTopFrame: false })).toBe(false)
  })
})

describe("WebSheet", () => {
  it("keeps an identity check open on background and after 120 seconds", async () => {
    const onClose = jest.fn()
    const tree = render(
      themed(<WebSheet url="https://example.com/hosted" onClose={onClose} />),
    )

    await emitAppState("background")
    await advance(120_000)
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.press(tree.getByTestId("visa-card-sheet-close"))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
