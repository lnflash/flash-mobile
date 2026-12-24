import { PREFIX_LINKING } from "@app/config"
import { getAnalytics } from "@react-native-firebase/analytics"
import {
  LinkingOptions,
  NavigationContainer,
  NavigationState,
  PartialState,
  DarkTheme,
  DefaultTheme,
} from "@react-navigation/native"
import * as React from "react"
import { useRef } from "react"
import { Linking } from "react-native"
import { useIsAuthed } from "../graphql/is-authed-context"
import { isDevLink } from "../utils/cashu-card-bridge"
import { isDepositLink } from "../live-status/deposit-alerts"
import { markAppEntered } from "./app-entered"
import { RootStackParamList } from "./stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import RNBootSplash from "react-native-bootsplash"

export type AuthenticationContextType = {
  isAppLocked: boolean
  setAppUnlocked: () => void
  setAppLocked: () => void
}

// The initial value will never be null because the provider will always pass a non null value
// eslint-disable-next-line
// @ts-ignore
const AuthenticationContext = React.createContext<AuthenticationContextType>(null)

export const AuthenticationContextProvider = AuthenticationContext.Provider

export const useAuthenticationContext = () => React.useContext(AuthenticationContext)

/**
 * The screens of the PIN/biometric gate, and "Initial" before the navigator
 * has reported its first route.
 */
const GATE_ROUTES = new Set(["Initial", "authenticationCheck", "authentication", "pin"])
/** Lets the first screen draw before the work that waited for the gate starts. */
const ENTERED_DELAY_MS = 1000
const LOCK_SCREENS = new Set(["authentication", "pin"])
const isGateRoute = (name: string) => GATE_ROUTES.has(name)

/**
 * Links the navigator may route. The rest have their own handlers, and
 * ":payment" would read them as a payment destination: invites
 * (InviteDeepLinkHandler; never log them, they carry one-time tokens), dev
 * card links (useDevCardLinks, ENG-634) and lock screen Claim now / Wait
 * links (DepositWatcher).
 */
const isRoutableLink = (url: string | null): url is string =>
  Boolean(url) && !url?.includes("invite") && !isDevLink(url) && !isDepositLink(url)

