/**
 * The designer pass on the Visa card screen: the balance count stays in its
 * own small component and ends on the real value, the purchase card keeps room
 * for three rows so nothing above it moves, the state gallery stays off Main
 * and off the server, the eye's ring empties over the minute under Reduce
 * Motion too, and the gallery's shown number is placeholder dots only.
 */
import React from "react"
import { AccessibilityInfo, AppState, AppStateStatus, StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, renderHook, within } from "@testing-library/react-native"
import type { ReactTestRendererJSON } from "react-test-renderer"

import { obsidian, porcelain } from "@app/rne-theme/style-guide"
import type {
  VisaCardRecentPurchase,
  VisaCardView as VisaCardViewModel,
} from "@app/screens/visa-card-screen/view-model"
import {
  COUNT_MS,
  CountingBalance,
  useCountingAmount,
} from "@app/screens/visa-card-screen/visa-card-parts"
import {
  VisaCardGalleryScreen,
  visaCardGalleryAllowed,
  visaCardGalleryKeys,
} from "@app/screens/visa-card-screen/visa-card-gallery"
import { RECENT_ROWS, VisaCardView } from "@app/screens/visa-card-screen/visa-card-view"
import { REVEAL_SECONDS, RevealRing } from "@app/screens/visa-card-screen/card-reveal"

let mockInstanceId = "Main"

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject: i18n } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18n("en") }) }
})
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: mockInstanceId } } }),
}))
jest.mock("@app/components/screen", () => {
  const { View } = jest.requireActual("react-native")
  return { Screen: View }
})
jest.mock("react-native-webview", () => {
  const react = jest.requireActual("react")
  const { View } = jest.requireActual("react-native")
  return {
    WebView: (props: Record<string, unknown>) =>
      react.createElement(View, { ...props, testID: "webview" }),
  }
})
jest.mock("react-native-reanimated", () => {
  const actual = jest.requireActual("react-native-reanimated")
  return {
    ...actual,
    __esModule: true,
    default: actual.default,
    withTiming: jest.fn(actual.withTiming),
  }
})

// eslint-disable-next-line @typescript-eslint/no-var-requires
const reanimated = require("react-native-reanimated")
const mockWithTiming = reanimated.withTiming as jest.Mock
const realWithTiming = jest.requireActual("react-native-reanimated").withTiming

const themed = (node: React.ReactNode, mode: "light" | "dark" = "light") => (
  <ThemeProvider theme={createTheme({ mode })}>{node}</ThemeProvider>
)

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms)
  })
}

/** One millisecond per round, as in the wiring spec, so chained timers settle. */
const flush = async (times = 20) => {
  for (let i = 0; i < times; i += 1) await advance(1)
}

const cents = (text: string): number => Math.round(Number(text.replace("$", "")) * 100)

const balanceText = (node: { props: { [key: string]: unknown } }): string => {
  const [whole, fraction] = node.props.children as [
    string,
    { props?: { children?: string } } | undefined,
  ]
  return `${whole}${fraction?.props?.children ?? ""}`
}

let appStateHandlers: Array<(nextState: AppStateStatus) => void> = []

beforeEach(() => {
  jest.useFakeTimers()
  mockInstanceId = "Main"
  appStateHandlers = []
  mockWithTiming.mockImplementation(realWithTiming)
  // One frame every 16 ms on the fake clock.
  jest
    .spyOn(global, "requestAnimationFrame")
    .mockImplementation(
      (callback) => setTimeout(() => callback(Date.now()), 16) as unknown as number,
    )
  jest
    .spyOn(global, "cancelAnimationFrame")
    .mockImplementation((id) => clearTimeout(id as unknown as NodeJS.Timeout))
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, handler) => {
    appStateHandlers.push(handler)
    return { remove: jest.fn() }
  })
})

afterEach(() => {
  jest.restoreAllMocks()
  jest.useRealTimers()
})

