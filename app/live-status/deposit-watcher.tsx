// Watches the Bitcoin Account's on-chain deposits while Flash is open: on the
// Spark SDK's deposit events, when the app comes to the front, and every
// half minute while it is in front. A new deposit gets a notification and a
// live status (seen, in a block, added to wallet). A claim fee over the
// usual limit is shown with Claim now / Wait; the person's answer, from the
// notification, the lock screen or Flash, is acted on here.
//
// While Flash is closed nothing here runs: the SDK, which holds the wallet,
// only runs with the app. Mounted once, at the root.
/* eslint-disable camelcase -- the *_Tags enums are the Spark SDK's own names. */
import { useEffect, useRef } from "react"
import { AppState, Linking } from "react-native"
import notifee, { EventType } from "@notifee/react-native"
import { SdkEvent_Tags, type SdkEvent } from "@breeztech/breez-sdk-spark-react-native"

import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useAuthenticationContext } from "@app/navigation/navigation-container-wrapper"
import { addEventListener, removeEventListener } from "@app/utils/breez-sdk"

import { parseDepositLink } from "./deposit-alerts"
import { handleDepositEvent } from "./deposit-notifications"
import { checkDeposits } from "./deposit-pass"
import { addPendingChoice } from "./deposit-store"

export const DEPOSIT_CHECK_EVERY_MS = 30_000

// The launch link and the launch notification stay the same for the life of
// the process: they are applied once, not again on every sign-in.
let launchHandled = false

const DEPOSIT_EVENTS: string[] = [
  SdkEvent_Tags.NewDeposits,
  SdkEvent_Tags.UnclaimedDeposits,
  SdkEvent_Tags.ClaimedDeposits,
  SdkEvent_Tags.Synced,
]

export const DepositWatcher = (): null => {
  const isAuthed = useIsAuthed()
  const { LL } = useI18nContext()
  const auth = useAuthenticationContext()
  const unlocked = Boolean(auth) && !auth.isAppLocked
  const latest = useRef({ LL, unlocked })
  latest.current = { LL, unlocked }
  const runRef = useRef<() => void>(() => undefined)

  // A pass right after the app is unlocked, for a Claim now tapped while locked.
  useEffect(() => {
    if (unlocked) runRef.current()
  }, [unlocked])

  useEffect(() => {
    if (!isAuthed) return undefined
    let mounted = true
    let busy = false
    let again = false
    let listenerId: string | undefined

    const listen = async () => {
      if (listenerId) return
      try {
        // eslint-disable-next-line require-atomic-updates -- only run() calls listen, one at a time
        listenerId = await addEventListener((event: SdkEvent) => {
          if (DEPOSIT_EVENTS.includes(event.tag)) run()
        })
        if (!mounted && listenerId) removeEventListener(listenerId).catch(() => undefined)
      } catch {
        // The SDK is not running yet; the next pass tries again.
      }
    }

    const run = async () => {
      if (!mounted) return
      if (busy) {
        again = true
        return
      }
      busy = true
      try {
        await listen()
        await checkDeposits(latest.current)
      } catch {
        // A failed pass is retried on the next one.
      } finally {
        // eslint-disable-next-line require-atomic-updates -- a synchronous flag; only run sets it
        busy = false
      }
      if (again) {
        again = false
        run()
      }
    }
    runRef.current = run

    const tick = () => {
      if (AppState.currentState === "active") run()
    }
    const onLink = async (url?: string | null) => {
      const action = parseDepositLink(url)
      if (!action) return
      await addPendingChoice(action)
      run()
    }

    tick()
    if (!launchHandled) {
      launchHandled = true
      Linking.getInitialURL()
        .then(onLink)
        .catch(() => undefined)
      notifee
        .getInitialNotification()
        .then(async (initial) => {
          if (!initial) return
          const handled = await handleDepositEvent({
            type: EventType.ACTION_PRESS,
            detail: {
              notification: initial.notification,
              pressAction: initial.pressAction,
            },
          })
          if (handled) run()
        })
        .catch(() => undefined)
    }
    const unsubscribeNotifee = notifee.onForegroundEvent(async (event) => {
      if (await handleDepositEvent(event)) run()
    })
    const linkSubscription = Linking.addEventListener("url", ({ url }) => onLink(url))
    const timer = setInterval(tick, DEPOSIT_CHECK_EVERY_MS)
    const appSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") run()
    })
    return () => {
      mounted = false
      runRef.current = () => undefined
      clearInterval(timer)
      appSubscription.remove()
      linkSubscription.remove()
      unsubscribeNotifee()
      if (listenerId) removeEventListener(listenerId).catch(() => undefined)
    }
  }, [isAuthed])

  return null
}
