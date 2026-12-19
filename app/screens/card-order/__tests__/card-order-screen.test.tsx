// The order screen around its WebView: what it does with the WebView's events,
// Back, the keyboard and the pay hand-off. The WebView is a stand-in that
// keeps the props the screen passes, so a test can fire its events.
import React from "react"
import { BackHandler, Platform, StyleSheet } from "react-native"
import { act, fireEvent, render, screen } from "@testing-library/react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"

import appTheme from "@app/rne-theme/theme"
import { Animated } from "@app/hooks/use-keyboard-padding"

import { INJECT_BACK, buildCardOrderUrl } from "../card-order-bridge"
import { BACK_ANSWER_MS, CardOrderScreen } from "../card-order-screen"

type Handler = (event: unknown) => void

const mockWebViewProps: { current: Record<string, unknown> | null } = { current: null }
const mockWebViewMounts = { count: 0 }
const mockWebViewHandle = {
  injectJavaScript: jest.fn(),
  stopLoading: jest.fn(),
}
const mockOnPay = jest.fn()
const mockMarkHandOffPaid = jest.fn()
const mockKeyboardPadding = jest.fn((_appliedBottomInset: number) => ({
  paddingBottom: 0,
}))
const mockBuildUrl: { override: string | null } = { override: null }

jest.mock("react-native-webview", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mockReact = require("react")
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { View: MockView } = require("react-native")
  const WebView = mockReact.forwardRef(
    (props: Record<string, unknown>, ref: React.Ref<unknown>) => {
      mockReact.useImperativeHandle(ref, () => mockWebViewHandle)
      mockReact.useEffect(() => {
        mockWebViewMounts.count += 1
      }, [])
      mockWebViewProps.current = props
      return mockReact.createElement(MockView, { testID: "card-order-webview" })
    },
  )
  return { WebView }
})

jest.mock("@app/hooks/use-keyboard-padding", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mockReact = require("react")
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { View: MockView } = require("react-native")
  // Its own type, so a test can find the screen's container by it.
  const MockAnimatedView = (props: Record<string, unknown>) =>
    mockReact.createElement(MockView, props)
  return {
    Animated: { View: MockAnimatedView },
    useKeyboardPaddingStyle: (appliedBottomInset: number) =>
      mockKeyboardPadding(appliedBottomInset),
  }
})

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}))

jest.mock("@react-navigation/native", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mockReact = require("react")
  return {
    ...jest.requireActual("@react-navigation/native"),
    useFocusEffect: (effect: () => void | (() => void)) =>
      mockReact.useEffect(effect, [effect]),
  }
})

jest.mock("@app/components/screen", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { View: MockView } = require("react-native")
  return { Screen: MockView }
})

jest.mock("@app/components/style-guide", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { View: MockView } = require("react-native")
  return { Surface: MockView }
})

jest.mock("@app/components/buttons", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mockReact = require("react")
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Pressable, Text: MockText } = require("react-native")
  return {
    PrimaryBtn: ({ label, onPress }: { label: string; onPress: () => void }) =>
      mockReact.createElement(
        Pressable,
        { onPress, testID: "card-order-retry" },
        mockReact.createElement(MockText, null, label),
      ),
  }
})

jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: "Main" } } }),
}))

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({
    LL: {
      CardOrderScreen: {
        loading: () => "Opening",
        error: () => "We could not open the order page.",
        retry: () => "Try again",
        myOrders: () => "My card orders",
      },
    },
  }),
}))

