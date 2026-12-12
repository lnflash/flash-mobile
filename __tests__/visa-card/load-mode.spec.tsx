/**
 * Load mode on the Visa card: the amount is typed in place and stands on the
 * card, the region under the balance fits the phone without moving anything
 * above it, and one confirm tap makes one request with one client key. A resend
 * after a lost reply reuses the key; a new attempt after an outcome gets a new
 * one. A load the screen started keeps load mode open until it settles.
 */
import React from "react"
import {
  AppState,
  AppStateStatus,
  Dimensions,
  ScrollView,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from "react-native"
import { ApolloClient } from "@apollo/client"
import { MockedProvider, MockedResponse } from "@apollo/client/testing"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, RenderAPI } from "@testing-library/react-native"
import type { ReactTestInstance } from "react-test-renderer"
import { v4 as uuidv4 } from "uuid"

import { VisaCardLoadDocument, VisaCardStateDocument } from "@app/graphql/generated"
import type { VisaCardLoadAttempt } from "@app/hooks/use-visa-card"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { porcelain } from "@app/rne-theme/style-guide"
import {
  CARD_RATIO,
  LOAD_BALANCE_SCALE,
  LOAD_CARD_MIN,
  LOAD_HINT_LINE,
  LOAD_KEY_FIT,
  LOAD_LANDING_MS,
  loadFit,
  loadRegionLayout,
} from "@app/screens/visa-card-screen/load-mode"
import { VisaCardScreen } from "@app/screens/visa-card-screen/visa-card-screen"
import { VisaCardView } from "@app/screens/visa-card-screen/visa-card-view"
import type {
  VisaCardLoad,
  VisaCardView as VisaCardViewModel,
} from "@app/screens/visa-card-screen/view-model"

loadLocale("en")
const LL = i18nObject("en")

