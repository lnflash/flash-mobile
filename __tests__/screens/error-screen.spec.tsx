// The crash screen: nothing above it catches a throw, so its buttons must work
// whatever happens to the show around them.
import React from "react"
import { Alert } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import * as Reanimated from "react-native-reanimated"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { FACE_MS, LEAVE_MS } from "@app/screens/error-screen/config"
import { ErrorScreen } from "@app/screens/error-screen/error-screen"

const mockLogout = jest.fn()
const mockUnsaved = jest.fn()
const mockRecordError = jest.fn()
const mockCopy = jest.fn()
const mockContact = jest.fn()
let mockReduceMotion: boolean | null = false
let mockArtThrows = false

jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"))
jest.mock("@app/hooks/use-reduce-motion", () => ({
  useReduceMotion: () => mockReduceMotion,
}))
jest.mock("@app/screens/error-screen/crash-props", () => {
  const actual = jest.requireActual("@app/screens/error-screen/crash-props")
  return {
    ...actual,
    Rays: () => {
      if (mockArtThrows) throw new Error("no art")
      return null
    },
  }
})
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
  default: (props: object) => {
    mockContact(props)
    return null
  },
  SupportChannels: { Mattermost: "mattermost", StatusPage: "statusPage" },
}))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock("react-native-device-info", () => ({ getReadableVersion: () => "1.0" }))
jest.mock("react-native-haptic-feedback", () => ({ trigger: jest.fn() }))
jest.mock("@react-native-clipboard/clipboard", () => ({
  setString: (text: string) => mockCopy(text),
}))
jest.mock("@react-native-firebase/crashlytics", () => ({
  getCrashlytics: () => ({ recordError: mockRecordError }),
}))

loadLocale("en")
const en = i18nObject("en")
const crash = new Error("crash")

const open = () => {
  const resetError = jest.fn()
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <ErrorScreen error={crash} resetError={resetError} />
    </ThemeProvider>,
  )
  return { ...screen, resetError }
}

beforeEach(() => {
  jest.clearAllMocks()
  mockRecordError.mockReset()
  mockReduceMotion = false
  mockArtThrows = false
})
afterEach(() => jest.useRealTimers())

it("clears at once when nothing would be lost, and asks first otherwise", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
  const screen = open()
  mockUnsaved.mockResolvedValue(true)
  fireEvent.press(screen.getByText(en.errors.clearAppData()))
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1))
  expect(alert.mock.calls[0][1]).toBe(en.AccountScreen.logoutBackupWarning())
  expect(mockLogout).not.toHaveBeenCalled()

  mockUnsaved.mockResolvedValue(false)
  fireEvent.press(screen.getByText(en.errors.clearAppData()))
  await waitFor(() => expect(screen.resetError).toHaveBeenCalledTimes(1))
  expect(mockLogout).toHaveBeenCalledTimes(1)
})

it("tries again once, after the launch", () => {
  jest.useFakeTimers()
  const screen = open()
  fireEvent.press(screen.getByTestId("crash-try-again"))
  fireEvent.press(screen.getByTestId("crash-try-again"))
  expect(screen.resetError).not.toHaveBeenCalled()
  act(() => jest.advanceTimersByTime(LEAVE_MS))
  expect(screen.resetError).toHaveBeenCalledTimes(1)
})

it("tries again at once with Reduce Motion on", () => {
  mockReduceMotion = true
  const screen = open()
  fireEvent.press(screen.getByTestId("crash-try-again"))
  expect(screen.resetError).toHaveBeenCalledTimes(1)
})

it("keeps its words and buttons when the animation or the report throws", () => {
  jest.useFakeTimers()
  jest.spyOn(console, "error").mockImplementation(() => undefined)
  mockArtThrows = true
  mockRecordError.mockImplementation(() => {
    throw new Error("no crashlytics")
  })
  const screen = open()
  expect(screen.queryByTestId("crash-stage")).toBeNull()
  expect(screen.getByText(en.errors.crashBody())).toBeTruthy()
  fireEvent.press(screen.getByTestId("crash-try-again"))
  act(() => jest.advanceTimersByTime(LEAVE_MS))
  expect(screen.resetError).toHaveBeenCalledTimes(1)
})

it("shows the error, copies it, and offers only Flash's own support", () => {
  const screen = open()
  expect(mockRecordError).toHaveBeenCalledWith(crash)
  expect(screen.queryByText("Error: crash")).toBeNull()
  fireEvent.press(screen.getByText(en.errors.showError()))
  expect(screen.getByText("Error: crash")).toBeTruthy()
  fireEvent.press(screen.getByText(en.AccountScreen.copy()))
  expect(mockCopy.mock.calls[0][0]).toContain("Error: crash")
  expect(screen.getByText(en.errors.crashCopied())).toBeTruthy()

  fireEvent.press(screen.getByTestId("crash-contact"))
  expect(mockContact.mock.calls.pop()?.[0]).toMatchObject({
    isVisible: true,
    supportChannelsToHide: ["mattermost", "statusPage"],
  })
})

it("answers pokes, and settles back to dizzy", () => {
  jest.useFakeTimers()
  const screen = open()
  const poke = () => fireEvent.press(screen.getByTestId("crash-bolt"))
  const words = [
    en.errors.crashOuch(),
    en.errors.crashHey(),
    en.errors.crashTickles(),
    en.errors.crashAgain(),
    en.errors.crashCharged(),
    en.errors.crashOuch(),
  ]
  for (const said of words) {
    poke()
    expect(screen.getByText(said)).toBeTruthy()
  }
  act(() => jest.advanceTimersByTime(FACE_MS))
  expect(screen.queryByText(en.errors.crashOuch())).toBeNull()
})

it("stops moving when Reduce Motion is switched on while it shows", () => {
  const cancel = jest.spyOn(Reanimated, "cancelAnimation")
  const ui = (
    <ThemeProvider theme={createTheme({})}>
      <ErrorScreen error={crash} resetError={jest.fn()} />
    </ThemeProvider>
  )
  const screen = render(ui)
  expect(cancel).not.toHaveBeenCalled()
  mockReduceMotion = true
  screen.rerender(
    React.cloneElement(
      ui,
      { key: ui.key },
      <ErrorScreen error={crash} resetError={jest.fn()} />,
    ),
  )
  expect(cancel).toHaveBeenCalledTimes(1)
})
