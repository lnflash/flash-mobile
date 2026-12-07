import React from "react"
import { fireEvent, render, screen } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import fedimintFace from "@app/assets/images/fedimint-card-front.png"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import theme from "@app/rne-theme/theme"
import { FedimintCardScreen } from "@app/screens/card-screen/fedimint-card"

const mockTap = jest.fn()
let mockCard: { version: string } | undefined
const mockNavigation = { canGoBack: () => true, goBack: jest.fn() }
jest.mock("@app/hooks", () => ({
  useFlashcard: () => ({ fedimintCard: mockCard, balanceInSats: 9000 }),
  useTapFlashcard: () => mockTap,
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => mockNavigation,
  useFocusEffect: (effect: () => void) =>
    jest.requireActual("react").useEffect(effect, [effect]),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({
    LL: jest.requireActual("@app/i18n/i18n-util").i18nObject("en"),
  }),
}))

loadLocale("en")
const renderCard = () =>
  render(
    <ThemeProvider theme={theme}>
      <FedimintCardScreen />
    </ThemeProvider>,
  )

it("shows the blue face and the read version, with a single control to scan again", () => {
  mockCard = { version: "4.2" }
  renderCard()
  expect(screen.getByRole("image", { name: "Fedimint Card" }).props.source).toBe(
    fedimintFace,
  )
  expect(screen.getByText("4.2")).toBeTruthy()
  expect(screen.queryByText(/9,?000/)).toBeNull()
  expect(screen.getAllByRole("button")).toHaveLength(1)
  fireEvent.press(screen.getByRole("button", { name: "Read NFC card" }))
  expect(mockTap).toHaveBeenCalledTimes(1)
})

it("closes when refocused after a different card was read", () => {
  mockCard = undefined
  renderCard()
  expect(screen.queryByTestId("fedimint-card-face")).toBeNull()
  expect(mockNavigation.goBack).toHaveBeenCalledTimes(1)
})
