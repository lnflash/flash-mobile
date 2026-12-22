/**
 * ENG-634: dev card links (`flash://dev/...`) never reach a route. The
 * navigation container maps ":payment" to the send screen, so a dev link it
 * let through would be read as a payment destination. These pin, in a
 * development and a release build alike, that the wrapper's linking drops a
 * dev link from `getInitialURL` and from `subscribe`, while an ordinary
 * payment link still passes.
 */
import * as React from "react"
import { Linking } from "react-native"
import { act, render } from "@testing-library/react-native"
import { LinkingOptions } from "@react-navigation/native"

import {
  NavigationContainerWrapper,
  useAuthenticationContext,
} from "../../app/navigation/navigation-container-wrapper"
import { RootStackParamList } from "../../app/navigation/stack-param-lists"
import { markAppEntered } from "../../app/navigation/app-entered"

type Linkingish = LinkingOptions<RootStackParamList>
let mockLinking: Linkingish | undefined
let mockOnStateChange: ((state: unknown) => void) | undefined

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  NavigationContainer: ({
    linking,
    onStateChange,
    children,
  }: {
    linking: Linkingish
    onStateChange?: (state: unknown) => void
    children: React.ReactNode
  }) => {
    mockLinking = linking
    mockOnStateChange = onStateChange
    return children
  },
}))
jest.mock("@rneui/themed", () => ({
  ...jest.requireActual("@rneui/themed"),
  useTheme: () => ({ theme: { mode: "light" } }),
}))
jest.mock("../../app/navigation/app-entered", () => ({ markAppEntered: jest.fn() }))
jest.mock("react-native-bootsplash", () => ({ hide: jest.fn() }))
jest.mock("@react-native-firebase/analytics", () => ({
  getAnalytics: () => ({ logScreenView: jest.fn() }),
}))
jest.mock("../../app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))

const DEV_LINKS = [
  "flash://dev/card-bridge?url=http://localhost:9876&mint=http://localhost:3338&stubPay=1",
  "flash://dev/card-tap",
  "FLASH://DEV/card-tap",
]
const PAYMENT_LINK = "flash://alice"

type Dev = { __DEV__: boolean }
const setDev = (value: boolean) => {
  ;(globalThis as unknown as Dev).__DEV__ = value
}

let unlock: (() => void | Promise<void>) | undefined
const Unlocker = () => {
  unlock = useAuthenticationContext().setAppUnlocked
  return null
}

let initialUrl: string | null = null
let urlHandler: ((event: { url: string }) => void) | undefined

beforeEach(() => {
  mockLinking = undefined
  mockOnStateChange = undefined
  unlock = undefined
  urlHandler = undefined
  initialUrl = null
  jest.spyOn(Linking, "getInitialURL").mockImplementation(async () => initialUrl)
  jest.spyOn(Linking, "addEventListener").mockImplementation(((
    _event: string,
    handler: (event: { url: string }) => void,
  ) => {
    urlHandler = handler
    return { remove: jest.fn() }
  }) as unknown as typeof Linking.addEventListener)
  jest.spyOn(console, "log").mockImplementation(() => undefined)
})

afterEach(() => {
  setDev(true)
  jest.restoreAllMocks()
})

/** Renders the wrapper unlocked, as a signed-in user past the lock screen. */
const renderUnlocked = async (): Promise<Linkingish> => {
  render(
    <NavigationContainerWrapper>
      <Unlocker />
    </NavigationContainerWrapper>,
  )
  await act(async () => {
    await unlock?.()
  })
  if (!mockLinking) throw new Error("NavigationContainer was not rendered")
  return mockLinking
}

// Plain loops rather than describe.each, as detail-amount-note.spec.tsx does:
// this repo's tsconfig types describe without .each.
const BUILDS: [string, boolean][] = [
  ["a development build", true],
  ["a release build", false],
]
BUILDS.forEach(([name, dev]) =>
  describe(`NavigationContainerWrapper linking, in ${name}`, () => {
    beforeEach(() => setDev(dev))

    it("getInitialURL drops a dev link and keeps a payment link", async () => {
      const linking = await renderUnlocked()
      for (const url of DEV_LINKS) {
        initialUrl = url
        await expect(linking.getInitialURL?.()).resolves.toBeNull()
      }
      initialUrl = PAYMENT_LINK
      await expect(linking.getInitialURL?.()).resolves.toBe(PAYMENT_LINK)
    })

    it("subscribe never hands a dev link to the navigator, and hands it a payment link", async () => {
      const linking = await renderUnlocked()
      const listener = jest.fn()
      const unsubscribe = linking.subscribe?.(listener)
      for (const url of DEV_LINKS) urlHandler?.({ url })
      expect(listener).not.toHaveBeenCalled()
      urlHandler?.({ url: PAYMENT_LINK })
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenCalledWith(PAYMENT_LINK)
      if (typeof unsubscribe === "function") unsubscribe()
    })
  }),
)

/**
 * A link that arrives while the PIN/biometric gate is on screen (a widget's
 * Scan or Receive button, a pay link from another app) must wait for the
 * unlock. Handed to the navigator at once, its screen opened over the lock
 * screen and the send flow behind it never asked for the PIN.
 */
describe("NavigationContainerWrapper linking, behind the lock screen", () => {
  const unlockNow = async () => {
    await unlock?.()
  }

  /** The navigator moving to `name`, as onStateChange reports it. */
  const goTo = (name: string) =>
    act(() => {
      mockOnStateChange?.({ index: 0, routes: [{ name }] })
    })

  const renderLocked = (): Linkingish => {
    render(
      <NavigationContainerWrapper>
        <Unlocker />
      </NavigationContainerWrapper>,
    )
    if (!mockLinking) throw new Error("NavigationContainer was not rendered")
    return mockLinking
  }

  it("holds a link that arrives on the PIN screen and opens it once the app moves on", async () => {
    const linking = renderLocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    goTo("pin")

    urlHandler?.({ url: "flash://widget/scan" })
    expect(listener).not.toHaveBeenCalled()

    // The PIN screen unlocks, then resets the stack to Primary.
    await act(async () => {
      await unlock?.()
    })
    expect(listener).not.toHaveBeenCalled()
    goTo("Home")
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith("flash://widget/scan")
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("opens only the newest held link, in place of the launch link", async () => {
    initialUrl = "flash://widget/home"
    const linking = renderLocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    goTo("authentication")

    urlHandler?.({ url: "flash://widget/scan" })
    urlHandler?.({ url: "flash://widget/receive" })
    await act(async () => {
      await unlock?.()
    })
    goTo("Home")
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith("flash://widget/receive")
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("drops a held link when the gate is left without an unlock (logout)", async () => {
    const linking = renderLocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    goTo("pin")

    urlHandler?.({ url: "flash://alice" })
    goTo("Home")
    expect(listener).not.toHaveBeenCalled()

    // A later unlock (say, another account) does not bring it back.
    await act(async () => {
      await unlock?.()
    })
    goTo("Home")
    expect(listener).not.toHaveBeenCalled()
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("does not hold links once the app is past the gate, even without an unlock", () => {
    // A new account goes authenticationCheck, UsernameSet, Home without
    // ever passing a PIN.
    const linking = renderLocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    goTo("Home")
    urlHandler?.({ url: "flash://widget/receive" })
    expect(listener).toHaveBeenCalledWith("flash://widget/receive")
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("opens the link that launched the app after the PIN, even after re-renders", async () => {
    initialUrl = "flash://widget/scan"
    const view = render(
      <NavigationContainerWrapper>
        <Unlocker />
      </NavigationContainerWrapper>,
    )
    const listener = jest.fn()
    const unsubscribe = mockLinking?.subscribe?.(listener)
    view.rerender(
      <NavigationContainerWrapper>
        <Unlocker />
      </NavigationContainerWrapper>,
    )
    await act(async () => {
      await unlock?.()
    })
    expect(listener).toHaveBeenCalledWith("flash://widget/scan")
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("opens the launch link once per launch, not on a later in-app PIN check", async () => {
    initialUrl = "flash://widget/scan"
    const linking = renderLocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    await act(async () => {
      await unlock?.()
    })
    goTo("Home")
    // Later: Backup asks for the PIN before showing the seed phrase.
    goTo("pin")
    await act(async () => {
      await unlock?.()
    })
    expect(listener).toHaveBeenCalledTimes(1)
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("does not open the launch link on a later PIN check after a held link replaced it", async () => {
    initialUrl = "flash://widget/scan"
    const linking = renderLocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    goTo("pin")
    urlHandler?.({ url: "flash://widget/receive" })
    await act(unlockNow)
    goTo("Home")
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith("flash://widget/receive")
    goTo("pin")
    await act(unlockNow)
    expect(listener).toHaveBeenCalledTimes(1)
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("never routes an invite, dev card or deposit launch link after the PIN", async () => {
    for (const url of ["flash://invite/abc", DEV_LINKS[1], "flash://deposit/claim"]) {
      initialUrl = url
      const linking = renderLocked()
      const listener = jest.fn()
      const unsubscribe = linking.subscribe?.(listener)
      await act(unlockNow)
      expect(listener).not.toHaveBeenCalled()
      if (typeof unsubscribe === "function") unsubscribe()
    }
  })

  it("opens a held link for an account with no PIN that goes on to set a username", () => {
    const linking = renderLocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    goTo("authenticationCheck")
    urlHandler?.({ url: "flash://widget/receive" })
    expect(listener).not.toHaveBeenCalled()
    goTo("UsernameSet")
    expect(listener).toHaveBeenCalledWith("flash://widget/receive")
    if (typeof unsubscribe === "function") unsubscribe()
  })

  it("lets waiting work start only once the gate has handed over", () => {
    jest.useFakeTimers()
    ;(markAppEntered as jest.Mock).mockClear()
    try {
      renderLocked()
      goTo("pin")
      jest.runAllTimers()
      expect(markAppEntered).not.toHaveBeenCalled()

      goTo("Primary")
      expect(markAppEntered).not.toHaveBeenCalled()
      jest.runAllTimers()
      expect(markAppEntered).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })

  it("does not open a launch link before the unlock", async () => {
    initialUrl = "flash://widget/scan"
    const linking = renderLocked()
    await expect(linking.getInitialURL?.()).resolves.toBeNull()
  })

  it("opens links straight away once unlocked", async () => {
    const linking = await renderUnlocked()
    const listener = jest.fn()
    const unsubscribe = linking.subscribe?.(listener)
    goTo("pin")
    urlHandler?.({ url: "flash://widget/receive" })
    expect(listener).toHaveBeenCalledWith("flash://widget/receive")
    if (typeof unsubscribe === "function") unsubscribe()
  })
})
