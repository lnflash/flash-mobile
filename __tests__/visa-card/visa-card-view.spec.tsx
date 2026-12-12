// The Visa card screen draws every state on one phone screen. These tests pin
// the words, the controls and their names for screen readers, and the rule
// that nothing ever scrolls.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render } from "@testing-library/react-native"
import { FlatList, ScrollView } from "react-native"

import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { VisaCardView } from "../../app/screens/visa-card-screen/visa-card-view"
import type {
  VisaCardRecentPurchase,
  VisaCardScreen,
  VisaCardView as VisaCardViewModel,
} from "../../app/screens/visa-card-screen/view-model"

loadLocale("en")
const LL = i18nObject("en")

// The card face hosts the provider's page in a web view; here it is a plain view.
jest.mock("react-native-webview", () => {
  const react = jest.requireActual("react")
  const { View } = jest.requireActual("react-native")
  return {
    WebView: (props: Record<string, unknown>) =>
      react.createElement(View, { ...props, testID: "webview" }),
  }
})
jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject: i18n } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18n("en") }) }
})

const termLinks = [
  { kind: "USER_TERMS" as const, url: "https://flash.test/terms" },
  { kind: "E_SIGN" as const, url: "https://flash.test/e-sign" },
  { kind: "PRIVACY" as const, url: "https://flash.test/privacy" },
]

const purchase = (
  overrides: Partial<VisaCardRecentPurchase> = {},
): VisaCardRecentPurchase => ({
  id: "purchase-1",
  merchant: "COFFEE",
  amount: "-$3.50",
  credit: false,
  status: "done",
  ...overrides,
})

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
  testTools: true,
  termsVersion: "2026-01",
  termsLinks: termLinks,
  loads: [],
  ...overrides,
})

const makeHandlers = () => ({
  onStart: jest.fn(),
  onOpenTerms: jest.fn(),
  onVerify: jest.fn(),
  onIssue: jest.fn(),
  onReveal: jest.fn(),
  onFreeze: jest.fn(),
  onAddTestMoney: jest.fn(),
  onTestPurchase: jest.fn(),
  onSupport: jest.fn(),
})

const renderView = (
  view: VisaCardViewModel,
  handlers = makeHandlers(),
  options: { mode?: "light" | "dark"; busy?: boolean } = {},
) =>
  render(
    <ThemeProvider theme={createTheme({ mode: options.mode ?? "light" })}>
      <VisaCardView view={view} busy={options.busy ?? false} {...handlers} />
    </ThemeProvider>,
  )

const idsByScreen: Record<VisaCardScreen, string[]> = {
  start: [
    "visa-card-art",
    "visa-card-name",
    "visa-card-terms-tick",
    "visa-card-get",
    "visa-card-terms-user-terms",
    "visa-card-terms-e-sign",
    "visa-card-terms-privacy",
  ],
  identity: ["visa-card-art", "visa-card-verify"],
  checking: ["visa-card-art"],
  rejected: ["visa-card-art", "visa-card-support"],
  making: ["visa-card-art", "visa-card-shimmer"],
  card: [
    "visa-card-art",
    "visa-card-view",
    "visa-card-eye",
    "visa-card-freeze",
    "visa-card-recent",
  ],
  off: ["visa-card-art"],
}

/** One state, drawn the way its screen would be, with every expected testID. */
const checkScreen = (mode: "light" | "dark", screenName: VisaCardScreen) => {
  const rendered = renderView(baseView({ screen: screenName }), makeHandlers(), {
    mode,
  })
  idsByScreen[screenName].forEach((testID) => {
    expect(rendered.getByTestId(testID)).toBeTruthy()
  })
  rendered.unmount()
}

