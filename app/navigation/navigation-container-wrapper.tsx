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
const isGateRoute = (name: string) => GATE_ROUTES.has(name)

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
  // A link that arrived while the PIN/biometric gate was on screen (a
  // widget's Scan or Receive, a pay link from another app). Handed to the
  // navigator at once, its screen opened over the lock screen and the send
  // flow behind it never asked for the PIN. It is opened once the gate is
  // passed and the stack has moved on (onStateChange), and dropped if the
  // gate is left any other way (logout after too many PIN attempts).
  const heldLink = useRef<string | null>(null)

  React.useEffect(() => {
    if (!isAuthed) heldLink.current = null
  }, [isAuthed])

  const setAppUnlocked = React.useMemo(
    () => async () => {
      lockedRef.current = false
      setIsAppLocked(false)
      // A held link opens when the gate screen hands over to the app.
      if (heldLink.current) return
      const url = await Linking.getInitialURL()

      if (url && isAuthed && processLink.current) {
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
      // Invite URLs are handled by InviteDeepLinkHandler, not the navigation container
      if (url && url.includes("invite")) {
        return null
      }
      // Dev card links are handled by useDevCardLinks (ENG-634), never by a
      // route: ":payment" would read one as a payment destination.
      if (isDevLink(url)) {
        return null
      }
      // Lock screen Claim now / Wait links are handled by DepositWatcher.
      if (isDepositLink(url)) {
        return null
      }
      if (Boolean(url) && isAuthed && !isAppLocked) {
        return url
      }
      return null
    },
    subscribe: (listener) => {
      const onReceiveURL = ({ url }: { url: string }) => {
        // Never log the URL itself: invite links carry one-time tokens and
        // console output survives into release builds (no remove-console).
        console.log("onReceiveURL", { hasUrl: Boolean(url) })
        // Invite URLs are handled by InviteDeepLinkHandler, not the navigation container
        if (url && url.includes("invite")) {
          return
        }
        // Dev card links are handled by useDevCardLinks (ENG-634).
        if (isDevLink(url)) {
          return
        }
        // Lock screen Claim now / Wait links (DepositWatcher).
        if (isDepositLink(url)) {
          return
        }
        // Signed in and the PIN/biometric gate is on screen: hold the link
        // until it is passed. The newest link wins.
        if (isAuthedRef.current && lockedRef.current && isGateRoute(routeName.current)) {
          heldLink.current = url
          return
        }
        listener(url)
      }
      // Listen to incoming links from deep linking
      const subscription = Linking.addEventListener("url", onReceiveURL)
      processLink.current = listener

      return () => {
        // Clean up the event listeners
        subscription.remove()
        processLink.current = null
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

          if (heldLink.current && !isGateRoute(currentRouteName)) {
            const held = heldLink.current
            heldLink.current = null
            if (!lockedRef.current && isAuthedRef.current) processLink.current?.(held)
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
