// A 401 may be a server fault. It asks for a new sign-in, but it must not run
// the sign-out that clears the phone and the Bitcoin wallet's recovery phrase.
import React from "react"
import { Alert } from "react-native"
import { render } from "@testing-library/react-native"

import { NetworkErrorComponent } from "@app/graphql/network-error-component"

let mockIsAuthed = true
const mockLogout = jest.fn()
const mockLogoutIfServerConfirms = jest.fn()
const mockClear = jest.fn()
const mockError = { statusCode: 401, message: "Unauthorized" }

jest.mock("@app/hooks/use-logout", () => ({
  __esModule: true,
  default: () => ({
    logout: mockLogout,
    logoutIfServerConfirms: mockLogoutIfServerConfirms,
  }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => mockIsAuthed }))
jest.mock("@app/graphql/network-error-context", () => ({
  useNetworkError: () => ({ networkError: mockError, clearNetworkError: mockClear }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("@app/i18n/i18n-util").i18nObject("en") }),
}))
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
jest.mock("@react-navigation/native", () => ({
  CommonActions: { reset: jest.fn() },
  useNavigation: () => ({ dispatch: jest.fn() }),
}))

let alert: jest.SpyInstance
beforeEach(() => {
  jest.clearAllMocks()
  mockIsAuthed = true
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
})

it("a 401 asks to sign in again and clears the phone only if the server confirms", () => {
  render(<NetworkErrorComponent />)
  expect(mockLogoutIfServerConfirms).toHaveBeenCalled()
  expect(mockLogout).not.toHaveBeenCalled()
  expect(alert).toHaveBeenCalledTimes(1)
})

it("a late 401 after signing out says nothing", () => {
  mockIsAuthed = false
  render(<NetworkErrorComponent />)
  expect(mockLogoutIfServerConfirms).not.toHaveBeenCalled()
  expect(alert).not.toHaveBeenCalled()
  expect(mockClear).toHaveBeenCalled()
})