jest.mock("uuid", () => ({ v4: jest.fn() }))
const mockUuid = uuidv4 as unknown as jest.Mock

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject: i18n } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18n("en") }) }
})
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
jest.mock("@app/components/screen", () => {
  const { View } = jest.requireActual("react-native")
  return { Screen: View }
})
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: "Local", name: "Flash" } } }),
}))
jest.mock("react-native-device-info", () => ({ getReadableVersion: () => "1.0.0" }))
jest.mock("@app/components/contact-modal/contact-modal", () => {
  const react = jest.requireActual("react")
  const { View } = jest.requireActual("react-native")
  return {
    __esModule: true,
    SupportChannels: { Mattermost: "mattermost" },
    default: () => react.createElement(View, { testID: "contact-modal" }),
  }
})
jest.mock("@react-navigation/native", () => {
  const actual = jest.requireActual("@react-navigation/native")
  const react = jest.requireActual("react")
  return {
    ...actual,
    useFocusEffect: (callback: () => void | (() => void)) => {
      react.useEffect(() => callback(), [callback])
    },
    useNavigation: () => ({ navigate: jest.fn() }),
  }
})
jest.mock("@react-native-firebase/messaging", () => ({
  getMessaging: () => ({ onMessage: () => jest.fn() }),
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

const themed = (node: React.ReactNode) => (
  <ThemeProvider theme={createTheme({})}>{node}</ThemeProvider>
)

const limits = { minCents: 100, maxCents: 500, leftTodayCents: 300, cashCents: 250 }

const baseView = (overrides: Partial<VisaCardViewModel> = {}): VisaCardViewModel => ({
  screen: "card",
  frozen: false,
  ready: false,
  last4: "4242",
  expiry: "12/29",
  balance: "$4.50",
  pendingCents: 0,
  recent: [],
  waiting: false,
  testTools: false,
  termsVersion: "2026-01",
  termsLinks: [],
  load: limits,
  loads: [],
  ...overrides,
})

const noop = () => undefined

type OnLoad = (amountCents: number) => Promise<VisaCardLoadAttempt>

const viewElement = (view: VisaCardViewModel, onLoad: OnLoad) =>
  themed(
    <VisaCardView
      view={view}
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
      onLoad={onLoad}
    />,
  )

const renderView = (
  view: VisaCardViewModel,
  onLoad: OnLoad = jest.fn(async () => ({ kind: "network" as const })),
) => render(viewElement(view, onLoad))

const typeKeys = (tree: RenderAPI, keys: string) => {
  for (const key of keys) fireEvent.press(tree.getByTestId(`Key ${key}`))
}

// Text as drawn, nested runs included: "$1.5" with a muted "0" reads "$1.50".
const joinText = (children: unknown): string => {
  if (Array.isArray(children)) return children.map(joinText).join("")
  if (children === null || children === undefined || typeof children === "boolean") {
    return ""
  }
  if (typeof children === "object") {
    return joinText((children as { props?: { children?: unknown } }).props?.children)
  }
  return String(children)
}

const textOf = (tree: RenderAPI, testID: string): string =>
  joinText(tree.getByTestId(testID).props.children)

const flat = (style: unknown): ViewStyle =>
  StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {}

const hint = (tree: RenderAPI) => textOf(tree, "visa-card-load-hint")

/** Every string under a node, nested texts included: "$4" and ".50" read "$4.50". */
const deepText = (node: ReactTestInstance | string): string =>
  typeof node === "string" ? node : node.children.map(deepText).join("")

const balanceOf = (tree: RenderAPI) => deepText(tree.getByTestId("visa-card-balance"))

/** The composite button's own props, as its owner gave them. */
const propsOf = (tree: RenderAPI, testID: string) =>
  (tree.UNSAFE_getAllByProps({ testID })[0] as ReactTestInstance).props

const confirmDisabled = (tree: RenderAPI) =>
  propsOf(tree, "visa-card-load-confirm").disabled === true

describe("the Load button", () => {
  it("shows first in the controls only when loading is on", () => {
    expect(
      renderView(baseView({ load: undefined })).queryByTestId("visa-card-load"),
    ).toBeNull()
    const tree = renderView(baseView())
    expect(tree.getByTestId("visa-card-load")).toBeTruthy()
    expect(propsOf(tree, "visa-card-load").accessibilityLabel).toBe(LL.VisaCard.load())
    expect(propsOf(tree, "visa-card-load").icon).toBe("topUpCashOut")
  })

  it("stays tappable on a frozen card, and load mode says why it cannot load", () => {
    const tree = renderView(baseView({ frozen: true }))
    expect(propsOf(tree, "visa-card-load").disabled).toBe(false)
    fireEvent.press(tree.getByTestId("visa-card-load"))
    typeKeys(tree, "2")
    expect(hint(tree)).toBe(LL.VisaCard.loadUnfreeze())
    expect(confirmDisabled(tree)).toBe(true)
  })
})

describe("an answered amount on the card", () => {
  const answer = (status: VisaCardLoad["status"]) =>
    jest.fn(async () => ({
      kind: "started" as const,
      load: { id: "load-1", amountCents: 100, status, createdAt: 1 },
    }))

  const answers: Array<VisaCardLoad["status"]> = ["RETURNED", "CHECKING"]
  answers.forEach((status) => {
    it(`draws a ${status} amount in full in one ink, and a typed one with muted cents`, async () => {
      const tree = renderView(baseView(), answer(status))
      fireEvent.press(tree.getByTestId("visa-card-load"))
      typeKeys(tree, "1")
      expect(joinText(tree.getByTestId("visa-card-load-amount").props.children)).toBe(
        "$1.00",
      )
      expect(textOf(tree, "visa-card-load-rest")).toBe(".00")
      await act(async () => {
        propsOf(tree, "visa-card-load-confirm").onPress()
      })
      expect(textOf(tree, "visa-card-load-amount")).toBe("$1.00")
      expect(tree.queryByTestId("visa-card-load-rest")).toBeNull()
    })
  })

  it("keeps Load off while this load is being checked, and a press sends nothing", async () => {
    const onLoad = answer("CHECKING")
    const tree = renderView(baseView(), onLoad)
    fireEvent.press(tree.getByTestId("visa-card-load"))
    typeKeys(tree, "1")
    await act(async () => {
      propsOf(tree, "visa-card-load-confirm").onPress()
    })
    expect(hint(tree)).toBe(LL.VisaCard.loadChecking())
    expect(confirmDisabled(tree)).toBe(true)
    await act(async () => {
      propsOf(tree, "visa-card-load-confirm").onPress()
    })
    expect(onLoad).toHaveBeenCalledTimes(1)
  })
})

describe("load mode in place", () => {
  type Json = { type: string; props: Record<string, unknown>; children: Json[] | null }
  const rootJson = (tree: RenderAPI): Json => {
    const find = (node: Json | string): Json | undefined => {
      if (typeof node === "string") return undefined
      if (node.props.testID === "visa-card-view") return node
      for (const child of node.children ?? []) {
        const found = find(child)
        if (found) return found
      }
      return undefined
    }
    const found = find(tree.toJSON() as unknown as Json)
    if (!found) throw new Error("no card view")
    return found
  }
  /** Where everything above the load region stands: the root and its first two children. */
  const layoutAbove = (tree: RenderAPI) => {
    const root = rootJson(tree)
    const [card, balance] = root.children ?? []
    return JSON.stringify({
      // The bottom padding is left out: the view is anchored from the top, so
      // it moves nothing above the region (load mode gives it to the keys).
      root: { ...flat(root.props.style), paddingBottom: 0 },
      card: [card.type, flat(card.props.style)],
      art: StyleSheet.flatten(tree.getByTestId("visa-card-art").props.style),
      balance: [balance.type, flat(balance.props.style)],
    })
  }

  it("leaves the card and the balance where they were on the way in and out", () => {
    const tree = renderView(baseView())
    const before = layoutAbove(tree)
    expect(StyleSheet.flatten(rootJson(tree).props.style as never)).toMatchObject({
      justifyContent: "flex-start",
    })
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(tree.getByTestId("visa-card-load-region")).toBeTruthy()
    expect(rootJson(tree).children?.[2]?.props.testID).toBe("visa-card-load-region")
    expect(layoutAbove(tree)).toBe(before)
    fireEvent.press(tree.getByTestId("visa-card-load-close"))
    expect(tree.queryByTestId("visa-card-load-region")).toBeNull()
    expect(layoutAbove(tree)).toBe(before)
  })

  it("puts the typed amount on the card, muted $0 first, with Cash beneath", () => {
    const tree = renderView(baseView())
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(textOf(tree, "visa-card-load-amount")).toBe("$0.00")
    expect(textOf(tree, "visa-card-load-cash")).toBe(
      LL.VisaCard.cashBalance({ amount: "$2.50" }),
    )
    typeKeys(tree, "12.5")
    expect(textOf(tree, "visa-card-load-amount")).toBe("$12.50")
    typeKeys(tree, "⌫⌫⌫")
    expect(textOf(tree, "visa-card-load-amount")).toBe("$1.00")
    expect(propsOf(tree, "visa-card-load-confirm").label).toBe(
      LL.VisaCard.loadAmount({ amount: "$1.00" }),
    )
  })

  it("says one thing at a time about the amount", () => {
    const tree = renderView(baseView())
    fireEvent.press(tree.getByTestId("visa-card-load"))
    const cases: Array<[string, string, boolean]> = [
      ["", LL.VisaCard.loadUpTo({ amount: "$5.00" }), true],
      ["0.5", LL.VisaCard.loadAtLeast({ amount: "$1.00" }), true],
      ["6", LL.VisaCard.loadUpTo({ amount: "$5.00" }), true],
      ["4", LL.VisaCard.loadLeftToday({ amount: "$3.00" }), true],
      ["2.75", LL.VisaCard.loadNotEnough(), true],
      ["2", LL.VisaCard.loadUpTo({ amount: "$5.00" }), false],
    ]
    for (const [keys, words, disabled] of cases) {
      typeKeys(tree, "⌫⌫⌫⌫⌫")
      typeKeys(tree, keys)
      expect([keys, hint(tree)]).toEqual([keys, words])
      expect([keys, confirmDisabled(tree)]).toEqual([keys, disabled])
    }
  })

  const open = (status: VisaCardLoad["status"]): VisaCardLoad => ({
    id: "load-0",
    amountCents: 200,
    status,
    createdAt: 1,
  })

  const openLoads: Array<[VisaCardLoad["status"], string]> = [
    ["PENDING", LL.VisaCard.loadBusy()],
    ["CHECKING", LL.VisaCard.loadChecking()],
  ]
  openLoads.forEach(([status, words]) => {
    it(`an open ${status} load disables Load with its words`, () => {
      const tree = renderView(baseView({ lastLoad: open(status) }))
      fireEvent.press(tree.getByTestId("visa-card-load"))
      typeKeys(tree, "2")
      expect(hint(tree)).toBe(words)
      expect(confirmDisabled(tree)).toBe(true)
    })
  })
})

describe("the region fits the phone", () => {
  // Above the region on the phone: status bar and header, the screen's padding,
  // the view's top padding, the card, a gap, the balance line, a gap, and the
  // view's bottom padding in load mode.
  const regionHeight = (width: number, height: number) => {
    const sg = porcelain
    const card = (width - 2 * sg.space.page) / 1.586
    return Math.floor(
      height -
        24 -
        56 -
        24 -
        sg.space.sm -
        card -
        sg.space.xl -
        sg.type.balance.lineHeight -
        sg.space.xl -
        sg.space.xs,
    )
  }

  const phones: Array<[number, number]> = [
    [360, 640],
    [412, 892],
  ]
  phones.forEach(([width, height]) =>
    it(`at ${width}x${height} the keys shrink to fit and nothing scrolls`, () => {
      jest
        .spyOn(Dimensions, "get")
        .mockReturnValue({ width, height, scale: 2, fontScale: 1 })
      const tree = renderView(baseView())
      fireEvent.press(tree.getByTestId("visa-card-load"))
      const region = regionHeight(width, height)
      fireEvent(tree.getByTestId("visa-card-load-region"), "layout", {
        nativeEvent: { layout: { x: 0, y: 0, width: width - 40, height: region } },
      })
      const rows = tree.getAllByTestId("visa-card-load-key-row")
      expect(rows).toHaveLength(4)
      const key = StyleSheet.flatten(rows[0].props.style).height as number
      const layout = loadRegionLayout(region, porcelain)
      expect(key).toBe(layout.key)
      const used =
        LOAD_HINT_LINE +
        layout.gap +
        4 * key +
        3 * layout.rowGap +
        layout.gap +
        porcelain.size.actionHeight
      expect(used).toBeLessThanOrEqual(region)
      // Large enough to hit on the small phone; the app keyboard's size on the tall one.
      expect(key).toBeGreaterThanOrEqual(28)
      expect(key).toBeLessThanOrEqual(porcelain.size.rowHeight + porcelain.space.lg)
      if (height > 800) expect(key).toBe(porcelain.size.rowHeight + porcelain.space.lg)
      expect(tree.UNSAFE_queryAllByType(ScrollView)).toHaveLength(0)
    }),
  )
})

describe("load mode fits a short screen", () => {
  const sg = porcelain
  // The keys as drawn today, from the card view's box.
  const keysAsDrawn = (width: number, height: number, footnote: boolean) =>
    loadRegionLayout(
      height -
        sg.space.sm -
        sg.space.xs -
        width / CARD_RATIO -
        (footnote ? sg.space.sm + sg.type.caption.lineHeight : 0) -
        (sg.type.balance.lineHeight + 4) -
        2 * sg.space.xl,
      sg,
    ).key
  // The keys once fitted: the same sum with the fitted card, balance and gaps.
  const keysFitted = (height: number, fit: NonNullable<ReturnType<typeof loadFit>>) =>
    loadRegionLayout(
      height -
        sg.space.sm -
        sg.space.xs -
        fit.cardWidth / CARD_RATIO -
        fit.balanceHeight -
        2 * fit.gap,
      sg,
    ).key

  const loadKeyMaxOf = () => sg.size.rowHeight + sg.space.lg

  it("leaves the tall phones exactly as drawn", () => {
    // Pixel 8 Pro (448 x 997 dp) and a 360 x 800 phone, gesture and 3-button bars.
    const boxes: Array<[number, number]> = [
      [408, 869],
      [408, 845],
      [320, 672],
      [320, 648],
    ]
    boxes.forEach(([width, height]) => {
      expect(keysAsDrawn(width, height, true)).toBeGreaterThanOrEqual(LOAD_KEY_FIT)
      expect(loadFit({ width, height, footnote: true, sg })).toBeUndefined()
      expect(loadFit({ width, height, footnote: false, sg })).toBeUndefined()
    })
    expect(keysAsDrawn(408, 869, true)).toBe(loadKeyMaxOf())
  })

  it("fits from the first point where the keys as drawn fall under LOAD_KEY_FIT", () => {
    ;[true, false].forEach((footnote) =>
      [320, 335, 408].forEach((width) => {
        let edge = 900
        while (keysAsDrawn(width, edge - 1, footnote) >= LOAD_KEY_FIT) edge -= 1
        expect(loadFit({ width, height: edge, footnote, sg })).toBeUndefined()
        const fit = loadFit({ width, height: edge - 1, footnote, sg })
        expect(fit).toBeDefined()
        // At the edge the card is still whole and full width.
        expect(fit?.cardWidth).toBe(width)
      }),
    )
  })

  it("gives the keys 44 points or more on the small phones, gesture and 3-button", () => {
    // 360 x 640 and 375 x 667: boxes as the card view gets them and as the bars leave them.
    const cases: Array<[number, number]> = [
      [320, 536],
      [320, 512],
      [320, 488],
      [335, 563],
      [335, 539],
      [335, 515],
    ]
    cases.forEach(([width, height]) =>
      [true, false].forEach((footnote) => {
        expect(keysAsDrawn(width, height, footnote)).toBeLessThan(LOAD_KEY_FIT)
        const fit = loadFit({ width, height, footnote, sg })
        if (!fit) throw new Error(`no fit at ${width}x${height}`)
        expect(keysFitted(height, fit)).toBeGreaterThanOrEqual(44)
        expect(fit.cardWidth).toBeLessThanOrEqual(width)
        expect(fit.cardWidth).toBeGreaterThanOrEqual(Math.round(width * LOAD_CARD_MIN))
        expect(fit.gap).toBe(sg.space.sm)
        expect(fit.balanceScale).toBe(LOAD_BALANCE_SCALE)
        expect(fit.balanceHeight).toBe(
          Math.round(sg.type.balance.lineHeight * LOAD_BALANCE_SCALE) + 4,
        )
      }),
    )
    // The card takes what the keys leave: 48 points of keys on the 512 point box.
    const fit = loadFit({ width: 320, height: 512, footnote: true, sg })
    expect(fit && keysFitted(512, fit)).toBe(LOAD_KEY_FIT)
    expect(fit?.cardWidth).toBe(214)
    expect(loadFit({ width: 320, height: 488, footnote: true, sg })?.cardWidth).toBe(192)
  })

  it("never answers for a box it has not measured", () => {
    expect(loadFit({ width: 0, height: 0, footnote: false, sg })).toBeUndefined()
    expect(
      loadFit({ width: 320, height: Number.NaN, footnote: false, sg }),
    ).toBeUndefined()
  })

  const layoutBox = (tree: RenderAPI, width: number, height: number) =>
    fireEvent(tree.getByTestId("visa-card-view"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width, height } },
    })
  const cardWidth = (tree: RenderAPI) =>
    StyleSheet.flatten(tree.getByTestId("visa-card-art-wrap").props.style).width
  // The footnote stays mounted on a short screen and folds to nothing.
  const footnoteHeight = (tree: RenderAPI) =>
    StyleSheet.flatten(tree.getByTestId("visa-card-powered-by").props.style).height

  it("on a short box draws a smaller card and folds the footnote, only in load mode", () => {
    const tree = renderView(baseView({ testTools: true }))
    layoutBox(tree, 320, 488)
    const line = porcelain.type.caption.lineHeight
    // The plain card screen is as drawn.
    expect(cardWidth(tree)).toBeUndefined()
    expect(footnoteHeight(tree)).toBe(line)
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(cardWidth(tree)).toBe(192)
    expect(footnoteHeight(tree)).toBe(0)
    fireEvent.press(tree.getByTestId("visa-card-load-close"))
    expect(cardWidth(tree)).toBeUndefined()
    expect(footnoteHeight(tree)).toBe(line)
    // The second entry fits the same way.
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(cardWidth(tree)).toBe(192)
    expect(footnoteHeight(tree)).toBe(0)
  })

  it("draws load mode on a tall box exactly as with no box measured", () => {
    // Handlers are closures made per render, so the trees are compared as data.
    const drawn = (box?: [number, number]) => {
      const tree = renderView(baseView({ testTools: true }))
      if (box) layoutBox(tree, box[0], box[1])
      fireEvent.press(tree.getByTestId("visa-card-load"))
      typeKeys(tree, "2")
      const json = JSON.stringify(tree.toJSON())
      tree.unmount()
      return json
    }
    expect(drawn([408, 869])).toEqual(drawn())
  })

  it("on a tall box draws load mode exactly as before", () => {
    const tree = renderView(baseView({ testTools: true }))
    layoutBox(tree, 408, 869)
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(cardWidth(tree)).toBeUndefined()
    expect(tree.queryByTestId("visa-card-powered-by")).not.toBeNull()
    const root = StyleSheet.flatten(tree.getByTestId("visa-card-view").props.style)
    expect(root.gap).toBe(porcelain.space.xl)
  })
})

/* ---------------------------------- wiring ---------------------------------- */

const loadState = (overrides: Record<string, unknown> = {}, availableCents = 450) => ({
  __typename: "VirtualCardState",
  step: "ACTIVE",
  testTools: false,
  balance: {
    __typename: "VirtualCardBalance",
    availableCents,
    currency: "USD",
    pendingCents: 0,
  },
  card: {
    __typename: "VirtualCard",
    brand: "VISA",
    expMonth: 12,
    expYear: 2030,
    id: "card-1",
    last4: "4242",
    status: "ACTIVE",
  },
  purchases: [],
  lastLoad: null,
  loadLimits: {
    __typename: "VirtualCardLoadLimits",
    cashCents: 250,
    enabled: true,
    leftTodayCents: 300,
    maxCents: 500,
    minCents: 100,
  },
  loads: [],
  terms: null,
  ...overrides,
})

const serverLoad = (status: string, id = "load-1", amountCents = 200) => ({
  __typename: "VirtualCardLoad",
  amountCents,
  createdAt: 1_765_000_000,
  id,
  status,
})

const stateQuery = (next: (call: number) => unknown): MockedResponse => {
  let calls = 0
  const result = jest.fn(() => {
    const data = next(calls)
    calls += 1
    return { data: { virtualCard: data } }
  })
  return { request: { query: VisaCardStateDocument }, result, maxUsageCount: 1000 }
}

const loadMock = (
  clientKey: string,
  answer: { status?: string; code?: string; network?: boolean },
  amountCents = 200,
): MockedResponse => {
  const request = {
    query: VisaCardLoadDocument,
    variables: { input: { amountCents, clientKey } },
  }
  if (answer.network) {
    return { request, error: new Error("offline") }
  }
  return {
    request,
    result: jest.fn(() => ({
      data: {
        virtualCardLoad: {
          __typename: "VirtualCardLoadPayload",
          errors: answer.code
            ? [
                {
                  __typename: "GraphQLApplicationError",
                  code: answer.code,
                  message: "refused",
                },
              ]
            : [],
          load: answer.status ? serverLoad(answer.status, "load-1", amountCents) : null,
        },
      },
    })),
  }
}

const calls = (mock: MockedResponse) => (mock.result as jest.Mock).mock.calls.length

const renderScreen = (mocks: MockedResponse[]) =>
  render(themed(<MockedProvider mocks={mocks}>{<VisaCardScreen />}</MockedProvider>))

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms)
  })
}

