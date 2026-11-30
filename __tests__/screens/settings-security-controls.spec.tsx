import React from "react"
import { ThemeProvider } from "@rneui/themed"
import { fireEvent, render, waitFor } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import theme from "@app/rne-theme/theme"
import { SecurityScreen } from "@app/screens/settings-screen/security-screen"
import { PinScreenPurpose } from "@app/utils/enum"

const mockNavigate = jest.fn()
const mockAuthenticate = jest.fn()
const mockEnableBiometrics = jest.fn()
let mockContact = false

jest.mock("@apollo/client", () => ({
  ...jest.requireActual("@apollo/client"),
  useApolloClient: () => ({}),
}))
jest.mock("@app/graphql/generated", () => ({
  useHideBalanceQuery: () => ({ data: { hideBalance: true } }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useFocusEffect: () => undefined,
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/store/redux", () => ({
  useAppSelector: () => ({
    userData: { phone: mockContact ? "fixture" : "", email: { address: "" } },
  }),
}))
jest.mock("@app/utils/biometricAuthentication", () => ({
  isSensorAvailable: async () => true,
  authenticate: (...args: unknown[]) => mockAuthenticate(...args),
}))
jest.mock("@app/utils/storage/secureStorage", () => ({
  setIsBiometricsEnabled: () => mockEnableBiometrics(),
}))
jest.mock("@app/components/custom-modal/custom-modal", () => {
  const { Text } = jest.requireActual("react-native")
  return function MockBackupPrompt({
    isVisible,
    title,
  }: {
    isVisible: boolean
    title: string
  }) {
    return isVisible ? <Text>{title}</Text> : null
  }
})

loadLocale("en")
const en = i18nObject("en")
const renderSettings = () =>
  render(
    <ThemeProvider theme={theme}>
      <SecurityScreen
        route={{
          key: "security",
          name: "security",
          params: { mIsBiometricsEnabled: false, mIsPinEnabled: false },
        }}
        navigation={
          { navigate: mockNavigate } as unknown as React.ComponentProps<
            typeof SecurityScreen
          >["navigation"]
        }
      />
    </ThemeProvider>,
  )

beforeEach(() => {
  jest.clearAllMocks()
  mockContact = false
})

it("exposes one switch per setting and asks for biometrics before enabling it", async () => {
  const screen = renderSettings()
  expect(screen.getAllByRole("switch")).toHaveLength(3)
  expect(
    screen.getByRole("switch", {
      name: en.SecurityScreen.hideBalanceTitle(),
      checked: true,
    }),
  ).toBeTruthy()
  fireEvent.press(
    screen.getByRole("switch", {
      name: en.SecurityScreen.biometricTitle(),
      checked: false,
    }),
  )
  await waitFor(() => expect(mockAuthenticate).toHaveBeenCalledTimes(1))
  expect(mockEnableBiometrics).not.toHaveBeenCalled()
  expect(
    screen.getByRole("switch", {
      name: en.SecurityScreen.biometricTitle(),
      checked: false,
    }),
  ).toBeTruthy()
})

it("keeps PIN setup behind the backup prompt for an unlinked account", () => {
  const screen = renderSettings()
  fireEvent.press(screen.getByRole("switch", { name: en.SecurityScreen.pinTitle() }))
  expect(screen.getByText(en.UpgradeAccountModal.title())).toBeTruthy()
  expect(mockNavigate).not.toHaveBeenCalled()
})

it("opens existing PIN setup when a contact is registered", () => {
  mockContact = true
  const screen = renderSettings()
  fireEvent.press(screen.getByRole("switch", { name: en.SecurityScreen.pinTitle() }))
  expect(mockNavigate).toHaveBeenCalledWith("pin", {
    screenPurpose: PinScreenPurpose.SetPin,
  })
})
