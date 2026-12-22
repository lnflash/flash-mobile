/** ENG-609: each receipt declares a status-bar tint legible on its painted field. */
import * as React from "react"
import { StatusBar } from "react-native"
import { createTheme, ThemeMode, ThemeProvider } from "@rneui/themed"
import { render } from "@testing-library/react-native"

import { Screen } from "../../app/components/screen"
import appTheme from "../../app/rne-theme/theme"
import { styleGuideFor } from "../../app/rne-theme/style-guide"
import { relativeLuminance, statusBarTintFor } from "../../app/utils/status-bar-tint"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"

import CashoutSuccess from "../../app/screens/topup-cashout-flow/CashoutSuccess"
import InviteFriendSuccess from "../../app/screens/invite-friend/InviteFriendSuccess"
import SendBitcoinSuccessScreen from "../../app/screens/send-bitcoin-screen/send-bitcoin-success-screen"

loadLocale("en")

jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../app/i18n/i18n-util").i18nObject("en") }),
}))

// Spread the real module so `NavigationContext` is the real context object rather
// than `undefined`. These specs mount no navigator, so `Screen` still takes the
// unscoped branch; the focus-scoped branch is driven against a real stack
// navigator in __tests__/components/screen-status-bar-focus.spec.tsx (ENG-609).
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), popToTop: jest.fn() }),
}))
jest.mock("react-native-safe-area-context", () => {
  const actual = jest.requireActual("react-native-safe-area-context")
  return {
    ...actual,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  }
})

// --- SendBitcoinSuccessScreen -----------------------------------------------
// The reanimated entering animations need worklet setup jest does not have.
jest.mock("@app/components/success-animation", () => {
  const react = jest.requireActual("react")
  return {
    SuccessIconAnimation: ({ children }: { children: React.ReactNode }) =>
      react.createElement(react.Fragment, null, children),
    FlashSuccessMark: () => {
      const { Text: RNText } = jest.requireActual("react-native")
      return react.createElement(RNText, null, "flash-success-mark")
    },
    SuccessTextAnimation: ({ children }: { children: React.ReactNode }) =>
      react.createElement(react.Fragment, null, children),
  }
})
jest.mock("@apollo/client", () => ({
  ...jest.requireActual("@apollo/client"),
  useApolloClient: () => ({}),
}))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useFeedbackModalShownQuery: () => ({ data: { feedbackModalShown: true } }),
}))
jest.mock("@app/hooks", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: () => "$1.00",
    getSecondaryAmountIfCurrencyIsDifferent: () => undefined,
  }),
  usePriceConversion: () => ({
    convertMoneyAmount: (moneyAmount: unknown) => moneyAmount,
  }),
}))
jest.mock("@react-native-firebase/crashlytics", () => ({
  getCrashlytics: () => ({}),
}))
// The feedback modal runs a real Apollo mutation hook, which needs a client this
// spec has no reason to stand up. It is closed on mount anyway.
jest.mock("../../app/screens/send-bitcoin-screen/suggestion-modal", () => ({
  SuggestionModal: () => null,
}))

const en = i18nObject("en")

const inMode = (mode: ThemeMode, node: React.ReactElement) =>
  render(
    <ThemeProvider
      theme={createTheme({
        mode,
        lightColors: appTheme.lightColors,
        darkColors: appTheme.darkColors,
      })}
    >
      {node}
    </ThemeProvider>,
  )

const navigation = () =>
  ({
    navigate: jest.fn(),
    push: jest.fn(),
    popToTop: jest.fn(),
    goBack: jest.fn(),
    reset: jest.fn(),
    setOptions: jest.fn(),
  } as never)

const screens: [string, () => React.ReactElement][] = [
  [
    "SendBitcoinSuccess",
    () => (
      <SendBitcoinSuccessScreen
        navigation={navigation()}
        route={
          {
            key: "r",
            name: "sendBitcoinSuccess",
            // A zero amount skips the amount block, which has its own concerns;
            // this spec is about the Screen wrapper.
            params: {
              walletCurrency: "BTC",
              unitOfAccountAmount: { amount: 0, currency: "BTC" },
            },
          } as never
        }
      />
    ),
  ],
  [
    "CashoutSuccess",
    () => <CashoutSuccess navigation={navigation()} route={{} as never} />,
  ],
  [
    "InviteFriendSuccess",
    () => (
      <InviteFriendSuccess
        navigation={navigation()}
        route={
          { key: "r", name: "InviteFriendSuccess", params: { contact: "Ada" } } as never
        }
      />
    ),
  ],
]

describe("success receipt status-bar contrast", () => {
  screens.forEach(([name, element]) => {
    for (const mode of ["light", "dark"] as const) {
      it(`${name} declares a legible status bar over its ${mode} receipt`, () => {
        const tree = inMode(mode, element())
        const bar = tree
          .UNSAFE_getAllByType(StatusBar)
          .map((node) => node.props)
          .filter(({ barStyle }) => barStyle)
          .pop()
        expect(bar).toBeDefined()
        if (!bar) throw Error("Receipt has no focused status bar")
        const field = tree.UNSAFE_getByType(Screen).props.backgroundColor
        if (name === "SendBitcoinSuccess") {
          expect(field).toBe(styleGuideFor(mode).color.page)
        }
        expect(bar.barStyle).toBe(statusBarTintFor(field))
        const background = relativeLuminance(field)
        expect(background).toBeDefined()
        if (background === undefined) throw Error("Unsupported receipt field colour")
        const icon = bar.barStyle === "dark-content" ? 0 : 1
        expect(
          (Math.max(icon, background) + 0.05) / (Math.min(icon, background) + 0.05),
        ).toBeGreaterThanOrEqual(4.5)
      })
    }
  })
  it("renders the success copy, i.e. the assertions above are on a real screen", () => {
    expect(inMode("light", screens[1][1]()).getByText(en.Cashout.success())).toBeTruthy()
    expect(
      inMode("light", screens[2][1]()).getByText(
        en.InviteFriend.invitationSuccessTitle({ value: "Ada" }),
      ),
    ).toBeTruthy()
  })
})
