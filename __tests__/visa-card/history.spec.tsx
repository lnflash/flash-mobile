/**
 * The Visa card's purchase history: the first page newest first, older pages
 * by cursor while the server has one, no repeated rows, a Try again that
 * recovers, an empty state, and each row's state in words and colour.
 */
import React from "react"
import { StyleSheet, Text } from "react-native"
import { MockedProvider, MockedResponse } from "@apollo/client/testing"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, RenderAPI, within } from "@testing-library/react-native"

import { VisaCardPurchasesDocument } from "@app/graphql/generated"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { VisaCardGalleryScreen } from "@app/screens/visa-card-screen/visa-card-gallery"
import {
  VisaCardHistoryScreen,
  VisaCardHistoryView,
  type VisaCardHistoryStatus,
} from "@app/screens/visa-card-screen/visa-card-history"
import type {
  VisaCardLoad,
  VisaCardViewState,
} from "@app/screens/visa-card-screen/view-model"

loadLocale("en")
const LL = i18nObject("en")

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject: i18n } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18n("en"), locale: "en" }) }
})
jest.mock("@app/components/screen", () => {
  const { View } = jest.requireActual("react-native")
  return { Screen: View }
})
jest.mock("@app/hooks/use-reduce-motion", () => ({ useReduceMotion: () => true }))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { id: "Local", name: "Flash" } },
  }),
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

const now = () => Math.floor(Date.now() / 1000)

/** A purchase as the server sends it; also shaped as the view's own row. */
type ServerPurchase = VisaCardViewState["purchases"][number] & {
  __typename: string
  currency: string
  declineReason: null
}

const purchase = (
  id: string,
  ago: number,
  overrides: Partial<ServerPurchase> = {},
): ServerPurchase => ({
  __typename: "VirtualCardPurchase",
  amountCents: 450,
  createdAt: now() - ago,
  currency: "USD",
  declineReason: null,
  id,
  isCredit: false,
  merchant: `Shop ${id}`,
  status: "SETTLED",
  ...overrides,
})

type Purchase = ReturnType<typeof purchase>

/** One page request; `after` absent asks for the newest page. */
const pageMock = (
  after: string | undefined,
  purchases: Purchase[],
  nextCursor: string | null,
): MockedResponse => ({
  request: {
    query: VisaCardPurchasesDocument,
    variables: after ? { first: 20, after } : { first: 20 },
  },
  result: jest.fn(() => ({
    data: {
      virtualCardPurchases: {
        __typename: "VirtualCardPurchasePage",
        nextCursor,
        purchases,
      },
    },
  })),
})

const calls = (mock: MockedResponse) => (mock.result as jest.Mock).mock.calls.length

const themed = (node: React.ReactNode) => (
  <ThemeProvider theme={createTheme({})}>{node}</ThemeProvider>
)

const renderHistory = (mocks: MockedResponse[]) =>
  render(
    themed(<MockedProvider mocks={mocks}>{<VisaCardHistoryScreen />}</MockedProvider>),
  )

/** One load of the card state: `ago` seconds before now, as the server sends it. */
const load = (
  id: string,
  ago: number,
  { status = "DONE", amountCents = 1000 }: Partial<VisaCardLoad> = {},
): VisaCardLoad => ({ id, amountCents, status, createdAt: now() - ago })

type ViewProps = {
  purchases: VisaCardViewState["purchases"]
  loads: ReadonlyArray<VisaCardLoad>
  hasMore?: boolean
  status?: VisaCardHistoryStatus
}

const historyView = ({
  purchases,
  loads,
  hasMore = false,
  status = "ready",
}: ViewProps) => (
  <VisaCardHistoryView
    purchases={purchases}
    loads={loads}
    last4="4242"
    status={status}
    hasMore={hasMore}
    loadingMore={false}
    moreFailed={false}
    refreshing={false}
    onEndReached={jest.fn()}
    onRefresh={jest.fn()}
    onRetry={jest.fn()}
  />
)

const renderView = (props: ViewProps) => render(themed(historyView(props)))

/** MockLink answers on a zero-delay timer: move the fake clock 1 ms per round. */
const flush = async (times = 20) => {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {
      jest.advanceTimersByTime(1)
    })
  }
}

const label = (tree: RenderAPI, index: number): string =>
  tree.getByTestId(`visa-card-history-row-${index}`).props.accessibilityLabel

const rowCount = (tree: RenderAPI) =>
  tree.queryAllByTestId(/^visa-card-history-row-/).length

const reachEnd = async (tree: RenderAPI) => {
  fireEvent(tree.getByTestId("visa-card-history-list"), "onEndReached")
  await flush()
}

