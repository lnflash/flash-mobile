// The Sent screen returns by itself after SUCCESS_RETURN_MS, as the swap,
// receive and redeem results do; Done still leaves at once.
import * as React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render } from "@testing-library/react-native"
import { AccessibilityInfo } from "react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { WalletCurrency } from "@app/graphql/generated"
import {
  createConvertMoneyAmount,
  PriceOfCurrencyInCurrency,
  priceOfCurrencyInCurrencyFor,
} from "@app/utils/price-conversion"
import { toBtcMoneyAmount } from "@app/types/amounts"
import SendBitcoinSuccessScreen, {
  SUCCESS_RETURN_MS,
} from "@app/screens/send-bitcoin-screen/send-bitcoin-success-screen"

// US$63,000 a bitcoin: 0.063 cents a sat, the display currency in US dollars.
const mockConvert = createConvertMoneyAmount({
  priceOfCurrencyInCurrency: priceOfCurrencyInCurrencyFor({
    btcSatPrice: { base: 63, offset: 3 },
    usdCentPrice: { base: 1, offset: 0 },
  }) as PriceOfCurrencyInCurrency,
  displayCurrency: "USD",
})

jest.mock("@app/hooks/use-price-conversion", () => ({
  usePriceConversion: () => ({
    convertMoneyAmount: mockConvert,
    displayCurrency: "USD",
    toDisplayMoneyAmount: (amount: number) => ({
      amount,
      currency: "DisplayCurrency",
      currencyCode: "USD",
    }),
  }),
}))
jest.mock("@app/hooks", () => ({
  ...jest.requireActual("@app/hooks/use-display-currency"),
  usePriceConversion: () => ({ convertMoneyAmount: mockConvert }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => false }))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useCurrencyListQuery: () => ({ data: undefined }),
  useFeedbackModalShownQuery: () => ({ data: { feedbackModalShown: true } }),
}))
jest.mock("@apollo/client", () => ({
  ...jest.requireActual("@apollo/client"),
  useApolloClient: () => ({}),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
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
// The feedback modal posts through Apollo; it is not under test.
jest.mock("@app/screens/send-bitcoin-screen/suggestion-modal", () => ({
  SuggestionModal: () => null,
}))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => {
    const { View } = jest.requireActual("react-native")
    return <View>{children}</View>
  },
}))

type ScreenProps = React.ComponentProps<typeof SendBitcoinSuccessScreen>

const HOME = { index: 0, routes: [{ name: "Primary" }] }

const show = ({
  focused = true,
  routeNames = ["Primary", "sendBitcoinSuccess"],
  cardOrderHandOff,
}: { focused?: boolean; routeNames?: string[]; cardOrderHandOff?: true } = {}) => {
  const navigation = {
    reset: jest.fn(),
    navigate: jest.fn(),
    isFocused: jest.fn(() => focused),
    getState: () => ({ routes: routeNames.map((name) => ({ name })) }),
  }
  const route = {
    key: "k",
    name: "sendBitcoinSuccess",
    params: {
      walletCurrency: WalletCurrency.Btc,
      unitOfAccountAmount: toBtcMoneyAmount(1000),
      cardOrderHandOff,
    },
  } as unknown as ScreenProps["route"]
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <SendBitcoinSuccessScreen
        route={route}
        navigation={navigation as unknown as ScreenProps["navigation"]}
      />
    </ThemeProvider>,
  )
  return { navigation, screen }
}

/** Lets the screen-reader answer land, then runs the clock. */
const wait = async (ms: number) => {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    jest.advanceTimersByTime(ms)
  })
}

const screenReader = (on: boolean) =>
  jest.spyOn(AccessibilityInfo, "isScreenReaderEnabled").mockResolvedValue(on)

beforeAll(() => loadLocale("en"))
beforeEach(() => {
  jest.useFakeTimers()
  screenReader(false)
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe("the Sent screen leaves by itself", () => {
  it("stays until the time is up, then goes Home", async () => {
    const { navigation } = show()
    await wait(SUCCESS_RETURN_MS - 1)
    expect(navigation.reset).not.toHaveBeenCalled()
    await wait(1)
    expect(navigation.reset).toHaveBeenCalledTimes(1)
    expect(navigation.reset).toHaveBeenCalledWith(HOME)
  })

  it("goes back to the card order it was paying for", async () => {
    const { navigation } = show({
      cardOrderHandOff: true,
      routeNames: ["Primary", "CardOrder", "sendBitcoinSuccess"],
    })
    await wait(SUCCESS_RETURN_MS)
    expect(navigation.navigate).toHaveBeenCalledWith("CardOrder", { checkOrder: true })
    expect(navigation.reset).not.toHaveBeenCalled()
  })

  it("Done goes at once, and the timer does not go a second time", async () => {
    const { navigation, screen } = show()
    await wait(0)
    fireEvent.press(screen.getByText("Done"))
    expect(navigation.reset).toHaveBeenCalledTimes(1)
    screen.unmount()
    await wait(SUCCESS_RETURN_MS)
    expect(navigation.reset).toHaveBeenCalledTimes(1)
  })

  it("does nothing once another screen is on top", async () => {
    const { navigation } = show({ focused: false })
    await wait(SUCCESS_RETURN_MS)
    expect(navigation.reset).not.toHaveBeenCalled()
  })

  it("waits for Done while a screen reader is on", async () => {
    screenReader(true)
    const { navigation } = show()
    await wait(SUCCESS_RETURN_MS * 2)
    expect(navigation.reset).not.toHaveBeenCalled()
  })
})
