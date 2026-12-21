import React from "react"
import { act, render } from "@testing-library/react-native"

const mockNavigate = jest.fn()
let mockLocked = true
let mockAdvance = false
let mockOpenedHandler: ((m: { data?: Record<string, string> }) => void) | undefined

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}))
jest.mock("@apollo/client", () => ({ useApolloClient: () => ({}) }))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/navigation/navigation-container-wrapper", () => ({
  useAuthenticationContext: () => ({ isAppLocked: mockLocked }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { isAdvanceMode: mockAdvance },
  }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({
    LL: {
      NotificationSettingsScreen: {
        androidChannels: new Proxy({}, { get: () => () => "name" }),
      },
    },
  }),
}))
jest.mock("@app/utils/notifications", () => ({
  addDeviceToken: jest.fn(),
  hasNotificationPermission: jest.fn().mockResolvedValue(false),
}))
jest.mock("@react-native-firebase/messaging", () => ({
  getMessaging: () => ({
    onNotificationOpenedApp: (handler: typeof mockOpenedHandler) => {
      mockOpenedHandler = handler
      return () => undefined
    },
    onMessage: () => () => undefined,
    getInitialNotification: () => Promise.resolve(null),
    onTokenRefresh: () => () => undefined,
  }),
}))
jest.mock("@notifee/react-native", () => ({
  __esModule: true,
  default: {
    onForegroundEvent: () => () => undefined,
    getInitialNotification: () => Promise.resolve(null),
    createChannel: jest.fn().mockResolvedValue("id"),
    requestPermission: jest.fn(),
    displayNotification: jest.fn(),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
  EventType: { PRESS: 1 },
}))

// eslint-disable-next-line import/first
import { PushNotificationComponent } from "@app/components/push-notification/push-notification"

describe("tapping a push", () => {
  beforeEach(() => {
    jest.useFakeTimers()
    mockNavigate.mockClear()
    mockLocked = true
    mockAdvance = false
  })
  afterEach(() => jest.useRealTimers())

  it("waits for the PIN, then opens the push's screen", async () => {
    const view = render(<PushNotificationComponent />)
    await act(async () => {
      mockOpenedHandler?.({ data: { type: "security_new_sign_in" } })
    })
    act(() => jest.advanceTimersByTime(1000))
    expect(mockNavigate).not.toHaveBeenCalled()

    mockLocked = false
    view.rerender(<PushNotificationComponent />)
    act(() => jest.advanceTimersByTime(1000))
    expect(mockNavigate).toHaveBeenCalledWith("accountScreen")
  })

  it("opens the wallet's history tab in advanced mode", async () => {
    mockLocked = false
    mockAdvance = true
    render(<PushNotificationComponent />)
    await act(async () => {
      mockOpenedHandler?.({ data: { type: "paid-invoice", currency: "BTC" } })
    })
    act(() => jest.advanceTimersByTime(1000))
    expect(mockNavigate).toHaveBeenCalledWith("TransactionHistoryTabs", {
      initialRouteName: "BTCTransactionHistory",
    })
  })

  it("opens nothing for a push it does not know", async () => {
    mockLocked = false
    render(<PushNotificationComponent />)
    await act(async () => {
      mockOpenedHandler?.({ data: { type: "something_new", linkTo: "/x" } })
    })
    act(() => jest.advanceTimersByTime(1000))
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})