describe("VisaCardView", () => {
  const modes = ["light", "dark"] as const
  modes.forEach((mode) => {
    it(`draws every state in ${mode}`, () => {
      const screens: VisaCardScreen[] = [
        "start",
        "identity",
        "checking",
        "rejected",
        "making",
        "card",
        "off",
      ]
      screens.forEach((screenName) => checkScreen(mode, screenName))
    })
  })

  it("keeps Get my card disabled until a full name and the tick", () => {
    const handlers = makeHandlers()
    const rendered = renderView(baseView({ screen: "start" }), handlers)
    const get = rendered.getByTestId("visa-card-get")

    expect(get).toBeDisabled()

    fireEvent.changeText(rendered.getByTestId("visa-card-name"), "Ada")
    expect(rendered.getByTestId("visa-card-get")).toBeDisabled()

    fireEvent.changeText(rendered.getByTestId("visa-card-name"), "Ada Lovelace")
    expect(rendered.getByTestId("visa-card-get")).toBeDisabled()

    fireEvent.press(rendered.getByTestId("visa-card-terms-tick"))
    expect(rendered.getByTestId("visa-card-get")).not.toBeDisabled()

    fireEvent.press(rendered.getByTestId("visa-card-get"))
    expect(handlers.onStart).toHaveBeenCalledTimes(1)
    expect(handlers.onStart).toHaveBeenCalledWith("Ada Lovelace", "2026-01")
    expect(handlers.onIssue).not.toHaveBeenCalled()
  })

  it("shows only the issue button once the server says ready", () => {
    const handlers = makeHandlers()
    const rendered = renderView(baseView({ screen: "start", ready: true }), handlers)

    expect(rendered.queryByTestId("visa-card-name")).toBeNull()
    expect(rendered.queryByTestId("visa-card-terms-tick")).toBeNull()
    fireEvent.press(rendered.getByTestId("visa-card-get"))

    expect(handlers.onIssue).toHaveBeenCalledTimes(1)
    expect(handlers.onStart).not.toHaveBeenCalled()
  })

  it("opens each served terms document at its own address", () => {
    const handlers = makeHandlers()
    const rendered = renderView(baseView({ screen: "start" }), handlers)

    const expected = [
      ["visa-card-terms-user-terms", LL.VisaCard.termsUserTerms(), termLinks[0].url],
      ["visa-card-terms-e-sign", LL.VisaCard.termsESign(), termLinks[1].url],
      ["visa-card-terms-privacy", LL.VisaCard.termsPrivacy(), termLinks[2].url],
    ] as const

    expected.forEach(([testID, label, url]) => {
      expect(rendered.getByTestId(testID)).toBeTruthy()
      expect(rendered.getByLabelText(label)).toBeTruthy()
      fireEvent.press(rendered.getByTestId(testID))
      expect(handlers.onOpenTerms).toHaveBeenLastCalledWith(url)
    })
    expect(handlers.onOpenTerms).toHaveBeenCalledTimes(3)
  })

  it("never scrolls the start state and still shows three links", () => {
    const rendered = renderView(baseView({ screen: "start" }))

    expect(rendered.UNSAFE_queryByType(ScrollView)).toBeNull()
    expect(rendered.UNSAFE_queryByType(FlatList)).toBeNull()
    expect(rendered.getByTestId("visa-card-terms-user-terms")).toBeTruthy()
    expect(rendered.getByTestId("visa-card-terms-e-sign")).toBeTruthy()
    expect(rendered.getByTestId("visa-card-terms-privacy")).toBeTruthy()
  })

  it("hides the test tools when the server turns them off", () => {
    const rendered = renderView(baseView({ testTools: false }))

    expect(rendered.queryByTestId("visa-card-add-money")).toBeNull()
    expect(rendered.queryByTestId("visa-card-test-purchase")).toBeNull()
    expect(rendered.queryByText(LL.VisaCard.testTag())).toBeNull()
  })

  it("runs the test tools and marks them", () => {
    const handlers = makeHandlers()
    const rendered = renderView(baseView({ testTools: true }), handlers)

    expect(rendered.getAllByText(LL.VisaCard.testTag())).toHaveLength(2)
    expect(rendered.getByLabelText(LL.VisaCard.addTestMoney())).toBeTruthy()
    expect(rendered.getByLabelText(LL.VisaCard.testPurchase())).toBeTruthy()

    fireEvent.press(rendered.getByTestId("visa-card-add-money"))
    fireEvent.press(rendered.getByTestId("visa-card-test-purchase"))

    expect(handlers.onAddTestMoney).toHaveBeenCalledTimes(1)
    expect(handlers.onTestPurchase).toHaveBeenCalledTimes(1)
  })

  it("shows at most three purchases and says when there are none", () => {
    const recent = Array.from({ length: 5 }, (_, index) =>
      purchase({ id: `p${index}`, merchant: `SHOP ${index}` }),
    )
    const rendered = renderView(baseView({ recent }))

    expect(rendered.queryAllByTestId(/^visa-card-recent-\d+$/)).toHaveLength(3)
    rendered.unmount()

    const empty = renderView(baseView({ recent: [] }))
    expect(empty.getByText(LL.VisaCard.noPurchases())).toBeTruthy()
  })

  it("labels a pending, declined and refunded purchase", () => {
    const recent = [
      purchase({ id: "p1", status: "pending" }),
      purchase({ id: "p2", status: "declined" }),
      purchase({ id: "p3", status: "done", credit: true, amount: "$5.00" }),
    ]
    const rendered = renderView(baseView({ recent }))

    expect(rendered.getByText(LL.VisaCard.pending())).toBeTruthy()
    expect(rendered.getByText(LL.VisaCard.declined())).toBeTruthy()
    expect(rendered.getByText(LL.VisaCard.refund())).toBeTruthy()
  })

  it("frosts the art and offers to unfreeze", () => {
    const frozenHandlers = makeHandlers()
    const frozen = renderView(baseView({ frozen: true }), frozenHandlers)

    expect(frozen.getByTestId("visa-card-frozen")).toBeTruthy()
    expect(frozen.getByText(LL.VisaCard.frozen())).toBeTruthy()
    expect(frozen.getByLabelText(LL.VisaCard.unfreeze())).toBeTruthy()
    fireEvent.press(frozen.getByTestId("visa-card-freeze"))
    expect(frozenHandlers.onFreeze).toHaveBeenLastCalledWith(false)
    frozen.unmount()

    const warmHandlers = makeHandlers()
    const warm = renderView(baseView({ frozen: false }), warmHandlers)

    expect(warm.queryByTestId("visa-card-frozen")).toBeNull()
    expect(warm.getByLabelText(LL.VisaCard.freeze())).toBeTruthy()
    fireEvent.press(warm.getByTestId("visa-card-freeze"))
    expect(warmHandlers.onFreeze).toHaveBeenLastCalledWith(true)
  })

  it("gives every control a name for screen readers", () => {
    const card = renderView(baseView())
    expect(card.getByLabelText(LL.VisaCard.showNumber())).toBeTruthy()
    expect(card.getByLabelText(LL.VisaCard.freeze())).toBeTruthy()
    expect(card.getByLabelText(LL.VisaCard.addTestMoney())).toBeTruthy()
    expect(card.getByLabelText(LL.VisaCard.testPurchase())).toBeTruthy()
    card.unmount()

    const start = renderView(baseView({ screen: "start" }))
    expect(start.getByLabelText(LL.VisaCard.namePlaceholder())).toBeTruthy()
    expect(start.getByLabelText(LL.VisaCard.acceptTerms())).toBeTruthy()
    expect(start.getByLabelText(LL.VisaCard.getCard())).toBeTruthy()
    start.unmount()

    const identity = renderView(baseView({ screen: "identity" }))
    expect(identity.getByLabelText(LL.VisaCard.verifyIdentity())).toBeTruthy()
    identity.unmount()

    const rejected = renderView(baseView({ screen: "rejected" }))
    expect(rejected.getByLabelText(LL.VisaCard.support())).toBeTruthy()
  })

  it("never puts a scrolling list in any state", () => {
    const screens: VisaCardScreen[] = [
      "start",
      "identity",
      "checking",
      "rejected",
      "making",
      "card",
      "off",
    ]
    screens.forEach((screenName) => {
      const rendered = renderView(baseView({ screen: screenName }))
      expect(rendered.UNSAFE_queryByType(ScrollView)).toBeNull()
      expect(rendered.UNSAFE_queryByType(FlatList)).toBeNull()
      rendered.unmount()
    })
  })

  it("never says a word the screen must not", () => {
    const forbidden = /flashcard|grid|lightspark|bridge|crypto/i
    const screens: VisaCardScreen[] = [
      "start",
      "identity",
      "checking",
      "rejected",
      "making",
      "card",
      "off",
    ]
    screens.forEach((screenName) => {
      const rendered = renderView(baseView({ screen: screenName }))
      // The owner's one exception: the sandbox footnote, exactly this line.
      const text = JSON.stringify(rendered.toJSON())
        .split("Powered by Lightspark Grid")
        .join("")
      expect(text).not.toMatch(forbidden)
      rendered.unmount()
    })
  })
})

describe("the provider footnote", () => {
  const line = "Powered by Lightspark Grid"

  it("shows one quiet line under the card and on the start screen with test tools", () => {
    expect(
      renderView(baseView()).getByTestId("visa-card-powered-by").props.children,
    ).toBe(line)
    const start = baseView({ screen: "start", last4: undefined, expiry: undefined })
    expect(renderView(start).getByText(line)).toBeTruthy()
  })

  it("is absent wherever test tools are off", () => {
    const tree = renderView(baseView({ testTools: false }))
    expect(tree.queryByTestId("visa-card-powered-by")).toBeNull()
    expect(tree.queryByText(/Lightspark|Grid/)).toBeNull()
    const start = baseView({ screen: "start", testTools: false, last4: undefined })
    expect(renderView(start).queryByText(line)).toBeNull()
  })
})
