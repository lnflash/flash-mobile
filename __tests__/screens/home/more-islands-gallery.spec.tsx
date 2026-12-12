// The developer gallery for the More islands: test servers only, and each
// chip opens the real islands in its state.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen } from "@testing-library/react-native"
import { Modal } from "react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { MoreIslandsGalleryScreen } from "../../../app/screens/home-screen/more-islands-gallery"

loadLocale("en")

let mockInstance = "Test"
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: mockInstance } } }),
}))
// The shared gallery gate lives beside the Visa card gallery, whose card
// face embeds a web view; nothing here draws one.
jest.mock("react-native-webview", () => ({ WebView: () => null, default: () => null }))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock("@app/hooks/use-reduce-motion", () => ({ useReduceMotion: () => false }))
jest.mock("react-native-reanimated", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("react-native-reanimated/mock"),
)
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("../../helpers/safe-area-context-mock").build(),
)
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const show = () =>
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <MoreIslandsGalleryScreen />
    </ThemeProvider>,
  )

const shown = () =>
  screen
    .queryAllByTestId(/^home-more-/)
    .map((node) => node.props.testID)
    .filter((id: string) =>
      /^home-more-(?!sheet$|dismiss$|close$|islands$|cards$|tools$|visa-picture$)/.test(
        id,
      ),
    )

beforeEach(() => {
  mockInstance = "Test"
})

describe("More menu gallery", () => {
  const cases: Array<[string, string[]]> = [
    [
      "all",
      [
        "home-more-scan-card",
        "home-more-visa-card",
        "home-more-swap",
        "home-more-topup-cashout",
        "home-more-price",
        "home-more-bitcoin-mode",
        "home-more-ask-flash",
      ],
    ],
    [
      "prod",
      [
        "home-more-scan-card",
        "home-more-swap",
        "home-more-topup-cashout",
        "home-more-price",
        "home-more-bitcoin-mode",
        "home-more-ask-flash",
      ],
    ],
    ["basic", ["home-more-scan-card", "home-more-price", "home-more-bitcoin-mode"]],
    ["min", ["home-more-scan-card", "home-more-price"]],
  ]
  cases.forEach(([chip, keys]) => {
    it(`opens the islands in the ${chip} state and returns to the chips`, () => {
      show()
      expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(false)
      fireEvent.press(screen.getByTestId(`more-gallery-${chip}`))
      expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(true)
      expect(shown()).toEqual(keys)
      fireEvent.press(screen.getByTestId("home-more-close"))
      act(() => {
        screen.UNSAFE_getByType(Modal).props.onDismiss?.()
      })
      expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(false)
      expect(screen.getByTestId(`more-gallery-${chip}`)).toBeTruthy()
    })
  })

  it("stays out of reach on Main", () => {
    mockInstance = "Main"
    show()
    expect(screen.queryByTestId("more-gallery-all")).toBeNull()
  })
})
