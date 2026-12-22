// "Clear App Data and Logout" on the crash screen deletes the Bitcoin wallet's
// recovery phrase, so it asks first when that is the only copy.
import React from "react"
import { Alert } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, waitFor } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { ErrorScreen } from "@app/screens/error-screen/error-screen"

const mockLogout = jest.fn()
const mockUnsaved = jest.fn()

jest.mock("@app/hooks/use-logout", () => ({
  __esModule: true,
  default: () => ({ logout: mockLogout }),
}))
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { name: "Flash" } } }),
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
jest.mock("@app/components/contact-modal/contact-modal", () => ({
  __esModule: true,
  default: () => null,
}))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock("react-native-device-info", () => ({ getReadableVersion: () => "1.0" }))
jest.mock("@react-native-firebase/crashlytics", () => ({
  getCrashlytics: () => ({ recordError: jest.fn() }),
}))

loadLocale("en")
const en = i18nObject("en")

it("clears at once when nothing would be lost, and asks first otherwise", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
  const resetError = jest.fn()
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <ErrorScreen error={new Error("crash")} resetError={resetError} />
    </ThemeProvider>,
  )
  mockUnsaved.mockResolvedValue(true)
  fireEvent.press(screen.getByText(en.errors.clearAppData()))
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1))
  expect(alert.mock.calls[0][1]).toBe(en.AccountScreen.logoutBackupWarning())
  expect(mockLogout).not.toHaveBeenCalled()

  mockUnsaved.mockResolvedValue(false)
  fireEvent.press(screen.getByText(en.errors.clearAppData()))
  await waitFor(() => expect(resetError).toHaveBeenCalledTimes(1))
  expect(mockLogout).toHaveBeenCalledTimes(1)
})