/** MockLink answers on zero-delay timers; each flush round moves the clock 1 ms. */
const flush = async (times = 20) => {
  for (let i = 0; i < times; i += 1) await advance(1)
}

const advancePolling = async (ms: number, step = 2000) => {
  let elapsed = 0
  while (elapsed < ms) {
    const by = Math.min(step, ms - elapsed)
    await advance(by)
    await flush()
    elapsed += by
  }
}

const openAndType = async (tree: RenderAPI, keys: string) => {
  await flush()
  fireEvent.press(tree.getByTestId("visa-card-load"))
  typeKeys(tree, keys)
}

const confirm = async (tree: RenderAPI) => {
  await act(async () => {
    propsOf(tree, "visa-card-load-confirm").onPress()
  })
  await flush()
}

// The polling cap case moves the fake clock over ten minutes, and the card's
// animations tick on those timers too: a slower runner needs more than 5 s.
jest.setTimeout(30_000)

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  mockUuid.mockReset()
  mockUuid.mockReturnValueOnce("key-1").mockReturnValueOnce("key-2")
  AppState.currentState = "active"
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_type, _handler: (state: AppStateStatus) => void) => ({
      remove: jest.fn(),
    }))
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe("one confirm, one request, one key", () => {
  it("sends the amount with a fresh key, once, however fast the taps", async () => {
    const query = stateQuery(() => loadState())
    const mutation = loadMock("key-1", { status: "DONE" })
    const tree = renderScreen([query, mutation])
    await openAndType(tree, "2")
    const press = propsOf(tree, "visa-card-load-confirm").onPress
    await act(async () => {
      press()
      press()
    })
    await flush()
    expect(calls(mutation)).toBe(1)
    expect(mockUuid).toHaveBeenCalledTimes(1)
  })

  it("resends with the same key after a network error", async () => {
    const query = stateQuery(() => loadState())
    const lost = loadMock("key-1", { network: true })
    const resend = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, lost, resend])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadGeneric())
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.00")
    expect(confirmDisabled(tree)).toBe(false)
    await confirm(tree)
    expect(calls(resend)).toBe(1)
    expect(mockUuid).toHaveBeenCalledTimes(1)
  })

  it("keeps the key after a reply it cannot name, and drops it after a named refusal", async () => {
    const query = stateQuery(() => loadState())
    const unnamed = loadMock("key-1", { code: "VIRTUAL_CARD_UNAVAILABLE" })
    const named = loadMock("key-1", { code: "VIRTUAL_CARD_LOAD_NOT_ENOUGH_CASH" })
    const fresh = loadMock("key-2", { status: "DONE" })
    const tree = renderScreen([query, unnamed, named, fresh])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadGeneric())
    await confirm(tree)
    expect(calls(named)).toBe(1)
    expect(hint(tree)).toBe(LL.VisaCard.loadNotEnough())
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.00")
    await confirm(tree)
    expect(calls(fresh)).toBe(1)
    expect(mockUuid).toHaveBeenCalledTimes(2)
  })

  it("makes a new key for a new attempt after an outcome", async () => {
    const query = stateQuery(() => loadState())
    const failed = loadMock("key-1", { status: "FAILED" })
    const again = loadMock("key-2", { status: "PENDING" }, 150)
    const tree = renderScreen([query, failed, again])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadFailed())
    typeKeys(tree, "⌫1.5")
    await confirm(tree)
    expect(calls(again)).toBe(1)
    expect(mockUuid).toHaveBeenCalledTimes(2)
  })
})