describe("the balance count", () => {
  const renderCount = (seen: string[] = []) =>
    renderHook(
      ({ text, still }: { text?: string; still: boolean }) => {
        const shown = useCountingAmount(text, still)
        seen.push(shown)
        return shown
      },
      { initialProps: { text: "$10.00", still: false } },
    )

  it("starts on the real value and ends exactly on the new one", async () => {
    const { result, rerender } = renderCount()
    expect(result.current).toBe("$10.00")

    rerender({ text: "$60.07", still: false })
    await advance(160)
    expect(cents(result.current)).toBeGreaterThan(1000)
    expect(cents(result.current)).toBeLessThan(6007)

    await advance(COUNT_MS)
    expect(result.current).toBe("$60.07")
  })

  it("carries on from the number shown when a new value arrives mid-count", async () => {
    const seen: string[] = []
    const { result, rerender } = renderCount(seen)

    rerender({ text: "$110.00", still: false })
    await advance(200)
    const shownMid = cents(result.current)
    expect(shownMid).toBeGreaterThan(1000)
    expect(shownMid).toBeLessThan(11000)

    rerender({ text: "$20.00", still: false })
    await advance(16)
    // No jump to the old target, and no snap to the new one.
    expect(seen).not.toContain("$110.00")
    expect(cents(result.current)).toBeLessThanOrEqual(shownMid)
    expect(cents(result.current)).toBeGreaterThan(2000)

    await advance(COUNT_MS)
    expect(result.current).toBe("$20.00")
  })

  it("shows a new value at once under Reduce Motion", () => {
    const { result, rerender } = renderCount()
    rerender({ text: "$60.00", still: true })
    expect(result.current).toBe("$60.00")
  })

  it("passes a value it cannot count straight through", () => {
    const { result, rerender } = renderCount()
    rerender({ text: "—", still: false })
    expect(result.current).toBe("—")
  })

  it("keeps only the real amount for screen readers while it counts", async () => {
    const tree = render(themed(<CountingBalance text="$10.00" still={false} />))
    expect(tree.queryByTestId("visa-card-balance-count")).toBeNull()

    tree.rerender(themed(<CountingBalance text="$60.00" still={false} />))
    await advance(160)
    expect(balanceText(tree.getByTestId("visa-card-balance"))).toBe("$60.00")
    const overlay = tree.getByTestId("visa-card-balance-count")
    expect(overlay.props.accessibilityElementsHidden).toBe(true)
    expect(overlay.props.importantForAccessibility).toBe("no-hide-descendants")

    await advance(COUNT_MS)
    expect(tree.queryByTestId("visa-card-balance-count")).toBeNull()
    expect(balanceText(tree.getByTestId("visa-card-balance"))).toBe("$60.00")
  })

  it("draws no count at all under Reduce Motion", () => {
    const tree = render(themed(<CountingBalance text="$10.00" still />))
    tree.rerender(themed(<CountingBalance text="$60.00" still />))
    expect(tree.queryByTestId("visa-card-balance-count")).toBeNull()
    expect(balanceText(tree.getByTestId("visa-card-balance"))).toBe("$60.00")
  })
})

describe("the purchase card layout", () => {
  const purchases: VisaCardRecentPurchase[] = [1, 2, 3].map((n) => ({
    id: `p${n}`,
    merchant: `SHOP ${n}`,
    amount: `-$${n}.00`,
    credit: false,
    status: "done",
  }))
  const view = (recent: VisaCardRecentPurchase[]): VisaCardViewModel => ({
    screen: "card",
    frozen: false,
    ready: false,
    last4: "4242",
    expiry: "12/29",
    balance: "$4.50",
    pendingCents: 0,
    recent,
    waiting: false,
    testTools: true,
    termsVersion: "2026-01",
    termsLinks: [],
    loads: [],
  })
  const noop = () => undefined
  const renderRows = (count: number) =>
    render(
      themed(
        <VisaCardView
          view={view(purchases.slice(0, count))}
          busy={false}
          onStart={noop}
          onOpenTerms={noop}
          onVerify={noop}
          onIssue={noop}
          onReveal={noop}
          onFreeze={noop}
          onAddTestMoney={noop}
          onTestPurchase={noop}
          onSupport={noop}
        />,
      ),
    )
  const findById = (
    node: ReactTestRendererJSON | ReactTestRendererJSON[] | null,
    id: string,
  ): ReactTestRendererJSON | undefined => {
    if (!node) return undefined
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findById(child, id)
        if (found) return found
      }
      return undefined
    }
    if (node.props.testID === id) return node
    return findById(
      (node.children ?? []).filter(
        (child): child is ReactTestRendererJSON => typeof child !== "string",
      ),
      id,
    )
  }

  it("reserves three rows and keeps the column anchored from the top", () => {
    expect(RECENT_ROWS).toBe(3)
    for (const count of [0, 1, 2, 3]) {
      const tree = renderRows(count)
      const root = StyleSheet.flatten(tree.getByTestId("visa-card-view").props.style)
      expect(root.justifyContent).toBe("flex-start")
      const reserved = StyleSheet.flatten(
        tree.getByTestId("visa-card-recent-rows").props.style,
      )
      expect(reserved.minHeight).toBe(3 * porcelain.size.rowHeight)
      expect(tree.queryAllByTestId(/^visa-card-recent-\d+$/)).toHaveLength(count)
      tree.unmount()
    }
  })

  it("draws the card, balance and buttons the same for zero to three rows", () => {
    const above = [0, 1, 2, 3].map((count) => {
      const tree = renderRows(count)
      const root = findById(tree.toJSON(), "visa-card-view")
      const children = (root?.children ?? []) as ReactTestRendererJSON[]
      // Everything but the purchase card, which is last.
      expect(findById(children[children.length - 1], "visa-card-recent")).toBeDefined()
      const json = JSON.stringify(children.slice(0, -1))
      tree.unmount()
      return json
    })
    expect(above[0]).toContain("visa-card-balance")
    expect(above[0]).toContain("visa-card-freeze")
    expect(new Set(above).size).toBe(1)
  })
})

