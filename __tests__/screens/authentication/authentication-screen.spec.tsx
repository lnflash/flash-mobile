// "Log out" on the lock screen signs out in one tap, unless that would delete
// the only copy of the Bitcoin wallet's recovery phrase: then it asks first.
import React from "react"
import { Alert } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, waitFor } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { AuthenticationScreen } from "@app/screens/authentication-screen/authentication-screen"
import { AuthenticationScreenPurpose } from "@app/utils/enum"

const mockLogout = jest.fn()
const mockUnsaved = jest.fn()

jest.mock("@app/hooks/use-logout", () => ({
  __esModule: true,
  default: () => ({ logout: mockLogout }),
}))
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ replace: jest.fn(), navigate: jest.fn() }),
  useFocusEffect: jest.fn(),
}))
jest.mock("@app/navigation/navigation-container-wrapper", () => ({
  useAuthenticationContext: () => ({ setAppUnlocked: jest.fn() }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: {} }),
}))
jest.mock("@app/utils/recovery-phrase", () => ({
  hasUnsavedRecoveryPhrase: () => mockUnsaved(),
}))
jest.mock("@app/utils/storage/secureStorage", () => ({ __esModule: true, default: {} }))
jest.mock("@app/utils/biometricAuthentication", () => ({
  __esModule: true,
  default: { authenticate: jest.fn() },
}))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))

loadLocale("en")
const en = i18nObject("en")
let alert: jest.SpyInstance

const pressLogOut = () => {
  const route = {
    key: "authentication",
    name: "authentication",
    params: {
      screenPurpose: AuthenticationScreenPurpose.Authenticate,
      isPinEnabled: false,
    },
  } as React.ComponentProps<typeof AuthenticationScreen>["route"]
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <AuthenticationScreen route={route} />
    </ThemeProvider>,
  )
  fireEvent.press(screen.getByText(en.common.logout()))
}

beforeEach(() => {
  jest.clearAllMocks()
  mockLogout.mockResolvedValue(undefined)
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
})

it("signs out at once when nothing would be lost", async () => {
  mockUnsaved.mockResolvedValue(false)
  pressLogOut()
  await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1))
})

it("asks first when the Bitcoin wallet is not backed up", async () => {
  mockUnsaved.mockResolvedValue(true)
  pressLogOut()
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1))
  expect(alert.mock.calls[0][1]).toBe(en.AccountScreen.logoutBackupWarning())
  expect(mockLogout).not.toHaveBeenCalled()

  const buttons: { text: string; onPress?: () => void }[] = alert.mock.calls[0][2]
  buttons.find((b) => b.text === en.AccountScreen.IUnderstand())?.onPress?.()
  await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1))
})