describe("outcomes", () => {
  it("stays open while PENDING, polls slower past a window, and closes on DONE into the balance", async () => {
    let settled = false
    const query = stateQuery((call) => {
      if (call === 0) return loadState()
      if (settled) return loadState({ lastLoad: serverLoad("DONE") }, 650)
      return loadState({ lastLoad: serverLoad("PENDING") })
    })
    const mutation = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, mutation])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadBusy())
    expect(confirmDisabled(tree)).toBe(true)
    expect(propsOf(tree, "visa-card-load-confirm").loading).toBe(true)
    expect(balanceOf(tree)).toBe("$4.50")
    // Past the 60 second window the load is still moving: polling goes on,
    // every 15 seconds instead of every 2.
    await advancePolling(62_000)
    const atWindowEnd = calls(query)
    await advancePolling(30_000)
    const slow = calls(query) - atWindowEnd
    expect(slow).toBeGreaterThanOrEqual(1)
    expect(slow).toBeLessThanOrEqual(3)
    expect(tree.getByTestId("visa-card-load-region")).toBeTruthy()
    settled = true
    await advancePolling(16_000)
    expect(hint(tree)).toBe(LL.VisaCard.loadDone())
    await advance(LOAD_LANDING_MS)
    await flush()
    expect(tree.queryByTestId("visa-card-load-region")).toBeNull()
    expect(tree.getByTestId("visa-card-load")).toBeTruthy()
    // The balance is the server's figure, never one the screen added up.
    expect(balanceOf(tree)).toBe("$6.50")
  })

  it("stops polling a load stuck in PENDING after about ten minutes, still saying it is going", async () => {
    const query = stateQuery((call) =>
      call === 0 ? loadState() : loadState({ lastLoad: serverLoad("PENDING") }),
    )
    const mutation = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, mutation])
    await openAndType(tree, "2")
    await confirm(tree)
    // Only the fake clock moves: large steps, each followed by a few flush
    // rounds so a poll's reply can land. The card's animations tick on fake
    // timers too, so the cost grows with clock time: keep it short, and give
    // the case room on a slower runner (the file's timeout, set above).
    const step = async (ms: number) => {
      await advance(ms)
      await flush(3)
    }
    for (let elapsed = 0; elapsed < 11 * 60_000; elapsed += 15_000) await step(15_000)
    const atCap = calls(query)
    // However far the clock goes from here, no further request is made.
    for (let i = 0; i < 2; i += 1) await step(5 * 60_000)
    expect(calls(query)).toBe(atCap)
    expect(hint(tree)).toBe(LL.VisaCard.loadBusy())
    expect(confirmDisabled(tree)).toBe(true)
  })

  it("says FAILED when polling brings it, and nothing was taken", async () => {
    const query = stateQuery((call) =>
      call === 0 ? loadState() : loadState({ lastLoad: serverLoad("FAILED") }),
    )
    const mutation = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, mutation])
    await openAndType(tree, "2")
    await confirm(tree)
    await advancePolling(2_000)
    expect(hint(tree)).toBe(LL.VisaCard.loadFailed())
    expect(hint(tree)).toContain("Nothing was taken")
    expect(balanceOf(tree)).toBe("$4.50")
    expect(confirmDisabled(tree)).toBe(false)
  })

  it("says RETURNED in the error colour and lets the person try again", async () => {
    const query = stateQuery((call) =>
      call === 0 ? loadState() : loadState({ lastLoad: serverLoad("RETURNED") }),
    )
    const mutation = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, mutation])
    await openAndType(tree, "2")
    await confirm(tree)
    await advancePolling(2_000)
    expect(hint(tree)).toBe(LL.VisaCard.loadReturned({ amount: "$2.00" }))
    expect(
      StyleSheet.flatten(tree.getByTestId("visa-card-load-hint").props.style).color,
    ).toBe(porcelain.visaCard.danger)
    expect(confirmDisabled(tree)).toBe(false)
  })

  it("says CHECKING and keeps Load off", async () => {
    const query = stateQuery((call) =>
      call === 0 ? loadState() : loadState({ lastLoad: serverLoad("CHECKING") }),
    )
    const mutation = loadMock("key-1", { status: "CHECKING" })
    const tree = renderScreen([query, mutation])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadChecking())
    expect(confirmDisabled(tree)).toBe(true)
  })
})

