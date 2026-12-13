// The recent activity card: a name or what happened, the time, the signed
// amount, and a way to every payment.
import React from "react"
import moment from "moment"
import { createTheme, ThemeProvider } from "@rneui/themed"
import {
  act,
  fireEvent,
  isHiddenFromAccessibility,
  render,
  screen,
} from "@testing-library/react-native"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { ReactTestInstance } from "react-test-renderer"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import {
  activityTime,
  HomeActivity,
  homeActivityMemory,
} from "../../../app/screens/home-screen/home-activity"
import { ActivityFrame } from "../../../app/screens/home-screen/activity-panel"
import { resetHomeActivity } from "../../../app/screens/home-screen/activity-memory"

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
jest.mock("@app/hooks/use-reduce-motion", () => ({ useReduceMotion: () => false }))
jest.mock("react-native-reanimated", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mock = require("react-native-reanimated/mock")
  return { ...mock, withTiming: jest.fn(mock.withTiming) }
})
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

/** Opens the panel; with instant motion the open has settled when this returns. */
const openPanel = () => fireEvent.press(screen.getByTestId("home-activity-toggle"))
const expanded = () =>
  screen.getByTestId("home-activity-toggle").props.accessibilityState?.expanded
const all = { includeHiddenElements: true }
/** Calls a pressable's own handler, past any pointerEvents the views carry. */
const pressHandler = (element: ReactTestInstance) => {
  let node: ReactTestInstance | null = element
  while (node && typeof node.props.onPress !== "function") node = node.parent
  if (!node) throw new Error("no press handler")
  const handler = node.props.onPress
  act(() => handler())
}

beforeEach(() => {
  jest.clearAllMocks()
  homeActivityMemory.open = false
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
    expect(screen.getByText("received from @tanya")).toBeTruthy()
    expect(screen.getByText("+$2000.00")).toBeTruthy()
    expect(screen.getByText(LL.HomeScreen.sent())).toBeTruthy()
    expect(screen.getByText("−$650.00")).toBeTruthy()
    expect(screen.getByText("26/11")).toBeTruthy()
  })

  it("says Sent to @username for the sending side of a Flash transfer", () => {
    mockTransactions = [
      ibex({
        id: "out",
        direction: "SEND",
        settlementAmount: -500,
        settlementVia: {
          __typename: "SettlementViaIntraLedger",
          counterPartyUsername: "bola",
        },
        initiationVia: {
          __typename: "InitiationViaIntraLedger",
          counterPartyUsername: null,
        },
      }),
    ]
    show()
    expect(screen.getByText("sent to @bola")).toBeTruthy()
  })

  it("reads the receiving side from initiation when settlement has no username", () => {
    mockTransactions = [
      ibex({
        settlementVia: {
          __typename: "SettlementViaIntraLedger",
          counterPartyUsername: null,
        },
        initiationVia: {
          __typename: "InitiationViaIntraLedger",
          counterPartyUsername: "ada",
        },
      }),
    ]
    show()
    expect(screen.getByText("received from @ada")).toBeTruthy()
  })

  const lightningCases = [
    ["SEND", -500, "sent to @bola"],
    ["RECEIVE", 500, "received from @ada"],
  ] as const
  lightningCases.forEach(([direction, settlementAmount, title]) => {
    it(`names the Flash user on a ${direction} Lightning row`, () => {
      mockTransactions = [
        ibex({
          direction,
          settlementAmount,
          memo: "rent",
          flashCounterpartyUsername: direction === "SEND" ? "bola" : "ada",
          settlementVia: { __typename: "SettlementViaLn", paymentSecret: null },
          initiationVia: { __typename: "InitiationViaLn", paymentHash: "h" },
        }),
      ]
      show()
      expect(screen.getByText(title)).toBeTruthy()
    })
  })

  it("does not name anyone from a memo on a Lightning row", () => {
    mockTransactions = [
      ibex({
        memo: "paid @mallory",
        settlementVia: { __typename: "SettlementViaLn", paymentSecret: null },
        initiationVia: { __typename: "InitiationViaLn", paymentHash: "h" },
      }),
    ]
    show()
    expect(screen.queryByText(/received from|sent to/)).toBeNull()
    expect(screen.getByText("paid @mallory")).toBeTruthy()
  })

  it("falls back to the memo, then Sent/Received, when no username is typed", () => {
    const noName = {
      settlementVia: { __typename: "SettlementViaIntraLedger" },
      initiationVia: {
        __typename: "InitiationViaIntraLedger",
        counterPartyUsername: "",
      },
    }
    mockTransactions = [
      ibex({ id: "a", memo: "Rent", ...noName }),
      ibex({ id: "b", direction: "SEND", settlementAmount: -1, ...noName }),
      ibex({ id: "c", ...noName }),
    ]
    show()
    expect(screen.getByText("Rent")).toBeTruthy()
    expect(screen.getByText(LL.HomeScreen.sent())).toBeTruthy()
    expect(screen.getByText(LL.HomeScreen.received())).toBeTruthy()
    expect(screen.queryByText(/@/)).toBeNull()
  })

  it("never shows a username on Lightning or on-chain rows", () => {
    mockTransactions = [
      ibex({
        id: "ln",
        direction: "SEND",
        settlementAmount: -1,
        memo: "Coffee",
        settlementVia: { __typename: "SettlementViaLn", counterPartyUsername: "x" },
        initiationVia: { __typename: "InitiationViaLn", paymentHash: "h" },
      }),
      ibex({
        id: "oc",
        settlementVia: { __typename: "SettlementViaOnChain", transactionHash: "t" },
        initiationVia: { __typename: "InitiationViaOnChain", address: "bc1" },
      }),
    ]
    show()
    expect(screen.getByText("Coffee")).toBeTruthy()
    expect(screen.getByText(LL.HomeScreen.received())).toBeTruthy()
    expect(screen.queryByText(/@/)).toBeNull()
  })

  it("says a payment on its way is pending", () => {
    mockTransactions = [ibex({ status: "PENDING" })]
    show()
    expect(screen.getByText(LL.HomeScreen.pending())).toBeTruthy()
  })

  it("opens a payment, and every payment from the link, once open", () => {
    show()
    openPanel()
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
    expect(screen.getByText("received from @tanya")).toBeTruthy()
  })
})

