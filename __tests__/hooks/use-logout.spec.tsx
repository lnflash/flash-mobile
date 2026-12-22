/**
 * useLogout — signing out clears the phone whatever the server says, the lock
 * goes last, and an expired session alone clears nothing: clean-up deletes the
 * Bitcoin wallet's recovery phrase.
 *
 * cleanUp must wipe the ENG-608 ID captures from disk.
 *
 * `resetAccountUpgrade` drops every path the slice held, so if the files are
 * still under <documents>/idv/ nothing references them again: photos of a
 * government ID left in an iOS-backed-up directory for the next account on
 * the phone. The directory has to go, and it has to go before the slice
 * forgets it existed.
 */
import { renderHook, act } from "@testing-library/react-native"
import { homeActivityMemory } from "@app/screens/home-screen/activity-memory"

const mockDispatch = jest.fn()
const mockResetState = jest.fn()
const mockResetFlashcard = jest.fn()
const mockForgetCashuCard = jest.fn()
const mockCacheReset = jest.fn(() => Promise.resolve())
const mockDisconnect = jest.fn(() => Promise.resolve())
const mockRemoveIdentityDir = jest.fn(() => Promise.resolve())
const mockMutate = jest.fn()
const mockGetToken = jest.fn()
const mockSaveSignedOutState = jest.fn()
const mockRemovePin = jest.fn()
const mockResetCredentials = jest.fn()

jest.mock("@app/store/redux", () => ({
  useAppDispatch: () => mockDispatch,
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ resetState: mockResetState }),
  saveSignedOutState: () => mockSaveSignedOutState(),
}))
jest.mock("@app/hooks/useFlashcard", () => ({
  useFlashcard: () => ({
    resetFlashcard: mockResetFlashcard,
    forgetCashuCard: mockForgetCashuCard,
  }),
}))
const mockClearUsdtReceipts = jest.fn(async () => undefined)
const mockStopUsdtLockScreens = jest.fn(async () => undefined)
const mockClearUsdtSends = jest.fn(async () => undefined)
jest.mock("@app/screens/usdt-receive/connected", () => ({
  clearUsdtReceiptsOnLogout: () => mockClearUsdtReceipts(),
}))
jest.mock("@app/screens/usdt-receive/usdt-lock-screen", () => ({
  stopAllUsdtLockScreens: () => mockStopUsdtLockScreens(),
}))
jest.mock("@app/screens/usdt-send/usdt-send-store", () => ({
  clearUsdtSendsOnLogout: () => mockClearUsdtSends(),
}))
jest.mock("@apollo/client", () => ({
  useApolloClient: () => ({ cache: { reset: mockCacheReset }, mutate: mockMutate }),
}))
jest.mock("@app/graphql/generated", () => ({
  UserLogoutDocument: "UserLogoutDocument",
}))
jest.mock("@app/utils/breez-sdk", () => ({
  disconnectToSDK: () => mockDisconnect(),
}))
jest.mock("@app/utils/identity-files", () => ({
  removeIdentityDir: () => mockRemoveIdentityDir(),
}))
jest.mock("@app/utils/storage/secureStorage", () => ({
  __esModule: true,
  default: {
    removeIsBiometricsEnabled: jest.fn(() => Promise.resolve()),
    removePin: () => mockRemovePin(),
    removePinAttempts: jest.fn(() => Promise.resolve()),
  },
}))

jest.mock("@react-native-firebase/messaging", () => ({
  getMessaging: () => ({ getToken: () => mockGetToken() }),
}))
jest.mock("react-native-keychain", () => ({
  resetInternetCredentials: (...args: unknown[]) => mockResetCredentials(...args),
}))

import useLogout from "@app/hooks/use-logout"

beforeEach(() => {
  jest.clearAllMocks()
  mockDispatch.mockReset()
  mockRemoveIdentityDir.mockImplementation(() => Promise.resolve())
  mockDisconnect.mockImplementation(() => Promise.resolve())
  mockGetToken.mockResolvedValue("push-token")
  mockMutate.mockResolvedValue({ data: { userLogout: { success: true, errors: [] } } })
  mockSaveSignedOutState.mockResolvedValue(true)
  mockRemovePin.mockResolvedValue(true)
  mockResetCredentials.mockResolvedValue(undefined)
})

afterEach(() => {
  jest.useRealTimers()
})

const never = () =>
  new Promise<never>(() => {
    // Never settles.
  })

const expectPhoneCleared = () => {
  expect(mockDisconnect).toHaveBeenCalledTimes(1)
  expect(mockResetState).toHaveBeenCalledTimes(1)
  expect(mockSaveSignedOutState).toHaveBeenCalled()
  expect(mockRemovePin).toHaveBeenCalledTimes(1)
}

const expectNothingCleared = () => {
  expect(mockDisconnect).not.toHaveBeenCalled()
  expect(mockResetState).not.toHaveBeenCalled()
  expect(mockRemovePin).not.toHaveBeenCalled()
}

