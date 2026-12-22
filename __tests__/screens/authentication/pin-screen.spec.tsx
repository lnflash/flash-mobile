/**
 * The app's PIN lock (ENG-934). Its keys are the eCash card PIN pad's: round
 * faces in both themes, a fade on press and no Android ripple, no Clear key,
 * and a back key read as "Delete". The PIN logic behind them is unchanged:
 * four digits unlock, a wrong PIN counts an attempt, and setting a PIN asks
 * for it twice.
 */
import * as React from "react"
import { TouchableNativeFeedback, TouchableOpacity } from "react-native"
import { Button } from "@rneui/base"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native"
import type { ReactTestInstance } from "react-test-renderer"

import { PinScreen } from "../../../app/screens/authentication-screen/pin-screen"
import { PinScreenPurpose } from "../../../app/utils/enum"
import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { styleGuideFor } from "../../../app/rne-theme/style-guide"
import appTheme from "../../../app/rne-theme/theme"

loadLocale("en")
const LL = i18nObject("en")

const mockReset = jest.fn()
const mockGoBack = jest.fn()
const mockSetAppUnlocked = jest.fn()
const mockLogout = jest.fn()
const mockGetPin = jest.fn()
const mockSetPin = jest.fn()
const mockSetPinAttempts = jest.fn()
const mockGetPinAttempts = jest.fn()
const mockUnsaved = jest.fn()

jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../../app/i18n/i18n-util").i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ reset: mockReset, goBack: mockGoBack, replace: jest.fn() }),
}))
jest.mock("@app/navigation/navigation-container-wrapper", () => ({
  useAuthenticationContext: () => ({ setAppUnlocked: mockSetAppUnlocked }),
}))
jest.mock("../../../app/hooks/use-logout", () => ({
  __esModule: true,
  default: () => ({ logout: (...args: unknown[]) => mockLogout(...args) }),
}))
jest.mock("../../../app/utils/storage/secureStorage", () => ({
  __esModule: true,
  default: {
    getPinAttemptsOrZero: () => mockGetPinAttempts(),
    getPinOrEmptyString: (...args: unknown[]) => mockGetPin(...args),
    setPin: (...args: unknown[]) => mockSetPin(...args),
    setPinAttempts: (...args: unknown[]) => mockSetPinAttempts(...args),
    resetPinAttempts: jest.fn(),
  },
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: {} }),
}))
jest.mock("@app/utils/recovery-phrase", () => ({
  hasUnsavedRecoveryPhrase: () => mockUnsaved(),
}))
jest.mock("../../../app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))

type Mode = "light" | "dark"
const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]

const show = async (screenPurpose: PinScreenPurpose, mode: Mode = "light") => {
  const route = { key: "pin", name: "pin", params: { screenPurpose } }
  render(
    <ThemeProvider
      theme={createTheme({
        mode,
        lightColors: appTheme.lightColors,
        darkColors: appTheme.darkColors,
      })}
    >
      <PinScreen route={route as React.ComponentProps<typeof PinScreen>["route"]} />
    </ThemeProvider>,
  )
  // The stored attempt count loads in an effect.
  await act(async () => {})
}

const press = (keys: string) => {
  for (const k of keys) {
    fireEvent.press(screen.getByTestId(k === "<" ? "pin-backspace" : `pin-${k}`))
  }
}

/**
 * Lets the async work a fourth digit starts finish. The keys are pressed
 * first, each in its own act, so every press sees the entry the last one left.
 */
const settle = (pressed: void) => act(async () => pressed)

const faceColours = (key: ReactTestInstance): string[] =>
  key.findAll((n) => Array.isArray(n.props.colors))[0]?.props.colors ?? []