describe("the recent activity panel", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const reanimated = require("react-native-reanimated")
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const instant = jest.requireActual("react-native-reanimated/mock").withTiming
  /** Motions still running: where each is going and its end callback. */
  const held: Array<{ to: number; end: (done: boolean) => void }> = []
  const holdMotion = () =>
    reanimated.withTiming.mockImplementation(
      (value: number, _config: unknown, end?: (done: boolean) => void) => {
        if (end) held.push({ to: value, end })
        return value
      },
    )
  /** Ends every running motion: the last one finishes, any it replaced was cut. */
  const settle = () =>
    act(() => {
      const running = held.splice(0)
      running.forEach(({ end }, index) => end(index === running.length - 1))
    })
  afterEach(() => {
    reanimated.withTiming.mockImplementation(instant)
    held.splice(0)
  })

  const row = () => screen.getByTestId("home-activity-tx1", all)
  const seeAll = () => screen.getByTestId("activity-see-all", all)

  it("starts closed, as a bar with the words and the toggle", () => {
    show()
    expect(screen.getByTestId("home-activity")).toBeTruthy()
    expect(screen.getByTestId("home-activity-toggle")).toBeTruthy()
    expect(expanded()).toBe(false)
    expect(isHiddenFromAccessibility(row())).toBe(true)
    expect(isHiddenFromAccessibility(seeAll())).toBe(true)
  })

  it("opens on a tap and closes on a tap", () => {
    show()
    openPanel()
    expect(expanded()).toBe(true)
    expect(isHiddenFromAccessibility(row())).toBe(false)
    fireEvent.press(screen.getByTestId("home-activity-toggle"))
    expect(expanded()).toBe(false)
    expect(isHiddenFromAccessibility(row())).toBe(true)
  })

  it("keeps the state the user left it in when Home is left and shown again", () => {
    const first = show()
    openPanel()
    first.unmount()
    const second = show()
    expect(expanded()).toBe(true)
    fireEvent.press(screen.getByTestId("home-activity-toggle"))
    second.unmount()
    show()
    expect(expanded()).toBe(false)
  })

  it("takes no row or link press while closed", () => {
    show()
    pressHandler(row())
    pressHandler(seeAll())
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("takes no row or link press while opening, closing or closed again", () => {
    holdMotion()
    show()
    openPanel()
    pressHandler(row())
    expect(mockNavigate).not.toHaveBeenCalled()
    settle()
    fireEvent.press(screen.getByTestId("home-activity-toggle"))
    pressHandler(row())
    pressHandler(seeAll())
    expect(mockNavigate).not.toHaveBeenCalled()
    settle()
    pressHandler(row())
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("an open cut short by a close never makes the rows pressable", () => {
    holdMotion()
    show()
    openPanel()
    fireEvent.press(screen.getByTestId("home-activity-toggle"))
    // The open's end arrives after the close was asked for.
    act(() => held[0].end(true))
    pressHandler(row())
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(expanded()).toBe(false)
  })

  it("two taps in one act leave it closed and consistent", () => {
    show()
    const toggle = screen.getByTestId("home-activity-toggle")
    act(() => {
      fireEvent.press(toggle)
      fireEvent.press(toggle)
    })
    expect(expanded()).toBe(false)
    expect(homeActivityMemory.open).toBe(false)
    expect(isHiddenFromAccessibility(row())).toBe(true)
    pressHandler(row())
    expect(mockNavigate).not.toHaveBeenCalled()
    openPanel()
    expect(expanded()).toBe(true)
    pressHandler(row())
    expect(mockNavigate).toHaveBeenCalledTimes(1)
  })

  it("renders once more in its settled state when a motion ends finished, and not when it is interrupted (ENG-936)", () => {
    holdMotion()
    show()
    /** The plain height style: null until the motion settles, set once it has. It shows the settled render happened, not the height on screen. */
    const rest = () => {
      const style = screen.getByTestId("home-activity-clip", all).props.style
      return style[1] as { height: number } | null
    }
    const toggle = () => screen.getByTestId("home-activity-toggle")
    const closed = rest()?.height
    expect(closed).toBeGreaterThan(0)

    fireEvent.press(toggle())
    expect(rest()).toBeNull()
    settle()
    const open = rest()?.height
    expect(open).toBeGreaterThan(closed as number)

    fireEvent.press(toggle())
    expect(rest()).toBeNull()
    settle()
    expect(rest()?.height).toBe(closed)

    // Fast taps: an open cut by a close never settles it; the close does.
    fireEvent.press(toggle())
    fireEvent.press(toggle())
    act(() => held[0].end(false))
    expect(rest()).toBeNull()
    act(() => held[1].end(true))
    expect(rest()?.height).toBe(closed)
    expect(expanded()).toBe(false)
  })

  it("calls today's handlers for a row and the link when open", () => {
    show()
    openPanel()
    pressHandler(row())
    expect(mockNavigate).toHaveBeenCalledWith("transactionDetail", {
      tx: expect.objectContaining({ id: "tx1" }),
    })
    pressHandler(seeAll())
    expect(mockNavigate).toHaveBeenLastCalledWith("USDTransactionHistory")
  })

  it("is not drawn when there is nothing to show, as before", () => {
    mockTransactions = []
    show()
    expect(screen.queryByTestId("home-activity", all)).toBeNull()
    expect(screen.queryByTestId("home-activity-toggle", all)).toBeNull()
  })
})

describe("fitActivityRows", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { fitActivityRows } = require("../../../app/screens/home-screen/activity-panel")
  const fixed = 110

  it("shows every row when the room is not known yet", () => {
    expect(fitActivityRows({ heights: [56, 56, 56], fixed })).toBe(3)
  })

  it("shows only the whole rows that fit below the Send row, possibly none", () => {
    expect(fitActivityRows({ heights: [56, 56, 56], room: 230, fixed })).toBe(2)
    expect(fitActivityRows({ heights: [56, 56, 56], room: 300, fixed })).toBe(3)
    expect(fitActivityRows({ heights: [56, 56, 56], room: 140, fixed })).toBe(0)
    expect(fitActivityRows({ heights: [56, 56, 56], room: -80, fixed })).toBe(0)
  })
})

describe("Home's frame and the docked panel", () => {
  const mockPrompt = jest.fn()
  // The actions end 376 points down the page: an 8-point top, the 288-point
  // card, a 16-point gap, the 64-point row.
  const ACTIONS = { x: 16, y: 312, width: 361, height: 64 }
  const layout = (testID: string, box: object) =>
    fireEvent(screen.getByTestId(testID), "layout", { nativeEvent: { layout: box } })
  /** Draws the frame and lays it out with this much room for the panel. */
  const frame = (room: number) => {
    render(
      <ThemeProvider theme={createTheme({ mode: "light" })}>
        <ActivityFrame
          hero={<View testID="hero" />}
          actions={<View testID="actions" />}
          memory={homeActivityMemory}
          activity={(dock) => (
            <HomeActivity
              loadingAuthed={false}
              transactionsEdges={[]}
              refreshTriggered={false}
              {...dock}
            />
          )}
        >
          <Pressable testID="prompt" onPress={mockPrompt} accessibilityRole="button" />
        </ActivityFrame>
      </ThemeProvider>,
    )
    // The frame height that leaves `room` between the actions and the dock.
    layout("home-frame", { x: 0, y: 0, width: 393, height: 376 + 24 + room })
    layout("home-frame-actions", ACTIONS)
  }
  const exposed = (id: string) =>
    !isHiddenFromAccessibility(screen.getByTestId(`home-activity-${id}`, all))
  const below = () => screen.getByTestId("home-frame-below")
  const three = () => {
    mockTransactions = [
      ...mockTransactions,
      ibex({ id: "tx3", createdAt: moment("2026-11-20T10:00:00").unix() }),
    ]
  }

  beforeEach(() => mockPrompt.mockClear())

  it("opens to 3 rows when the room below the actions holds 3", () => {
    three()
    frame(300)
    openPanel()
    expect(expanded()).toBe(true)
    expect(["tx1", "tx2", "tx3"].map(exposed)).toEqual([true, true, true])
  })

  it("opens to 1 row when the room holds only 1, the rest behind the link", () => {
    three()
    frame(200)
    openPanel()
    expect(["tx1", "tx2", "tx3"].map(exposed)).toEqual([true, false, false])
    pressHandler(screen.getByTestId("home-activity-tx2", all))
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("never opens when no row fits: the bar opens every payment, as the link does", () => {
    frame(150)
    const bar = screen.getByTestId("home-activity-toggle")
    expect(bar.props.accessibilityState?.expanded).toBeUndefined()
    fireEvent.press(bar)
    expect(mockNavigate).toHaveBeenCalledWith("USDTransactionHistory")
    expect(homeActivityMemory.open).toBe(false)
    expect(isHiddenFromAccessibility(screen.getByTestId("home-activity-tx1", all))).toBe(
      true,
    )
  })

  it("never opens in landscape, where the actions reach past the dock", () => {
    frame(-200)
    fireEvent.press(screen.getByTestId("home-activity-toggle"))
    expect(mockNavigate).toHaveBeenCalledWith("USDTransactionHistory")
    expect(homeActivityMemory.open).toBe(false)
  })

  it("an open panel closes when the room for every row goes, as on a turn to landscape", () => {
    frame(300)
    openPanel()
    expect(expanded()).toBe(true)
    layout("home-frame", { x: 0, y: 0, width: 800, height: 360 })
    expect(expanded()).toBeUndefined()
    expect(homeActivityMemory.open).toBe(false)
    expect(below().props.pointerEvents).toBe("box-none")
  })

  it("fades the prompt below the actions while open: no touch, no screen reader", () => {
    frame(300)
    expect(below().props.onStartShouldSetResponderCapture()).toBe(false)
    fireEvent.press(screen.getByTestId("prompt"))
    expect(mockPrompt).toHaveBeenCalledTimes(1)
    openPanel()
    expect(below().props.onStartShouldSetResponderCapture()).toBe(true)
    expect(below().props.pointerEvents).toBe("none")
    expect(isHiddenFromAccessibility(screen.getByTestId("prompt", all))).toBe(true)
    fireEvent.press(screen.getByTestId("prompt"))
    expect(mockPrompt).toHaveBeenCalledTimes(1)
    fireEvent.press(screen.getByTestId("home-activity-toggle"))
    expect(below().props.onStartShouldSetResponderCapture()).toBe(false)
    expect(isHiddenFromAccessibility(screen.getByTestId("prompt"))).toBe(false)
    fireEvent.press(screen.getByTestId("prompt"))
    expect(mockPrompt).toHaveBeenCalledTimes(2)
  })

  it("keeps the closed bar off the actions on a short page: the gap under it shrinks first, then the gap above", () => {
    // 360 x 640 with 3-button navigation: 60 points between the actions and the frame bottom.
    render(
      <ThemeProvider theme={createTheme({ mode: "light" })}>
        <ActivityFrame
          hero={<View testID="hero" />}
          actions={<View testID="actions" />}
          memory={homeActivityMemory}
          activity={(dock) => (
            <HomeActivity
              loadingAuthed={false}
              transactionsEdges={[]}
              refreshTriggered={false}
              {...dock}
            />
          )}
        />
      </ThemeProvider>,
    )
    const settle = (space: number) => {
      layout("home-frame", { x: 0, y: 0, width: 360, height: 376 + space })
      layout("home-frame-actions", ACTIONS)
    }
    const dockBottom = () =>
      StyleSheet.flatten(screen.getByTestId("home-frame-dock").props.style).bottom
    const padding = () =>
      screen.UNSAFE_getByType(ScrollView).props.contentContainerStyle.paddingBottom
    settle(60)
    // 56 bar + 4 under + 0 above = 60: the bar's top meets the actions' bottom.
    expect(dockBottom()).toBe(4)
    expect(padding()).toBe(60)
    settle(72)
    expect(dockBottom()).toBe(4)
    expect(padding()).toBe(72)
    settle(200)
    expect(dockBottom()).toBe(12)
    expect(padding()).toBe(80)
  })

  it("follows a reset of the remembered state while Home stays mounted, as on sign out", () => {
    frame(300)
    openPanel()
    expect(expanded()).toBe(true)
    act(() => resetHomeActivity())
    expect(expanded()).toBe(false)
    expect(below().props.onStartShouldSetResponderCapture()).toBe(false)
    expect(below().props.pointerEvents).toBe("box-none")
    expect(isHiddenFromAccessibility(screen.getByTestId("home-activity-tx1", all))).toBe(
      true,
    )
    pressHandler(screen.getByTestId("home-activity-tx1", all))
    expect(mockNavigate).not.toHaveBeenCalled()
    openPanel()
    expect(expanded()).toBe(true)
  })

  it("draws a panel remounted under a remembered open state as open, ready at once", () => {
    homeActivityMemory.open = true
    frame(300)
    expect(expanded()).toBe(true)
    pressHandler(screen.getByTestId("home-activity-tx1", all))
    expect(mockNavigate).toHaveBeenCalledTimes(1)
  })

  it("reserves the closed bar's place only while a panel is drawn", () => {
    frame(300)
    const padding = () =>
      screen.UNSAFE_getByType(ScrollView).props.contentContainerStyle.paddingBottom
    expect(padding()).toBe(56 + 12 + 12)
    screen.unmount()
    mockTransactions = []
    frame(300)
    expect(screen.queryByTestId("home-activity-toggle")).toBeNull()
    expect(padding()).toBe(16)
    expect(below().props.onStartShouldSetResponderCapture()).toBe(false)
  })
})
