// Log out: one confirmation, then the first-run screen with a passing note,
// not a second pop-up to dismiss.
import React from "react"
import { Alert } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, waitFor } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { LogOut } from "@app/screens/settings-screen/account/settings/logout"

const mockLogout = jest.fn().mockResolvedValue(undefined)
const mockReset = jest.fn()
const mockToast = jest.fn()

jest.mock("@app/hooks/use-logout", () => ({
  __esModule: true,
  default: () => ({ logout: mockLogout }),
}))
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ reset: mockReset }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/utils/toast", () => ({
  toastShow: (...args: unknown[]) => mockToast(...args),
}))
jest.mock("@app/screens/settings-screen/account/login-methods-hook", () => ({
  useLoginMethods: () => ({
    phone: "+18765550100",
    email: undefined,
    emailVerified: false,
    bothEmailAndPhoneVerified: false,
  }),
}))

loadLocale("en")
const en = i18nObject("en")

it("asks once, logs out, and shows no second pop-up", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <LogOut />
    </ThemeProvider>,
  )
  fireEvent.press(screen.getByText(en.AccountScreen.logOutAndDeleteLocalData()))
  expect(alert).toHaveBeenCalledTimes(1)
  expect(mockLogout).not.toHaveBeenCalled()

  const buttons = alert.mock.calls[0][2] ?? []
  const confirm = buttons.find((b) => b.text === en.AccountScreen.IUnderstand())
  confirm?.onPress?.()

  await waitFor(() =>
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "getStarted" }],
    }),
  )
  expect(mockLogout).toHaveBeenCalledTimes(1)
  // Only the confirmation was an alert.
  expect(alert).toHaveBeenCalledTimes(1)
  expect(mockToast).toHaveBeenCalledTimes(1)
  const toast = mockToast.mock.calls[0][0]
  expect(toast.type).toBe("success")
  expect(toast.message(en)).toBe(en.common.loggedOut())
})