beforeEach(() => {
  jest.useFakeTimers()
  // Local midday, so "now minus a few minutes" is always today and "minus a day" always yesterday.
  jest.setSystemTime(new Date(2026, 5, 15, 12, 0, 0))
  jest.clearAllMocks()
})

afterEach(() => {
  jest.useRealTimers()
})

describe("VisaCardHistoryScreen", () => {
  it("renders the first page newest first under day headings", async () => {
    const first = pageMock(
      undefined,
      [purchase("a1", 60), purchase("a2", 120), purchase("a3", 24 * 3600 + 60)],
      null,
    )
    const tree = renderHistory([first])
    expect(tree.getByTestId("visa-card-history-loading")).toBeTruthy()
    await flush()

    expect(tree.getByTestId("visa-card-history")).toBeTruthy()
    expect(rowCount(tree)).toBe(3)
    expect(label(tree, 0)).toContain("Shop a1")
    expect(label(tree, 1)).toContain("Shop a2")
    expect(label(tree, 2)).toContain("Shop a3")
    expect(tree.getByText(LL.common.today())).toBeTruthy()
    expect(tree.getByText(LL.common.yesterday())).toBeTruthy()
    expect(tree.getByText(LL.VisaCard.title())).toBeTruthy()
  })

  it("loads the next page with the cursor and appends it without repeats", async () => {
    const first = pageMock(
      undefined,
      [purchase("a1", 60), purchase("a2", 120), purchase("a3", 180)],
      "c1",
    )
    // The provider repeats a3 at the top of the older page.
    const second = pageMock(
      "c1",
      [purchase("a3", 180), purchase("a4", 240), purchase("a5", 300)],
      null,
    )
    const tree = renderHistory([first, second])
    await flush()
    expect(rowCount(tree)).toBe(3)
    expect(tree.queryByTestId("visa-card-history-end")).toBeNull()

    await reachEnd(tree)

    expect(calls(second)).toBe(1)
    expect(rowCount(tree)).toBe(5)
    ;["a1", "a2", "a3", "a4", "a5"].forEach((id, index) =>
      expect(label(tree, index)).toContain(`Shop ${id}`),
    )
    expect(tree.getAllByText("Shop a3", { exact: false })).toHaveLength(1)
    expect(tree.getByTestId("visa-card-history-end")).toBeTruthy()
  })

  it("stops asking once the server has no older page", async () => {
    const first = pageMock(undefined, [purchase("a1", 60), purchase("a2", 120)], null)
    const tree = renderHistory([first])
    await flush()

    await reachEnd(tree)
    await reachEnd(tree)

    expect(calls(first)).toBe(1)
    expect(rowCount(tree)).toBe(2)
    expect(tree.queryByTestId("visa-card-history-more")).toBeNull()
    expect(tree.queryByTestId("visa-card-history-retry-more")).toBeNull()
    expect(tree.getByTestId("visa-card-history-end")).toBeTruthy()
  })

  it("an error offers Try again, and a retry shows the purchases", async () => {
    const failed: MockedResponse = {
      request: { query: VisaCardPurchasesDocument, variables: { first: 20 } },
      error: new Error("down"),
    }
    const ok = pageMock(undefined, [purchase("a1", 60)], null)
    const tree = renderHistory([failed, ok])
    await flush()

    expect(tree.getByText(LL.VisaCard.errorUnavailable())).toBeTruthy()
    expect(rowCount(tree)).toBe(0)
    fireEvent.press(tree.getByTestId("visa-card-history-retry"))
    await flush()

    expect(calls(ok)).toBe(1)
    expect(tree.queryByTestId("visa-card-history-retry")).toBeNull()
    expect(label(tree, 0)).toContain("Shop a1")
  })

  it("an account with no purchases sees the empty state", async () => {
    const tree = renderHistory([pageMock(undefined, [], null)])
    await flush()

    expect(tree.getByTestId("visa-card-history-empty")).toBeTruthy()
    expect(tree.getByText(LL.VisaCard.noPurchases())).toBeTruthy()
    expect(tree.queryByTestId("visa-card-history-end")).toBeNull()
  })

  it("pull to refresh asks for the newest page again", async () => {
    const first = pageMock(undefined, [purchase("a1", 60)], null)
    const again = pageMock(undefined, [purchase("a0", 30), purchase("a1", 60)], null)
    const tree = renderHistory([first, again])
    await flush()
    expect(rowCount(tree)).toBe(1)

    fireEvent(tree.getByTestId("visa-card-history-list"), "onRefresh")
    await flush()

    expect(calls(again)).toBe(1)
    expect(rowCount(tree)).toBe(2)
    expect(label(tree, 0)).toContain("Shop a0")
  })

  it("shows Pending, Declined struck through, and a refund coming back", async () => {
    const tree = renderHistory([
      pageMock(
        undefined,
        [
          purchase("p", 60, { status: "PENDING" }),
          purchase("d", 120, { status: "DECLINED", amountCents: 1280 }),
          purchase("r", 180, { isCredit: true, amountCents: 500 }),
        ],
        null,
      ),
    ])
    await flush()

    expect(label(tree, 0)).toBe(`Shop p, ${LL.VisaCard.pending()}, −$4.50`)
    expect(label(tree, 1)).toBe(`Shop d, ${LL.VisaCard.declined()}, −$12.80`)
    expect(label(tree, 2)).toBe(`Shop r, ${LL.VisaCard.refund()}, +$5.00`)

    const struck = (index: number) =>
      within(tree.getByTestId(`visa-card-history-row-${index}`))
        .UNSAFE_getAllByType(Text)
        .some(
          (node) =>
            StyleSheet.flatten(node.props.style)?.textDecorationLine === "line-through",
        )
    expect(struck(1)).toBe(true)
    expect(struck(0)).toBe(false)
    expect(struck(2)).toBe(false)
  })
})