describe("useLogout logout", () => {
  const serverSays: [string, () => void][] = [
    ["agrees", () => undefined],
    ["cannot be reached", () => mockMutate.mockRejectedValue(new Error("offline"))],
    ["never answers", () => mockMutate.mockImplementation(never)],
    [
      "refuses",
      () =>
        mockMutate.mockResolvedValue({
          data: { userLogout: { success: false, errors: [{ message: "no" }] } },
        }),
    ],
  ]
  serverSays.forEach(([name, arrange]) =>
    it(`clears the phone when the server ${name}`, async () => {
      arrange()
      const { result } = renderHook(() => useLogout())
      await act(async () => {
        await result.current.logout(true)
      })
      expectPhoneCleared()
      expect(mockResetCredentials).toHaveBeenCalledWith({ server: "device-account" })
      expect(mockMutate).toHaveBeenCalledWith(
        expect.objectContaining({ variables: { input: { deviceToken: "push-token" } } }),
      )
    }),
  )

  it("clears the phone and still ends the session without a push token", async () => {
    mockGetToken.mockRejectedValue(new Error("no push token"))
    const { result } = renderHook(() => useLogout())
    await act(async () => {
      await result.current.logout()
    })
    expectPhoneCleared()
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { input: { deviceToken: "" } } }),
    )
  })

  it("goes on when one step fails and another hangs", async () => {
    jest.useFakeTimers()
    mockDisconnect.mockRejectedValue(new Error("no network"))
    mockRemoveIdentityDir.mockImplementation(never)
    const { result } = renderHook(() => useLogout())
    await act(async () => {
      const done = result.current.logout()
      await jest.advanceTimersByTimeAsync(5000)
      await done
    })
    expectPhoneCleared()
  })

  it("takes the lock off last, once the session is off the disk", async () => {
    let saved: (ok: boolean) => void = () => undefined
    mockSaveSignedOutState.mockReturnValue(
      new Promise<boolean>((resolve) => {
        saved = resolve
      }),
    )
    const { result } = renderHook(() => useLogout())
    let done: Promise<void> = Promise.resolve()
    await act(async () => {
      done = result.current.logout()
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
    })
    expect(mockDisconnect).toHaveBeenCalledTimes(1)
    expect(mockSaveSignedOutState).toHaveBeenCalledTimes(1)
    expect(mockRemovePin).not.toHaveBeenCalled()
    await act(async () => {
      saved(true)
      await done
    })
    expect(mockRemovePin).toHaveBeenCalledTimes(1)
  })

  it("keeps the lock when the session cannot be taken off the disk", async () => {
    mockSaveSignedOutState.mockResolvedValue(false)
    const { result } = renderHook(() => useLogout())
    await act(async () => {
      await result.current.logout()
    })
    expect(mockSaveSignedOutState).toHaveBeenCalledTimes(2)
    expect(mockRemovePin).not.toHaveBeenCalled()
  })
})

describe("useLogout logoutIfServerConfirms", () => {
  const serverSays: [string, () => void][] = [
    ["cannot be reached", () => mockMutate.mockRejectedValue(new Error("401"))],
    [
      "refuses",
      () => mockMutate.mockResolvedValue({ data: { userLogout: { success: false } } }),
    ],
  ]
  serverSays.forEach(([name, arrange]) =>
    it(`clears nothing when the server ${name}`, async () => {
      arrange()
      const { result } = renderHook(() => useLogout())
      await act(async () => {
        await result.current.logoutIfServerConfirms()
      })
      expectNothingCleared()
    }),
  )

  it("clears the phone when the server ended the session", async () => {
    const { result } = renderHook(() => useLogout())
    await act(async () => {
      await result.current.logoutIfServerConfirms()
    })
    expectPhoneCleared()
  })
})

describe("useLogout cleanUp", () => {
  it("wipes the idv directory before the slice forgets the captures", async () => {
    const order: string[] = []
    mockRemoveIdentityDir.mockImplementation(() => {
      order.push("removeIdentityDir")
      return Promise.resolve()
    })
    mockDispatch.mockImplementation((action: { type: string }) => {
      order.push(action.type)
    })

    const { result } = renderHook(() => useLogout())
    await act(async () => {
      await result.current.cleanUp()
    })

    expect(mockRemoveIdentityDir).toHaveBeenCalledTimes(1)
    expect(order.indexOf("removeIdentityDir")).toBeGreaterThanOrEqual(0)
    expect(order.indexOf("removeIdentityDir")).toBeLessThan(
      order.indexOf("accountUpgrade/resetAccountUpgrade"),
    )
    expect(mockResetState).toHaveBeenCalledTimes(1)
    expect(mockResetFlashcard).toHaveBeenCalledTimes(1)
  })

  it("clears USDT receipts, sends and lock-screen activities, so the next account sees none", async () => {
    const { result } = renderHook(() => useLogout())
    await act(async () => {
      await result.current.cleanUp()
    })

    expect(mockStopUsdtLockScreens).toHaveBeenCalledTimes(1)
    expect(mockClearUsdtReceipts).toHaveBeenCalledTimes(1)
    expect(mockClearUsdtSends).toHaveBeenCalledTimes(1)
  })

  it("closes Home's recent activity, so the next person starts with it closed (ENG-931)", async () => {
    homeActivityMemory.open = true
    const { result } = renderHook(() => useLogout())
    await act(async () => {
      await result.current.cleanUp()
    })
    expect(homeActivityMemory.open).toBe(false)
  })

  it("forgets every Cashu card this phone read, so the next account starts with none (ENG-616)", async () => {
    const { result } = renderHook(() => useLogout())
    await act(async () => {
      await result.current.cleanUp()
    })

    // The card on screen, and the persisted record of every card read.
    expect(mockForgetCashuCard).toHaveBeenCalledTimes(1)
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "flashcardV2/resetFlashcardV2" }),
    )
  })
})