/** A reply whose load the server sized, whatever was asked. */
const replyMock = (
  clientKey: string,
  sentCents: number,
  load: ReturnType<typeof serverLoad>,
): MockedResponse => ({
  request: {
    query: VisaCardLoadDocument,
    variables: { input: { amountCents: sentCents, clientKey } },
  },
  result: jest.fn(() => ({
    data: {
      virtualCardLoad: { __typename: "VirtualCardLoadPayload", errors: [], load },
    },
  })),
})

const closeAndReopen = async (tree: RenderAPI) => {
  await act(async () => {
    propsOf(tree, "visa-card-load-close").onPress()
  })
  await flush()
  fireEvent.press(tree.getByTestId("visa-card-load"))
  await flush()
}

describe("a held key keeps its amount", () => {
  it("locks the keys to the held amount after a network error and resends only that", async () => {
    const query = stateQuery(() => loadState())
    const lost = loadMock("key-1", { network: true })
    const edited = loadMock("key-1", { status: "DONE" }, 500)
    const resend = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, lost, edited, resend])
    await openAndType(tree, "2")
    const before = calls(query)
    await confirm(tree)
    // The lost reply refetches the state, so a load it started shows up.
    expect(calls(query)).toBeGreaterThan(before)
    typeKeys(tree, "⌫5")
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.00")
    expect(propsOf(tree, "visa-card-load-confirm").label).toBe(
      LL.VisaCard.loadAmount({ amount: "$2.00" }),
    )
    await confirm(tree)
    expect(calls(edited)).toBe(0)
    expect(calls(resend)).toBe(1)
    expect(mockUuid).toHaveBeenCalledTimes(1)
  })

  it("keeps the key and its amount across a close and reopen", async () => {
    const query = stateQuery(() => loadState())
    const lost = loadMock("key-1", { network: true })
    const resend = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, lost, resend])
    await openAndType(tree, "2")
    await confirm(tree)
    await closeAndReopen(tree)
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.00")
    expect(hint(tree)).toBe(LL.VisaCard.loadGeneric())
    typeKeys(tree, "5")
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.00")
    expect(confirmDisabled(tree)).toBe(false)
    await confirm(tree)
    expect(calls(resend)).toBe(1)
    expect(mockUuid).toHaveBeenCalledTimes(1)
  })

  it("says a load is still going after a close and reopen while the call is out", async () => {
    const query = stateQuery(() => loadState())
    const slow = { ...loadMock("key-1", { status: "PENDING" }), delay: 60_000 }
    const tree = renderScreen([query, slow])
    await openAndType(tree, "2")
    await act(async () => {
      propsOf(tree, "visa-card-load-confirm").onPress()
    })
    await closeAndReopen(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadBusy())
    expect(confirmDisabled(tree)).toBe(true)
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.00")
  })

  it("draws the server's amount on any reply, not the typed one", async () => {
    let settled = false
    const query = stateQuery((call) => {
      if (call === 0) return loadState()
      if (!settled) return loadState({ lastLoad: serverLoad("PENDING", "load-1", 150) })
      return loadState({ lastLoad: serverLoad("DONE", "load-1", 150) }, 600)
    })
    const reply = replyMock("key-1", 200, serverLoad("PENDING", "load-1", 150))
    const tree = renderScreen([query, reply])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(textOf(tree, "visa-card-load-amount")).toBe("$1.50")
    expect(propsOf(tree, "visa-card-load-confirm").label).toBe(
      LL.VisaCard.loadAmount({ amount: "$1.50" }),
    )
    settled = true
    await advancePolling(2_000)
    await advance(LOAD_LANDING_MS)
    await flush()
    expect(balanceOf(tree)).toBe("$6.00")
  })

  it("shows the load's real outcome when the state refetch after it fails", async () => {
    const first = { ...stateQuery(() => loadState()), maxUsageCount: 1 }
    const broken: MockedResponse = {
      request: { query: VisaCardStateDocument },
      error: new Error("offline"),
      maxUsageCount: 1000,
    }
    const mutation = loadMock("key-1", { status: "DONE" })
    const tree = renderScreen([first, mutation, broken])
    await openAndType(tree, "2")
    await act(async () => {
      propsOf(tree, "visa-card-load-confirm").onPress()
    })
    await flush(5)
    expect(hint(tree)).toBe(LL.VisaCard.loadDone())
    expect(hint(tree)).not.toBe(LL.VisaCard.loadGeneric())
  })
})