describe("VisaCardHistoryView loads", () => {
  it("places each load among the purchases by its time", () => {
    const tree = renderView({
      purchases: [purchase("a1", 60), purchase("a2", 240), purchase("a3", 600)],
      loads: [load("l1", 120), load("l2", 400, { status: "PENDING" })],
    })

    expect(rowCount(tree)).toBe(5)
    expect(label(tree, 0)).toBe(`Shop a1, −$4.50`)
    expect(label(tree, 1)).toBe(`${LL.VisaCard.loadRow()}, +$10.00`)
    expect(label(tree, 2)).toBe(`Shop a2, −$4.50`)
    expect(label(tree, 3)).toBe(
      `${LL.VisaCard.loadRow()}, ${LL.VisaCard.pending()}, +$10.00`,
    )
    expect(label(tree, 4)).toBe(`Shop a3, −$4.50`)
  })

  it("shows an older load only after the last page has arrived", () => {
    const purchases = [purchase("a1", 60), purchase("a2", 1200)]
    const loads = [load("l1", 600), load("l2", 2400)]
    const tree = renderView({ purchases, loads, hasMore: true })

    // l2 is older than the oldest purchase in hand: a purchase not yet loaded
    // could still belong below it, so it waits.
    expect(rowCount(tree)).toBe(3)
    expect(label(tree, 1)).toBe(`${LL.VisaCard.loadRow()}, +$10.00`)

    tree.rerender(themed(historyView({ purchases, loads, hasMore: false })))

    expect(rowCount(tree)).toBe(4)
    expect(label(tree, 0)).toBe(`Shop a1, −$4.50`)
    expect(label(tree, 1)).toBe(`${LL.VisaCard.loadRow()}, +$10.00`)
    expect(label(tree, 2)).toBe(`Shop a2, −$4.50`)
    expect(label(tree, 3)).toBe(`${LL.VisaCard.loadRow()}, +$10.00`)
  })

  it("says when a load went back to Cash", () => {
    const tree = renderView({
      purchases: [purchase("a1", 300)],
      loads: [load("l1", 60, { status: "RETURNED", amountCents: 1500 })],
    })

    expect(label(tree, 0)).toBe(
      `${LL.VisaCard.loadRow()}, ${LL.VisaCard.loadRowReturned()}, +$15.00`,
    )
    expect(label(tree, 1)).toBe(`Shop a1, −$4.50`)
  })

  it("strikes through a returned load's amount, as a declined purchase's is, and not a landed one", () => {
    const tree = renderView({
      purchases: [purchase("a1", 300)],
      loads: [
        load("l1", 60, { status: "RETURNED", amountCents: 1500 }),
        load("l2", 900, { amountCents: 700 }),
      ],
    })
    const decoration = (text: string) =>
      StyleSheet.flatten(tree.getByText(text).props.style)?.textDecorationLine
    expect(decoration("+$15.00")).toBe("line-through")
    expect(decoration("+$7.00")).toBeUndefined()
    expect(label(tree, 0)).toBe(
      `${LL.VisaCard.loadRow()}, ${LL.VisaCard.loadRowReturned()}, +$15.00`,
    )
  })
})

describe("VisaCardGallery history", () => {
  it("draws twelve purchases and three loads with no server", () => {
    const tree = render(themed(<VisaCardGalleryScreen />))
    fireEvent.press(tree.getByTestId("visa-gallery-history"))

    expect(tree.getByTestId("visa-card-history")).toBeTruthy()
    expect(rowCount(tree)).toBe(15)
    expect(tree.getAllByText(LL.VisaCard.loadRow())).toHaveLength(3)
    expect(tree.getByText(LL.VisaCard.loadRowReturned())).toBeTruthy()
    expect(tree.getByTestId("visa-card-history-last4").props.children).toBe("•••• 4242")
  })
})
