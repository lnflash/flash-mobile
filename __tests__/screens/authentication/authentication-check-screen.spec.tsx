// The launch gate: the PIN or biometric screen comes from what the phone keeps
// and never waits for the server; without a lock, the account decides.
import React from "react"
import { act, render } from "@testing-library/react-native"

import { AuthenticationCheckScreen } from "@app/screens/authentication-screen/authentication-check-screen"

let mockIsAuthed = true
let mockAuth: { data?: unknown; loading: boolean } = { loading: true }
const mockSetAppUnlocked = jest.fn()
const mockPin = jest.fn()
const mockBiometrics = jest.fn()
const mockSensor = jest.fn()

jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => mockIsAuthed }))
jest.mock("@app/navigation/navigation-container-wrapper", () => ({
  useAuthenticationContext: () => ({ setAppUnlocked: mockSetAppUnlocked }),
}))
jest.mock("@app/graphql/generated", () => ({ useAuthQuery: () => mockAuth }))
jest.mock("@app/utils/storage/secureStorage", () => ({
  __esModule: true,
  default: {
    getIsPinEnabled: () => mockPin(),
    getIsBiometricsEnabled: () => mockBiometrics(),
  },
}))
jest.mock("@app/utils/biometricAuthentication", () => ({
  __esModule: true,
  default: { isSensorAvailable: () => mockSensor() },
}))

const replace = jest.fn()
const navigation = { replace }
const element = () => (
  <AuthenticationCheckScreen navigation={navigation as never} route={{} as never} />
)
const show = async () => {
  const view = render(element())
  await act(async () => {})
  return view
}

const signedIn = { data: { me: { username: "ada" } }, loading: false }

beforeEach(() => {
  jest.clearAllMocks()
  mockIsAuthed = true
  mockAuth = { loading: true }
  mockPin.mockResolvedValue(false)
  mockBiometrics.mockResolvedValue(false)
  mockSensor.mockResolvedValue(true)
})

describe("AuthenticationCheckScreen", () => {
  it("shows the PIN screen while the server has not answered", async () => {
    mockPin.mockResolvedValue(true)
    await show()
    expect(replace).toHaveBeenCalledWith("pin", { screenPurpose: "AuthenticatePin" })
    expect(mockSetAppUnlocked).not.toHaveBeenCalled()
  })

  it("shows the biometric screen while the server has not answered", async () => {
    mockPin.mockResolvedValue(true)
    mockBiometrics.mockResolvedValue(true)
    await show()
    expect(replace).toHaveBeenCalledWith("authentication", {
      screenPurpose: "Authenticate",
      isPinEnabled: true,
    })
    expect(mockSetAppUnlocked).not.toHaveBeenCalled()
  })

  it("falls back to the PIN when the sensor is not available", async () => {
    mockPin.mockResolvedValue(true)
    mockBiometrics.mockResolvedValue(true)
    mockSensor.mockResolvedValue(false)
    await show()
    expect(replace).toHaveBeenCalledWith("pin", expect.anything())
  })

  it("never opens a locked app, however early the account answers", async () => {
    mockAuth = signedIn
    let answer: (locked: boolean) => void = () => undefined
    const pending = new Promise<boolean>((resolve) => {
      answer = resolve
    })
    mockPin.mockReturnValue(pending)
    const view = await show()
    view.rerender(element())
    expect(replace).not.toHaveBeenCalled()
    await act(async () => answer(true))
    expect(replace.mock.calls.map(([name]) => name)).toEqual(["pin"])
    expect(mockSetAppUnlocked).not.toHaveBeenCalled()
  })

  it("waits for the account when there is no lock, then opens the app", async () => {
    const view = await show()
    expect(replace).not.toHaveBeenCalled()
    mockAuth = signedIn
    view.rerender(element())
    expect(mockSetAppUnlocked).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith("Primary")
  })

  it("sends an account without a username to onboarding", async () => {
    mockAuth = { data: { me: { username: null } }, loading: false }
    await show()
    expect(replace).toHaveBeenCalledWith("UsernameSet")
    expect(mockSetAppUnlocked).not.toHaveBeenCalled()
  })

  it("does nothing while signed out", async () => {
    mockIsAuthed = false
    mockPin.mockResolvedValue(true)
    await show()
    expect(replace).not.toHaveBeenCalled()
  })
})