export const NavigationContainerWrapper: React.FC<React.PropsWithChildren> = ({
  children,
}) => {
  const isAuthed = useIsAuthed()

  // The navigator's link listener, set in linking.subscribe. It must not be
  // reset on render: a re-render between subscribe and the unlock (any state
  // change on the lock screen) left a no-op here, so the link that launched
  // the app was never opened after the PIN.
  const processLink = useRef<((url: string) => void) | null>(null)

  // Read synchronously by the link listener, which outlives renders.
  const lockedRef = useRef(true)
  const isAuthedRef = useRef(isAuthed)
  isAuthedRef.current = isAuthed
  // The startup gate (authenticationCheck, then the PIN or biometric screen)
  // has handed over to the app. Later PIN checks inside the app never hold.
  const gatePassed = useRef(false)
  // The gate showed a PIN or biometric screen, so leaving it without an
  // unlock means a logout, not an account that simply has no PIN.
  const sawLockScreen = useRef(false)
  // The link that launched the app is opened once per launch, never again on
  // a later in-app PIN check.
  const launchLinkUsed = useRef(false)
  // A link that arrived while the startup gate was on screen (a widget's Scan
  // or Receive, a pay link from another app). Handed to the navigator at once,
  // its screen opened over the lock screen and the send flow behind it never
  // asked for the PIN. It opens once the gate hands over to the app
  // (onStateChange), after the gate's own reset to Primary.
  const heldLink = useRef<string | null>(null)

  React.useEffect(() => {
    if (!isAuthed) heldLink.current = null
  }, [isAuthed])

  const setAppUnlocked = React.useMemo(
    () => async () => {
      lockedRef.current = false
      setIsAppLocked(false)
      // A held link is newer than the launch link, replaces it, and opens on
      // hand-over. Either way the launch link is spent for this launch.
      if (launchLinkUsed.current) return
      launchLinkUsed.current = true
      if (heldLink.current) return
      const url = await Linking.getInitialURL()

      if (url && isRoutableLink(url) && isAuthed && processLink.current) {
        processLink.current(url)
      }
    },
    [isAuthed],
  )

  const setAppLocked = React.useMemo(
    () => () => {
      lockedRef.current = true
      setIsAppLocked(true)
    },
    [],
  )

  const [isAppLocked, setIsAppLocked] = React.useState(true)

  const routeName = useRef("Initial")

  const guide = useStyleGuide()
  const navigationTheme = React.useMemo(() => {
    const base = guide.mode === "dark" ? DarkTheme : DefaultTheme
    return {
      ...base,
      colors: {
        ...base.colors,
        background: guide.color.page,
        card: guide.color.page,
        text: guide.color.text,
        border: guide.row.avatarBorder,
        primary: guide.color.accentText,
      },
    }
  }, [guide])

  const getActiveRouteName = (
    state: NavigationState | PartialState<NavigationState> | undefined,
  ): string => {
    if (!state || typeof state.index !== "number") {
      return "Unknown"
    }

    const route = state.routes[state.index]

    if (route.state) {
      return getActiveRouteName(route.state)
    }

    return route.name
  }

  const linking: LinkingOptions<RootStackParamList> = {
    prefixes: [...PREFIX_LINKING, "bitcoin://", "lightning://", "lapp://"],
    config: {
      screens: {
        sendBitcoinDestination: ":payment",
        // Home-screen widget / watch quick actions. Namespaced under widget/ so
        // they can never collide with a username matched by ":payment" (e.g. a
        // pay link for a user literally named "receive"). flash://widget/home is
        // deliberately unmapped: it opens the app without deep-navigating.
        scanningQRCode: "widget/scan",
        receiveBitcoin: "widget/receive",
        Primary: {
          screens: {
            Home: "/",
          },
        },
      },
    },
    getInitialURL: async () => {
      const url = await Linking.getInitialURL()
      if (url && isRoutableLink(url) && isAuthed && !isAppLocked) {
        launchLinkUsed.current = true
        return url
      }
      return null
    },
    subscribe: (listener) => {
      const onReceiveURL = ({ url }: { url: string }) => {
        // Never log the URL itself: invite links carry one-time tokens and
        // console output survives into release builds (no remove-console).
        console.log("onReceiveURL", { hasUrl: Boolean(url) })
        if (!isRoutableLink(url)) {
          return
        }
        // Signed in and the startup gate is on screen: hold the link until
        // it hands over to the app. The newest link wins.
        if (
          isAuthedRef.current &&
          lockedRef.current &&
          !gatePassed.current &&
          isGateRoute(routeName.current)
        ) {
          heldLink.current = url
          return
        }
        listener(url)
      }
      // Listen to incoming links from deep linking
      const subscription = Linking.addEventListener("url", onReceiveURL)
      processLink.current = listener

      return () => {
        // `subscribe` is a new function on every render, so this also runs on
        // each re-render, not only at the end. processLink stays set: the
        // unlock and the move to Primary land in one render, where every
        // cleanup runs before onStateChange opens the held link. Clearing it
        // here lost that link.
        subscription.remove()
      }
    },
  }

  return (
    <AuthenticationContextProvider value={{ isAppLocked, setAppUnlocked, setAppLocked }}>
      <NavigationContainer
        theme={navigationTheme}
        linking={linking}
        onReady={() => {
          RNBootSplash.hide()
          console.log("NavigationContainer onReady")
        }}
        onStateChange={(state) => {
          const currentRouteName = getActiveRouteName(state)

          if (!gatePassed.current) {
            if (LOCK_SCREENS.has(currentRouteName)) sawLockScreen.current = true
            if (currentRouteName && !isGateRoute(currentRouteName)) {
              gatePassed.current = true
              setTimeout(markAppEntered, ENTERED_DELAY_MS)
              const held = heldLink.current
              heldLink.current = null
              // Unlocked, or an account with no PIN at all (UsernameSet).
              // Leaving a PIN screen locked is a logout: drop the link.
              const passed = !lockedRef.current || !sawLockScreen.current
              if (held && passed && isAuthedRef.current) processLink.current?.(held)
            }
          }

          if (routeName.current !== currentRouteName && currentRouteName) {
            /* eslint-disable camelcase */
            getAnalytics().logScreenView({
              screen_name: currentRouteName,
              screen_class: currentRouteName,
              is_manual_log: true,
            })
            routeName.current = currentRouteName
          }
        }}
      >
        {children}
      </NavigationContainer>
    </AuthenticationContextProvider>
  )
}