describe("PinScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockGetPin.mockResolvedValue("1234")
    mockSetPin.mockResolvedValue(true)
    mockGetPinAttempts.mockResolvedValue(0)
    mockUnsaved.mockResolvedValue(false)
    mockSetPinAttempts.mockResolvedValue(true)
    mockLogout.mockResolvedValue(undefined)
  })

  it("draws the card pad's keys: no library Button, no ripple, no Clear, a back key read as Delete", async () => {
    await show(PinScreenPurpose.AuthenticatePin)

    expect(screen.UNSAFE_queryAllByType(Button)).toHaveLength(0)
    expect(screen.UNSAFE_queryAllByType(TouchableNativeFeedback)).toHaveLength(0)
    expect(
      screen.UNSAFE_root.findAll((n) => n.props.android_ripple !== undefined),
    ).toHaveLength(0)
    expect(
      screen
        .UNSAFE_getAllByType(TouchableOpacity)
        .map((t) => t.props.testID)
        .sort(),
    ).toEqual([...DIGITS, "backspace"].map((id) => `pin-${id}`).sort())

    expect(screen.queryByTestId("pin-clear")).toBeNull()
    expect(screen.getByTestId("pin-empty")).toBeTruthy()
    const back = screen.getByTestId("pin-backspace")
    expect(back.props.accessibilityRole).toBe("button")
    expect(back.props.accessibilityLabel).toBe("Delete")
    expect(screen.getByText("⌫")).toBeTruthy()
  })
  ;(["light", "dark"] as const).forEach((mode) => {
    it(`every digit key has a face in ${mode} mode`, async () => {
      await show(PinScreenPurpose.AuthenticatePin, mode)
      const look = styleGuideFor(mode).secondaryButton.surface
      const expected = look.fill ? [look.fill] : look.gradient?.colors ?? []
      expect(expected.length).toBeGreaterThan(0)
      DIGITS.forEach((d) => {
        const key = screen.getByTestId(`pin-${d}`)
        expect(key.props.accessibilityLabel).toBe(d)
        expect(faceColours(key)).toEqual(expected)
      })
    })
  })

  it("unlocks on the stored PIN, typed with a digit deleted on the way", async () => {
    await show(PinScreenPurpose.AuthenticatePin)

    press("129<")
    expect(mockGetPin).not.toHaveBeenCalled()
    await settle(press("34"))

    await waitFor(() => expect(mockSetAppUnlocked).toHaveBeenCalledTimes(1))
    expect(mockGetPin).toHaveBeenCalledTimes(1)
    expect(mockReset).toHaveBeenCalledWith({ index: 0, routes: [{ name: "Primary" }] })
  })

  it("a wrong PIN counts an attempt and clears the entry for the next try", async () => {
    await show(PinScreenPurpose.AuthenticatePin)

    await settle(press("5555"))
    await waitFor(() =>
      expect(
        screen.getByText(LL.PinScreen.attemptsRemaining({ attemptsRemaining: 2 })),
      ).toBeTruthy(),
    )
    expect(mockSetPinAttempts).toHaveBeenCalledWith("1")
    expect(mockSetAppUnlocked).not.toHaveBeenCalled()

    // Delete on an empty entry is harmless, and four new digits are a new try.
    press("<")
    await settle(press("1234"))
    await waitFor(() => expect(mockSetAppUnlocked).toHaveBeenCalledTimes(1))
  })

  it("before the last attempt, warns that a wallet with no backup would be deleted", async () => {
    mockUnsaved.mockResolvedValue(true)
    mockGetPinAttempts.mockResolvedValue(1)
    await show(PinScreenPurpose.AuthenticatePin)
    expect(screen.queryByText(LL.PinScreen.lastAttemptBackupWarning())).toBeNull()

    await settle(press("5555"))
    expect(screen.getByText(LL.PinScreen.oneAttemptRemaining())).toBeTruthy()
    expect(screen.getByText(LL.PinScreen.lastAttemptBackupWarning())).toBeTruthy()
  })

  it("repeats the warning when the app is opened again on the last attempt", async () => {
    mockUnsaved.mockResolvedValue(true)
    mockGetPinAttempts.mockResolvedValue(2)
    await show(PinScreenPurpose.AuthenticatePin)
    expect(screen.getByText(LL.PinScreen.lastAttemptBackupWarning())).toBeTruthy()
  })

  it("says nothing about the wallet when it is backed up", async () => {
    mockGetPinAttempts.mockResolvedValue(2)
    await show(PinScreenPurpose.AuthenticatePin)
    expect(screen.getByText(LL.PinScreen.oneAttemptRemaining())).toBeTruthy()
    expect(screen.queryByText(LL.PinScreen.lastAttemptBackupWarning())).toBeNull()
  })

  it("the third wrong PIN is stored before anything is cleared", async () => {
    mockGetPinAttempts.mockResolvedValue(2)
    let stored: (ok: boolean) => void = () => undefined
    mockSetPinAttempts.mockReturnValue(
      new Promise<boolean>((resolve) => {
        stored = resolve
      }),
    )
    await show(PinScreenPurpose.AuthenticatePin)

    await settle(press("5555"))
    expect(mockSetPinAttempts).toHaveBeenCalledWith("3")
    expect(mockLogout).not.toHaveBeenCalled()

    await act(async () => stored(true))
    expect(mockLogout).toHaveBeenCalledWith(true)
    expect(screen.getByText(LL.PinScreen.tooManyAttempts())).toBeTruthy()
    await waitFor(
      () =>
        expect(mockReset).toHaveBeenCalledWith({
          index: 0,
          routes: [{ name: "getStarted" }],
        }),
      { timeout: 3000 },
    )
    expect(mockSetAppUnlocked).not.toHaveBeenCalled()
  })

  it("finishes a lockout the app was closed on, and takes no further PIN", async () => {
    mockGetPinAttempts.mockResolvedValue(3)
    await show(PinScreenPurpose.AuthenticatePin)
    expect(mockLogout).toHaveBeenCalledTimes(1)

    await settle(press("1234"))
    expect(mockLogout).toHaveBeenCalledTimes(1)
    expect(mockSetAppUnlocked).not.toHaveBeenCalled()
  })

  it("a PIN typed before the stored count is read still counts from it", async () => {
    mockGetPinAttempts.mockReturnValueOnce(
      new Promise(() => {
        // Never settles.
      }),
    )
    mockGetPinAttempts.mockResolvedValue(2)
    await show(PinScreenPurpose.AuthenticatePin)
    await settle(press("5555"))
    expect(mockLogout).toHaveBeenCalledWith(true)
  })

  it("setting a PIN asks for it twice, then stores it", async () => {
    await show(PinScreenPurpose.SetPin)
    expect(screen.getByText(LL.PinScreen.setPin())).toBeTruthy()

    await settle(press("2580"))
    expect(screen.getByText(LL.PinScreen.verifyPin())).toBeTruthy()
    expect(mockSetPin).not.toHaveBeenCalled()

    await settle(press("2580"))
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(mockSetPin).toHaveBeenCalledWith("2580")
  })
})