describe("the amount on the card", () => {
  const opacityOf = (node: ReactTestInstance): number | undefined =>
    (StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ?? {}).opacity as
      | number
      | undefined

  // Every layer from the amount up to the card: none may be transparent.
  const drawn = (tree: RenderAPI): boolean => {
    let node: ReactTestInstance | null = tree.getByTestId("visa-card-load-amount")
    while (node && node.props.testID !== "visa-card-art") {
      if (opacityOf(node) === 0) return false
      node = node.parent
    }
    return node !== null
  }

  it("is on the card on the first frame after opening, before any timer runs", () => {
    const tree = renderView(baseView())
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(drawn(tree)).toBe(true)
    expect(textOf(tree, "visa-card-load-amount")).toBe("$0.00")
    expect(tree.getByTestId("visa-card-load-cash")).toBeTruthy()
  })

  it("stays drawn while typing at once and after a close and quick reopen", () => {
    const tree = renderView(baseView())
    fireEvent.press(tree.getByTestId("visa-card-load"))
    typeKeys(tree, "1.5")
    expect(drawn(tree)).toBe(true)
    expect(textOf(tree, "visa-card-load-amount")).toBe("$1.50")
    expect(textOf(tree, "visa-card-load-rest")).toBe("0")
    fireEvent.press(tree.getByTestId("visa-card-load-close"))
    expect(tree.queryByTestId("visa-card-load-face")).toBeNull()
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(drawn(tree)).toBe(true)
    expect(tree.getByTestId("visa-card-load-cash")).toBeTruthy()
  })

  it("draws the untyped cents muted, so it reads like the Load button", () => {
    const tree = renderView(baseView())
    fireEvent.press(tree.getByTestId("visa-card-load"))
    typeKeys(tree, "2")
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.00")
    expect(textOf(tree, "visa-card-load-rest")).toBe(".00")
    expect(propsOf(tree, "visa-card-load-confirm").label).toBe(
      LL.VisaCard.loadAmount({ amount: "$2.00" }),
    )
    const color = (testID: string) =>
      (
        StyleSheet.flatten(
          tree.getByTestId(testID).props.style as StyleProp<ViewStyle>,
        ) as { color?: unknown } | undefined
      )?.color
    expect(color("visa-card-load-rest")).toBe(color("visa-card-load-cash"))
    expect(color("visa-card-load-rest")).not.toBe(color("visa-card-load-amount"))
    typeKeys(tree, ".25")
    expect(tree.queryByTestId("visa-card-load-rest")).toBeNull()
    expect(textOf(tree, "visa-card-load-amount")).toBe("$2.25")
  })

  const isAnimatedLayer = (layer: unknown): boolean =>
    typeof layer === "object" &&
    layer !== null &&
    ("viewDescriptors" in layer || "initial" in layer)

  /**
   * How the masked details are drawn: whether the view that carries their
   * animated style still has it, and whether a plain view above that one, which
   * never carries an animated style, has opacity 0. On the New Architecture
   * Reanimated puts its last value back over any plain style on an animated
   * view, so only a plain parent hides them for sure.
   */
  const maskedDetails = (tree: RenderAPI) => {
    let node: ReactTestInstance | null = tree.getByTestId("visa-card-masked-number")
    let animated = false
    let hiddenAbove = false
    while (node && node.props.testID !== "visa-card-art") {
      const layers = ([] as unknown[]).concat(node.props.style ?? [])
      if (layers.some(isAnimatedLayer)) animated = true
      else if (
        animated &&
        StyleSheet.flatten(layers as StyleProp<ViewStyle>)?.opacity === 0
      ) {
        hiddenAbove = true
      }
      node = node.parent
    }
    return { animated, hiddenAbove }
  }

  it("hides the masked details with a plain parent while load mode is open, and only then", () => {
    const tree = renderView(baseView())
    expect(maskedDetails(tree)).toEqual({ animated: true, hiddenAbove: false })
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(maskedDetails(tree)).toEqual({ animated: true, hiddenAbove: true })
    typeKeys(tree, "2")
    expect(maskedDetails(tree)).toEqual({ animated: true, hiddenAbove: true })
    fireEvent.press(tree.getByTestId("visa-card-load-close"))
    expect(maskedDetails(tree)).toEqual({ animated: true, hiddenAbove: false })
    fireEvent.press(tree.getByTestId("visa-card-load"))
    expect(maskedDetails(tree)).toEqual({ animated: true, hiddenAbove: true })
  })

  it("closes after a landing even when the load's state changes during it", async () => {
    const started = {
      id: "load-1",
      amountCents: 200,
      status: "PENDING" as const,
      createdAt: 1,
    }
    const onLoad = jest.fn(async () => ({ kind: "started" as const, load: started }))
    const tree = renderView(baseView(), onLoad)
    fireEvent.press(tree.getByTestId("visa-card-load"))
    typeKeys(tree, "2")
    await act(async () => {
      propsOf(tree, "visa-card-load-confirm").onPress()
    })
    expect(hint(tree)).toBe(LL.VisaCard.loadBusy())
    const settled: VisaCardLoad = { ...started, status: "DONE" }
    tree.rerender(viewElement(baseView({ lastLoad: settled }), onLoad))
    expect(hint(tree)).toBe(LL.VisaCard.loadDone())
    await advance(100)
    // A refetch brings the card back without this load mid-landing.
    tree.rerender(viewElement(baseView({ lastLoad: undefined }), onLoad))
    await advance(LOAD_LANDING_MS)
    expect(tree.queryByTestId("visa-card-load-region")).toBeNull()
    expect(tree.getByTestId("visa-card-load")).toBeTruthy()
  })
})