const mockAuth: { email: string | undefined; verified: boolean } = {
  email: undefined,
  verified: true,
}
const mockCountry: { code: string | undefined } = { code: undefined }
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useAuthQuery: () => ({
    data: mockAuth.email
      ? { me: { email: { address: mockAuth.email, verified: mockAuth.verified } } }
      : undefined,
  }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("react-native-localize", () => ({ getCountry: () => mockCountry.code }))

jest.mock("../use-card-order-pay", () => ({
  ...jest.requireActual("../use-card-order-pay"),
  useCardOrderPay: () => ({ onPay: mockOnPay, markHandOffPaid: mockMarkHandOffPaid }),
}))

jest.mock("../card-order-bridge", () => {
  const actual = jest.requireActual("../card-order-bridge")
  return {
    ...actual,
    buildCardOrderUrl: (args: { theme: "light" | "dark"; orderId?: string }) =>
      mockBuildUrl.override ?? actual.buildCardOrderUrl(args),
  }
})

const PAGE = buildCardOrderUrl({ theme: "light" })
const INVOICE = "lnbc2500n1p" + "q".repeat(40)
const ORDER_ID = "ord_AB-12"
const ERROR_TEXT = "We could not open the order page."

const makeNavigation = () => {
  const listeners: Record<string, Array<() => void>> = {}
  return {
    goBack: jest.fn(),
    navigate: jest.fn(),
    setOptions: jest.fn(),
    setParams: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn((event: string, listener: () => void) => {
      listeners[event] = [...(listeners[event] ?? []), listener]
      return jest.fn()
    }),
    // Another screen opened on top of this one.
    blur: (): void => {
      act(() => {
        ;(listeners.blur ?? []).forEach((listener: () => void) => listener())
      })
    },
  }
}

type Navigation = ReturnType<typeof makeNavigation>

const renderScreen = (params?: { checkOrder?: boolean; orderId?: string }) => {
  const navigation = makeNavigation()
  const view = render(
    <ThemeProvider
      theme={createTheme({
        mode: "light",
        lightColors: appTheme.lightColors,
        darkColors: appTheme.darkColors,
      })}
    >
      <CardOrderScreen
        {...({
          navigation,
          route: { key: "CardOrder-1", name: "CardOrder", params },
        } as unknown as React.ComponentProps<typeof CardOrderScreen>)}
      />
    </ThemeProvider>,
  )
  return { navigation, view }
}

const fire = (name: string, event: unknown): void => {
  act(() => {
    const handler = mockWebViewProps.current?.[name] as Handler | undefined
    if (!handler) throw new Error(`the WebView has no ${name}`)
    handler(event)
  })
}

const loaded = (url: string = PAGE): void =>
  fire("onNavigationStateChange", { url, loading: false })

const message = (body: Record<string, unknown>): void =>
  fire("onMessage", {
    nativeEvent: { url: PAGE, data: JSON.stringify({ v: 1, ...body }) },
  })

// The header's Back, as the navigator would render it.
const pressHeaderBack = (navigation: Navigation): void => {
  const calls = navigation.setOptions.mock.calls as unknown as Array<
    [{ headerLeft: (props: Record<string, unknown>) => React.ReactElement }]
  >
  const options = calls[calls.length - 1][0]
  const button = options.headerLeft({ canGoBack: true })
  act(() => {
    ;(button.props as { onPress: () => void }).onPress()
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockWebViewProps.current = null
  mockWebViewMounts.count = 0
  mockBuildUrl.override = null
  mockKeyboardPadding.mockImplementation(() => ({ paddingBottom: 0 }))
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe("CardOrderScreen: keyboard accessory bar", () => {
  it("hides the iOS keyboard accessory bar", () => {
    renderScreen()
    expect(mockWebViewProps.current?.hideKeyboardAccessoryView).toBe(true)
  })
})

describe("CardOrderScreen: a failed load keeps the error view (finding 3)", () => {
  it("shows Try again when onError is followed by onLoadEnd, as the library does", () => {
    renderScreen()
    act(() => {
      const props = mockWebViewProps.current as Record<string, Handler>
      props.onError({ nativeEvent: { code: -2, description: "offline" } })
      props.onLoadEnd({ nativeEvent: {} })
    })
    expect(screen.getByText(ERROR_TEXT)).toBeTruthy()
    expect(screen.queryByTestId("card-order-webview")).toBeNull()
  })

  it("shows Try again for an HTTP error followed by onLoadEnd", () => {
    renderScreen()
    act(() => {
      const props = mockWebViewProps.current as Record<string, Handler>
      props.onHttpError({ nativeEvent: { statusCode: 502 } })
      props.onLoadEnd({ nativeEvent: {} })
    })
    expect(screen.getByText(ERROR_TEXT)).toBeTruthy()
  })

  it("Try again opens the page again, and a good load stays open", () => {
    renderScreen()
    fire("onError", { nativeEvent: {} })
    fireEvent.press(screen.getByTestId("card-order-retry"))
    expect(screen.queryByText(ERROR_TEXT)).toBeNull()
    fire("onLoadEnd", { nativeEvent: {} })
    expect(screen.getByTestId("card-order-webview")).toBeTruthy()
  })
})

describe("CardOrderScreen: Back never traps the person (finding 4)", () => {
  it("in the error state, header Back leaves even after the page said it could go back", () => {
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    fire("onError", { nativeEvent: {} })
    pressHeaderBack(navigation)
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
    expect(mockWebViewHandle.injectJavaScript).not.toHaveBeenCalled()
  })

  it("in the error state, Android's hardware Back leaves", () => {
    const os = jest.replaceProperty(Platform, "OS", "android")
    const handlers: Array<() => boolean | null | undefined> = []
    jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((_event: string, handler: () => boolean | null | undefined) => {
        handlers.push(handler)
        return { remove: jest.fn() }
      })
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    fire("onError", { nativeEvent: {} })
    act(() => {
      handlers[handlers.length - 1]()
    })
    os.restore()
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
    expect(mockWebViewHandle.injectJavaScript).not.toHaveBeenCalled()
  })

  it("Try again forgets the page's back history", () => {
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    fire("onError", { nativeEvent: {} })
    fireEvent.press(screen.getByTestId("card-order-retry"))
    pressHeaderBack(navigation)
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
    expect(mockWebViewHandle.injectJavaScript).not.toHaveBeenCalled()
  })

  it("leaves when the page does not answer Back within the wait", () => {
    jest.useFakeTimers()
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    pressHeaderBack(navigation)
    expect(mockWebViewHandle.injectJavaScript).toHaveBeenCalledWith(INJECT_BACK)
    expect(navigation.goBack).not.toHaveBeenCalled()
    act(() => {
      jest.advanceTimersByTime(BACK_ANSWER_MS)
    })
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
  })

  it("stays when the page answers Back with a nav message", () => {
    jest.useFakeTimers()
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    pressHeaderBack(navigation)
    message({ type: "nav", canGoBack: false })
    act(() => {
      jest.advanceTimersByTime(BACK_ANSWER_MS * 2)
    })
    expect(navigation.goBack).not.toHaveBeenCalled()
  })

  it("clears the wait when the screen unmounts", () => {
    jest.useFakeTimers()
    const { navigation, view } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    pressHeaderBack(navigation)
    view.unmount()
    act(() => {
      jest.advanceTimersByTime(BACK_ANSWER_MS * 2)
    })
    expect(navigation.goBack).not.toHaveBeenCalled()
  })

  it("clears the wait when a payment starts, so it cannot close the send flow", () => {
    jest.useFakeTimers()
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    pressHeaderBack(navigation)
    message({ type: "pay", orderId: ORDER_ID, invoice: INVOICE })
    expect(mockOnPay).toHaveBeenCalledWith(INVOICE, ORDER_ID)
    act(() => {
      jest.advanceTimersByTime(BACK_ANSWER_MS * 2)
    })
    expect(navigation.goBack).not.toHaveBeenCalled()
  })

  it("clears the wait when the screen loses focus", () => {
    jest.useFakeTimers()
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    pressHeaderBack(navigation)
    navigation.blur()
    act(() => {
      jest.advanceTimersByTime(BACK_ANSWER_MS * 2)
    })
    expect(navigation.goBack).not.toHaveBeenCalled()
  })

  it("clears the wait when an allowed page loads after Back", () => {
    jest.useFakeTimers()
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    pressHeaderBack(navigation)
    fire("onNavigationStateChange", { url: PAGE, loading: true })
    act(() => {
      jest.advanceTimersByTime(BACK_ANSWER_MS * 2)
    })
    expect(navigation.goBack).not.toHaveBeenCalled()
  })
})

describe("CardOrderScreen: a refused top-level page is stopped (finding 2)", () => {
  it("stops a load the routing rule refuses and opens the order page again", () => {
    renderScreen()
    loaded()
    expect(mockWebViewMounts.count).toBe(1)
    fire("onNavigationStateChange", { url: "https://evil.example/pay", loading: true })
    expect(mockWebViewHandle.stopLoading).toHaveBeenCalledTimes(1)
    expect(mockWebViewMounts.count).toBe(2)
    expect((mockWebViewProps.current?.source as { uri: string }).uri).toBe(PAGE)
    expect(screen.queryByText(ERROR_TEXT)).toBeNull()
  })

  it("does not act on a message while a refused page is shown", () => {
    renderScreen()
    loaded()
    act(() => {
      const props = mockWebViewProps.current as Record<string, Handler>
      props.onNavigationStateChange({ url: "https://evil.example/", loading: false })
    })
    message({ type: "pay", orderId: ORDER_ID, invoice: INVOICE })
    expect(mockOnPay).not.toHaveBeenCalled()
  })

  it("shows the error view instead of reloading again when the reload is refused too", () => {
    renderScreen()
    loaded()
    fire("onNavigationStateChange", { url: "https://evil.example/", loading: true })
    fire("onNavigationStateChange", { url: "https://evil.example/", loading: true })
    expect(mockWebViewMounts.count).toBe(2)
    expect(screen.getByText(ERROR_TEXT)).toBeTruthy()
  })

  it("reloads again after the order page loaded in between", () => {
    renderScreen()
    loaded()
    fire("onNavigationStateChange", { url: "https://evil.example/", loading: true })
    loaded()
    fire("onNavigationStateChange", { url: "https://evil.example/", loading: true })
    expect(mockWebViewMounts.count).toBe(3)
    expect(screen.queryByText(ERROR_TEXT)).toBeNull()
  })

  it("shows the error view when the order address itself fails the rule", () => {
    renderScreen()
    loaded()
    mockBuildUrl.override = "https://example.com/cards/"
    fire("onNavigationStateChange", { url: "https://evil.example/", loading: true })
    expect(mockWebViewMounts.count).toBe(1)
    expect(screen.getByText(ERROR_TEXT)).toBeTruthy()
  })

  it("leaves about:blank and the order page alone", () => {
    renderScreen()
    fire("onNavigationStateChange", { url: "about:blank", loading: true })
    loaded()
    expect(mockWebViewHandle.stopLoading).not.toHaveBeenCalled()
    expect(mockWebViewMounts.count).toBe(1)
  })
})

describe("CardOrderScreen: messages while another screen is on top (finding 7)", () => {
  it("ignores close and pay while the screen is not focused, and still reads nav", () => {
    const { navigation } = renderScreen()
    loaded()
    navigation.isFocused.mockReturnValue(false)
    message({ type: "close" })
    message({ type: "pay", orderId: ORDER_ID, invoice: INVOICE })
    message({ type: "nav", canGoBack: true })
    expect(navigation.goBack).not.toHaveBeenCalled()
    expect(mockOnPay).not.toHaveBeenCalled()
    navigation.isFocused.mockReturnValue(true)
    pressHeaderBack(navigation)
    expect(mockWebViewHandle.injectJavaScript).toHaveBeenCalledWith(INJECT_BACK)
  })

  it("ignores a pay that arrives after the buyer closed the screen", () => {
    const { navigation } = renderScreen()
    loaded()
    message({ type: "close" })
    message({ type: "pay", orderId: ORDER_ID, invoice: INVOICE })
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
    expect(mockOnPay).not.toHaveBeenCalled()
  })

  it("acts on close and pay while focused", () => {
    const { navigation } = renderScreen()
    loaded()
    message({ type: "pay", orderId: ORDER_ID, invoice: INVOICE })
    message({ type: "close" })
    expect(mockOnPay).toHaveBeenCalledWith(INVOICE, ORDER_ID)
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
  })
})

describe("CardOrderScreen: the paid return marks the order (finding 6)", () => {
  it("marks the hand-off paid when Done brings the person back", () => {
    const { navigation } = renderScreen({ checkOrder: true })
    expect(mockMarkHandOffPaid).toHaveBeenCalledTimes(1)
    expect(navigation.setParams).toHaveBeenCalledWith({ checkOrder: undefined })
  })

  it("does not mark anything on a plain return", () => {
    renderScreen()
    expect(mockMarkHandOffPaid).not.toHaveBeenCalled()
  })
})

describe("CardOrderScreen: keyboard and bottom inset (finding 5)", () => {
  it("pads by the keyboard only, given the inset Screen already applies", () => {
    renderScreen()
    expect(mockKeyboardPadding).toHaveBeenCalledWith(34)
    const container = screen.UNSAFE_getByType(Animated.View)
    expect(StyleSheet.flatten(container.props.style).paddingBottom).toBe(0)
  })

  it("lifts the page above an open keyboard", () => {
    mockKeyboardPadding.mockImplementation(() => ({ paddingBottom: 300 }))
    renderScreen()
    const container = screen.UNSAFE_getByType(Animated.View)
    expect(StyleSheet.flatten(container.props.style).paddingBottom).toBe(300)
  })
})

describe("CardOrderScreen: prefill from the app (option A)", () => {
  afterEach(() => {
    mockAuth.email = undefined
    mockAuth.verified = true
    mockCountry.code = undefined
  })

  it("hands over no email that the account has not verified", () => {
    mockAuth.email = "sample@example.com"
    mockAuth.verified = false
    renderScreen()
    loaded()
    fire("onLoadEnd", {})
    expect(mockWebViewHandle.injectJavaScript).toHaveBeenCalledWith(
      'window.fcEmbed&&window.fcEmbed.prefill&&window.fcEmbed.prefill({"savesOrders":true});true;',
    )
  })

  it("hands the page the account email and the phone region once the order page has loaded", () => {
    mockAuth.email = "sample@example.com"
    mockCountry.code = "jm"
    renderScreen()
    loaded()
    fire("onLoadEnd", {})
    expect(mockWebViewHandle.injectJavaScript).toHaveBeenCalledWith(
      'window.fcEmbed&&window.fcEmbed.prefill&&window.fcEmbed.prefill({"email":"sample@example.com","country":"JM","savesOrders":true});true;',
    )
  })

  it("hands it over again after a later full load of the order page", () => {
    mockAuth.email = "sample@example.com"
    renderScreen()
    loaded()
    fire("onLoadEnd", {})
    loaded(PAGE + "?again=1")
    fire("onLoadEnd", {})
    expect(mockWebViewHandle.injectJavaScript).toHaveBeenCalledTimes(3)
  })

  it("with nothing else to hand over, still tells the page that the app saves its orders", () => {
    renderScreen()
    loaded()
    fire("onLoadEnd", {})
    expect(mockWebViewHandle.injectJavaScript).toHaveBeenCalledWith(
      'window.fcEmbed&&window.fcEmbed.prefill&&window.fcEmbed.prefill({"savesOrders":true});true;',
    )
  })

  it("injects nothing while the WebView is not on the order page", () => {
    mockAuth.email = "sample@example.com"
    renderScreen()
    fire("onLoadEnd", {})
    expect(mockWebViewHandle.injectJavaScript).not.toHaveBeenCalled()
  })
})

describe("CardOrderScreen: orders saved on the phone", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const AsyncStorage = require("@react-native-async-storage/async-storage")
  const lastOptions = (navigation: Navigation) => {
    const calls = navigation.setOptions.mock.calls as unknown as Array<
      [{ headerRight?: () => React.ReactElement }]
    >
    return calls[calls.length - 1][0]
  }
  const flush = () =>
    act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
    })

  beforeEach(async () => {
    await AsyncStorage.clear()
  })

  it("saves a new order on the phone and then offers My card orders", async () => {
    const { navigation } = renderScreen()
    await flush()
    expect(lastOptions(navigation).headerRight).toBeUndefined()
    loaded()
    message({ type: "order", orderId: ORDER_ID })
    await flush()
    const saved = JSON.parse(await AsyncStorage.getItem("cardOrders/v1"))
    expect(saved.map((o: { id: string }) => o.id)).toEqual([ORDER_ID])
    const right = lastOptions(navigation).headerRight
    expect(right).toBeDefined()
    const button = (right as () => React.ReactElement)()
    act(() => {
      ;(button.props as { onPress: () => void }).onPress()
    })
    expect(navigation.navigate).toHaveBeenCalledWith("CardOrders")
  })

  it("opens a saved order's status page when it is given one", async () => {
    renderScreen({ orderId: ORDER_ID })
    await flush()
    expect(mockWebViewProps.current?.source).toEqual({
      uri: buildCardOrderUrl({ theme: "light", orderId: ORDER_ID }),
    })
  })

  it("keeps an order the page reports just before it closes (Back during Pay)", async () => {
    const { navigation } = renderScreen()
    loaded()
    message({ type: "nav", canGoBack: true })
    pressHeaderBack(navigation)
    expect(mockWebViewHandle.injectJavaScript).toHaveBeenCalledWith(INJECT_BACK)
    // The page answers at once and holds Back until its order is placed.
    message({ type: "nav", canGoBack: true })
    message({ type: "order", orderId: ORDER_ID })
    message({ type: "close" })
    await flush()
    const saved = JSON.parse(await AsyncStorage.getItem("cardOrders/v1"))
    expect(saved.map((o: { id: string }) => o.id)).toEqual([ORDER_ID])
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
    expect(mockOnPay).not.toHaveBeenCalled()
  })

  it("shows My card orders on a saved order's own page too", async () => {
    await AsyncStorage.setItem(
      "cardOrders/v1",
      JSON.stringify([{ id: ORDER_ID, savedAt: "2026-12-19T10:00:00Z" }]),
    )
    const { navigation } = renderScreen({ orderId: ORDER_ID })
    await flush()
    expect(lastOptions(navigation).headerRight).toBeDefined()
  })
})