describe("the state gallery", () => {
  it("is not reachable on Main", () => {
    expect(visaCardGalleryAllowed("Main")).toBe(false)
    mockInstanceId = "Main"
    const tree = render(themed(<VisaCardGalleryScreen />))
    expect(tree.toJSON()).toBeNull()
  })

  it("draws every entry, load mode included, without error", async () => {
    mockInstanceId = "Test"
    const tree = render(themed(<VisaCardGalleryScreen />))
    for (const key of visaCardGalleryKeys) {
      fireEvent.press(tree.getByTestId(`visa-gallery-${key}`))
      await act(async () => undefined)
      expect(tree.toJSON()).not.toBeNull()
      if (key === "error") {
        expect(tree.getByTestId("visa-card-error")).toBeTruthy()
      } else if (key === "history") {
        expect(tree.getByTestId("visa-card-history")).toBeTruthy()
      }
      if (key === "loadOff") {
        // The card cannot take a load: the button is not offered at all.
        expect(tree.getByTestId("visa-card-view")).toBeTruthy()
        expect(tree.queryByTestId("visa-card-load")).toBeNull()
        expect(tree.queryByTestId("visa-card-load-region")).toBeNull()
      } else if (key.startsWith("load")) {
        expect(tree.getByTestId("visa-card-view")).toBeTruthy()
        expect(tree.getByTestId("visa-card-load-region")).toBeTruthy()
      }
    }
    tree.unmount()
  })

  it("draws on a test server without any server client", () => {
    expect(visaCardGalleryAllowed("Test")).toBe(true)
    expect(visaCardGalleryAllowed("Local")).toBe(true)
    mockInstanceId = "Test"
    // There is no Apollo provider here: any query or mutation would throw.
    const tree = render(themed(<VisaCardGalleryScreen />))
    expect(tree.getByTestId("visa-card-view")).toBeTruthy()
    fireEvent.press(tree.getByTestId("visa-card-freeze"))
    fireEvent.press(tree.getByTestId("visa-card-add-money"))
    expect(tree.getByTestId("visa-card-view")).toBeTruthy()
    tree.unmount()
  })
})

describe("the shown number", () => {
  it("empties the eye's ring over the minute even under Reduce Motion", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true)
    render(themed(<RevealRing size={56} />))
    await flush()
    expect(mockWithTiming).toHaveBeenCalledWith(
      0,
      expect.objectContaining({
        duration: REVEAL_SECONDS * 1000,
        reduceMotion: reanimated.ReduceMotion.Never,
      }),
    )
  })

  it("shows placeholder dots in the gallery, never a page or a digit", () => {
    mockInstanceId = "Test"
    const tree = render(themed(<VisaCardGalleryScreen />, "dark"))
    fireEvent.press(tree.getByTestId("visa-gallery-revealed"))
    const zone = tree.getByTestId("visa-card-revealed")
    expect(within(zone).queryByTestId("webview")).toBeNull()
    expect(within(zone).queryAllByText(/[0-9]/)).toHaveLength(0)
    expect(within(zone).getAllByText(/•/).length).toBeGreaterThan(0)
    expect(tree.getByTestId("visa-card-reveal-ring")).toBeTruthy()
    // The eye hides it again.
    fireEvent.press(tree.getByTestId("visa-card-eye"))
    expect(tree.queryByTestId("visa-card-revealed")).toBeNull()
    tree.unmount()
  })

  it("is the same black metal card in both modes", () => {
    expect(porcelain.visaCard.surface.gradient).toEqual(
      obsidian.visaCard.surface.gradient,
    )
  })
})
