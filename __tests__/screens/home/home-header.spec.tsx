// The home screen's top row: profile and settings, the logo, hide balance.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { HomeHeader } from "../../../app/screens/home-screen/home-header"

loadLocale("en")
const LL = i18nObject("en")

const mockNavigate = jest.fn()
const mockSaveHideBalance = jest.fn()
let mockHidden = false

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
  useIsFocused: () => false,
}))
jest.mock("@apollo/client", () => ({
  ...jest.requireActual("@apollo/client"),
  useApolloClient: () => ({}),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useHideBalanceQuery: () => ({ data: { hideBalance: mockHidden } }),
}))
jest.mock("@app/graphql/client-only-query", () => ({
  saveHideBalance: (_client: unknown, value: boolean) => mockSaveHideBalance(value),
}))
jest.mock("@app/utils/notifications", () => ({
  addDeviceToken: jest.fn(),
  requestNotificationPermission: jest.fn(),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const show = (mode: "light" | "dark") =>
  render(
    <ThemeProvider theme={createTheme({ mode })}>
      <HomeHeader />
    </ThemeProvider>,
  )

beforeEach(() => {
  jest.clearAllMocks()
  mockHidden = false
})

describe("the home screen's top row", () => {
  it("opens settings from the profile button", () => {
    show("light")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.profile() }))
    expect(mockNavigate).toHaveBeenCalledWith("settings")
  })

  it("hides balances, and shows them again", () => {
    show("light")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.hideBalance() }))
    expect(mockSaveHideBalance).toHaveBeenCalledWith(true)
    screen.unmount()
    mockHidden = true
    show("dark")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.showBalance() }))
    expect(mockSaveHideBalance).toHaveBeenCalledWith(false)
    expect(screen.getByTestId("sg-icon-eyeOff")).toBeTruthy()
  })

  it("shows the Bevel logo on Porcelain and the Lit logo on Obsidian", () => {
    show("light")
    expect(screen.getByTestId("flash-logo-bevel")).toBeTruthy()
    screen.unmount()
    show("dark")
    expect(screen.getByTestId("flash-logo-lit")).toBeTruthy()
  })
})
