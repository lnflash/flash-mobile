/**
 * The Visa card's wiring: Home's More sheet reaches it only when all three
 * switches agree, and every button on the screen talks to the server. The
 * screen walks start to card in one render, polls only while the server says
 * it is still working, and keeps itself current by focus, foreground return,
 * webhook messages and timed refetches.
 */
import React from "react"
import { AppState, AppStateStatus, Linking } from "react-native"
import { MockedProvider, MockedResponse } from "@apollo/client/testing"
import { createTheme, ThemeProvider } from "@rneui/themed"
import {
  act,
  fireEvent,
  render,
  renderHook,
  RenderAPI,
} from "@testing-library/react-native"

import {
  VisaCardGlobalsDocument,
  VisaCardIssueDocument,
  VisaCardRevealDocument,
  VisaCardStartDocument,
  VisaCardStateDocument,
  VisaCardTestAddMoneyDocument,
  VisaCardTestPurchaseDocument,
} from "@app/graphql/generated"
import { useVisaCardEnabled } from "@app/hooks/use-visa-card-enabled"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { MoreSheet } from "@app/screens/home-screen/more-sheet"
import { VisaCardScreen } from "@app/screens/visa-card-screen/visa-card-screen"
import { WebSheet } from "@app/screens/visa-card-screen/web-sheet"
import { toastShow } from "@app/utils/toast"

loadLocale("en")
const LL = i18nObject("en")
const mockToastShow = toastShow as jest.Mock

let mockVirtualCardEnabled = true
let mockInstanceId = "Local"
let mockMessageListener: ((message: { data?: { type?: string } }) => void) | undefined
const mockOnMessage = jest.fn(
  (listener: (message: { data?: { type?: string } }) => void) => {
    mockMessageListener = listener
    return jest.fn()
  },
)
const mockNavigate = jest.fn()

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
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: mockInstanceId } } }),
}))
jest.mock("@react-navigation/native", () => {
  const actual = jest.requireActual("@react-navigation/native")
  const react = jest.requireActual("react")
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      react.useEffect(callback, [callback])
    },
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
  result: {
    data: { globals: { __typename: "Globals", virtualCardEnabled: enabled } },
  },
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

const beginStart = (tree: RenderAPI) => {
  fireEvent.changeText(tree.getByTestId("visa-card-name"), "Ada Lovelace")
  fireEvent.press(tree.getByTestId("visa-card-terms-tick"))
  fireEvent.press(tree.getByTestId("visa-card-get"))
}

let appStateHandlers: Array<(nextState: AppStateStatus) => void> = []

const emitAppState = async (nextState: AppStateStatus) => {
  await act(async () => {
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

describe("More sheet", () => {
  const renderSheet = (mocks: MockedResponse[]) =>
    render(
      themed(
        <MockedProvider mocks={mocks}>
          <MoreSheet isVisible onClose={jest.fn()} items={[]} />
        </MockedProvider>,
      ),
    )

  it("hides the Visa tile when the switches are off", async () => {
    mockVirtualCardEnabled = false
    const tree = renderSheet([globalsMock(true)])
    await flush()
    expect(tree.queryByTestId("home-more-visa-card")).toBeNull()
  })

  it("shows the Visa tile and opens the screen when the switches are on", async () => {
    const tree = renderSheet([globalsMock(true)])
    await flush()
    const tile = tree.getByTestId("home-more-visa-card")
    expect(tile).toBeTruthy()
    fireEvent.press(tile)
    expect(mockNavigate).toHaveBeenCalledWith("VisaCard")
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
})

describe("WebSheet", () => {
  const renderSheet = (mode: "reveal" | "identity", onClose: jest.Mock) =>
    render(
      themed(<WebSheet url="https://example.com/hosted" mode={mode} onClose={onClose} />),
    )

  it("closes a reveal on background, after 60 seconds and on the close button", async () => {
    const onClose = jest.fn()
    const tree = renderSheet("reveal", onClose)

    const webview = tree.getByTestId("webview")
    expect(webview.props.cacheEnabled).toBe(false)
    expect(webview.props.incognito).toBe(true)
    expect(webview.props.javaScriptEnabled).toBe(true)
    expect(webview.props.setSupportMultipleWindows).toBe(false)
    expect(webview.props.originWhitelist).toEqual(["https://*", "data:*"])

    await emitAppState("background")
    expect(onClose).toHaveBeenCalledTimes(1)

    await advance(60_000)
    expect(onClose).toHaveBeenCalledTimes(2)

    fireEvent.press(tree.getByTestId("visa-card-sheet-close"))
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it("keeps an identity check open on background and after 120 seconds", async () => {
    const onClose = jest.fn()
    const tree = renderSheet("identity", onClose)

    await emitAppState("background")
    await advance(120_000)
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.press(tree.getByTestId("visa-card-sheet-close"))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
