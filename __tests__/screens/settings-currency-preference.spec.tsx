import React from "react"
import { ThemeProvider } from "@rneui/themed"
import { fireEvent, render, waitFor } from "@testing-library/react-native"

import theme from "@app/rne-theme/theme"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { DisplayCurrencyScreen } from "@app/screens/settings-screen/display-currency-screen"

const mockSave = jest.fn()
const mockPersist = jest.fn()
const mockToast = jest.fn()
const mockCurrencyList = [
  { id: "JMD", name: "Jamaican Dollar", flag: "🇯🇲" },
  { id: "USD", name: "US Dollar", flag: "🇺🇸" },
  { id: "CAD", name: "Canadian Dollar", flag: "🇨🇦" },
]

jest.mock("@app/graphql/generated", () => ({
  useAccountUpdateDisplayCurrencyMutation: () => [mockSave, { loading: false }],
  useDisplayCurrencyQuery: () => ({
    data: { me: { defaultAccount: { displayCurrency: "USD" } } },
  }),
  useCurrencyListQuery: () => ({ data: { currencyList: mockCurrencyList } }),
  RealtimePriceDocument: "realtime-price-fixture",
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ updateState: mockPersist }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/utils/toast", () => ({
  toastShow: (...args: unknown[]) => mockToast(...args),
}))
const mockGoBack = jest.fn()
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    isFocused: () => true,
    canGoBack: () => true,
    goBack: mockGoBack,
  }),
}))

loadLocale("en")
const en = i18nObject("en")
const renderPreference = () =>
  render(
    <ThemeProvider theme={theme}>
      <DisplayCurrencyScreen />
    </ThemeProvider>,
  )

beforeEach(() => jest.clearAllMocks())

it("keeps the current currency first and filters it out when it does not match", () => {
  const screen = renderPreference()
  expect(screen.getAllByRole("radio")[0]).toEqual(
    screen.getByRole("radio", { checked: true }),
  )
  const search = screen.getByPlaceholderText(en.common.search())
  fireEvent.changeText(search, "jmd")
  expect(screen.getAllByRole("radio")).toHaveLength(1)
  expect(screen.getByRole("radio", { name: /JMD/ })).toBeTruthy()
  fireEvent.changeText(search, "xyz")
  expect(screen.queryAllByRole("radio")).toHaveLength(0)
  expect(screen.getByText(en.DisplayCurrencyScreen.noMatches())).toBeTruthy()
  fireEvent.changeText(search, "")
  expect(screen.getAllByRole("radio")).toHaveLength(3)
  expect(mockSave).not.toHaveBeenCalled()
})

it("keeps the previous selection on a rejected save and accepts a later retry", async () => {
  mockSave.mockResolvedValueOnce({
    data: {
      accountUpdateDisplayCurrency: { errors: [{ message: "failed" }], account: null },
    },
  })
  const screen = renderPreference()
  fireEvent.press(screen.getByRole("radio", { name: /JMD/ }))
  await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1))
  expect(mockPersist).not.toHaveBeenCalled()
  expect(screen.getByRole("radio", { name: /USD/, checked: true })).toBeTruthy()
  // A save that failed leaves the picker open.
  expect(mockGoBack).not.toHaveBeenCalled()

  mockSave.mockResolvedValueOnce({
    data: {
      accountUpdateDisplayCurrency: {
        errors: [],
        account: { id: "account", displayCurrency: "JMD" },
      },
    },
  })
  fireEvent.press(screen.getByRole("radio", { name: /JMD/ }))
  await waitFor(() =>
    expect(screen.getByRole("radio", { name: /JMD/, checked: true })).toBeTruthy(),
  )
  expect(mockSave).toHaveBeenCalledWith({
    variables: { input: { currency: "JMD" } },
    refetchQueries: ["realtime-price-fixture"],
  })
  expect(mockPersist).toHaveBeenCalledTimes(1)
  // The saved choice is the last tap: the picker closes by itself.
  await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
})