describe("the home screen after a load", () => {
  /**
   * Every refetch of the home query by its name, `homeAuthed`. Each one fails,
   * and records whether the caller attached a handler to the failure; every
   * other refetch runs against the mocks as usual.
   */
  const watchHome = () => {
    const original = ApolloClient.prototype.refetchQueries
    const home: Array<{ handled: boolean }> = []
    jest
      .spyOn(ApolloClient.prototype, "refetchQueries")
      .mockImplementation(function passThrough(this: unknown, options) {
        if (JSON.stringify(options.include) !== JSON.stringify(["homeAuthed"])) {
          // The client the method was called on.
          // eslint-disable-next-line no-invalid-this
          return original.call(this as never, options as never) as never
        }
        const seen = { handled: false }
        home.push(seen)
        const failed = Promise.reject(new Error("offline"))
        const then = failed.then.bind(failed)
        const watched = {
          then: (ok?: never, fail?: never) => {
            if (fail) seen.handled = true
            return then(ok, fail)
          },
          catch: (fail?: never) => {
            if (fail) seen.handled = true
            return then(undefined, fail)
          },
          finally: failed.finally.bind(failed),
        }
        return watched as never
      })
    return home
  }

  it("refreshes home once on a reply that has already settled", async () => {
    const home = watchHome()
    const query = stateQuery(() => loadState())
    const done = loadMock("key-1", { status: "DONE" })
    const tree = renderScreen([query, done])
    await openAndType(tree, "2")
    expect(home).toHaveLength(0)
    await confirm(tree)
    expect(home).toHaveLength(1)
    expect(home.every((call) => call.handled)).toBe(true)
  })

  it("refreshes home on a pending reply, not on each poll, and again when polling settles it", async () => {
    const home = watchHome()
    let settled = false
    const query = stateQuery((call) => {
      if (call === 0) return loadState()
      if (settled) return loadState({ lastLoad: serverLoad("DONE") }, 650)
      return loadState({ lastLoad: serverLoad("PENDING") })
    })
    const mutation = loadMock("key-1", { status: "PENDING" })
    const tree = renderScreen([query, mutation])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadBusy())
    expect(home).toHaveLength(1)
    await advancePolling(6_000)
    expect(home).toHaveLength(1)
    settled = true
    await advancePolling(2_000)
    expect(hint(tree)).toBe(LL.VisaCard.loadDone())
    expect(home).toHaveLength(2)
    expect(home.every((call) => call.handled)).toBe(true)
  })

  it("refreshes home once after a network error and keeps the key; a named refusal does not", async () => {
    const home = watchHome()
    const query = stateQuery(() => loadState())
    const lost = loadMock("key-1", { network: true })
    const named = loadMock("key-1", { code: "VIRTUAL_CARD_LOAD_NOT_ENOUGH_CASH" })
    const tree = renderScreen([query, lost, named])
    await openAndType(tree, "2")
    await confirm(tree)
    expect(hint(tree)).toBe(LL.VisaCard.loadGeneric())
    expect(home).toHaveLength(1)
    // The resend goes out under the same key.
    await confirm(tree)
    expect(calls(named)).toBe(1)
    expect(mockUuid).toHaveBeenCalledTimes(1)
    expect(hint(tree)).toBe(LL.VisaCard.loadNotEnough())
    expect(home).toHaveLength(1)
    expect(home.every((call) => call.handled)).toBe(true)
  })
})
