import React, { useCallback, useEffect, useRef, useState } from "react"
import { Platform } from "react-native"
import notifee, { AndroidImportance, EventType } from "@notifee/react-native"
import { getMessaging, FirebaseMessagingTypes } from "@react-native-firebase/messaging"
import { NavigationProp, useNavigation } from "@react-navigation/native"

// hooks
import { useApolloClient } from "@apollo/client"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { applyServerStatus, SERVER_STATUS_TYPE } from "@app/live-status/server-flights"
import { useAuthenticationContext } from "@app/navigation/navigation-container-wrapper"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { usePersistentStateContext } from "@app/store/persistent-state"

// utils
import { addDeviceToken, hasNotificationPermission } from "@app/utils/notifications"

import {
  channelForCategory,
  PushChannels,
  PushData,
  PushRoute,
  routeForPush,
} from "./push-route"
import { subscribePushTaps } from "./push-taps"

const IMPORTANCE = {
  high: AndroidImportance.HIGH,
  default: AndroidImportance.DEFAULT,
  low: AndroidImportance.LOW,
} as const

// Waits out the unlock screen's own replace("Primary") before opening the
// push's screen on top of it.
const OPEN_AFTER_UNLOCK_MS = 300

export const PushNotificationComponent = (): React.JSX.Element => {
  const client = useApolloClient()
  const isAuthed = useIsAuthed()
  const { isAppLocked } = useAuthenticationContext()
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const { persistentState } = usePersistentStateContext()
  const { LL } = useI18nContext()

  // The screen a tapped push asked for, held until the app is signed in and
  // unlocked: a tap from the lock screen must not skip the PIN.
  const [pendingRoute, setPendingRoute] = useState<PushRoute | null>(null)
  const initialTapRead = useRef(false)
  const isAdvanceMode = useRef(persistentState.isAdvanceMode)
  isAdvanceMode.current = persistentState.isAdvanceMode

  const openFromPush = useCallback((data: PushData) => {
    const route = routeForPush(data)
    if (route) setPendingRoute(route)
  }, [])

  useEffect(() => {
    if (!pendingRoute || !isAuthed || isAppLocked) return undefined
    const timer = setTimeout(() => {
      setPendingRoute(null)
      switch (pendingRoute.name) {
        case "history":
          // Same choice as the home screen's "See all".
          if (isAdvanceMode.current) {
            navigation.navigate("TransactionHistoryTabs", {
              initialRouteName:
                pendingRoute.currency === "BTC"
                  ? "BTCTransactionHistory"
                  : "USDTransactionHistory",
            })
          } else {
            navigation.navigate("USDTransactionHistory")
          }
          return
        default:
          navigation.navigate(pendingRoute.name)
      }
    }, OPEN_AFTER_UNLOCK_MS)
    return () => clearTimeout(timer)
  }, [pendingRoute, isAuthed, isAppLocked, navigation])

  // One Android channel per category, so a user can silence marketing in the
  // system settings without losing payment or security alerts. Shared, so a
  // push drawn right after launch waits for its channel to exist (Android 8+
  // drops a notification on a channel it does not have).
  const channelsReady = useRef<Promise<unknown> | null>(null)
  const ensureChannels = useCallback(() => {
    if (Platform.OS !== "android") return Promise.resolve()
    if (!channelsReady.current) {
      const names = LL.NotificationSettingsScreen.androidChannels
      channelsReady.current = Promise.all(
        Object.values(PushChannels).map((channel) =>
          notifee.createChannel({
            id: channel.id,
            name: names[channel.id](),
            importance: IMPORTANCE[channel.importance],
          }),
        ),
      ).catch((err) => console.error("Could not create notification channels", err))
    }
    return channelsReady.current
  }, [LL])

  useEffect(() => {
    // A new language renames the channels.
    channelsReady.current = null
    ensureChannels()
  }, [ensureChannels])

  const onDisplayNotification = useCallback(
    async (remoteMessage: FirebaseMessagingTypes.RemoteMessage) => {
      // Request permissions (required for iOS)
      await notifee.requestPermission()
      await ensureChannels()

      const data = remoteMessage.data
      const channelId = PushChannels[channelForCategory(data?.NotificationCategory)].id
      try {
        await notifee.displayNotification({
          title: remoteMessage.notification?.title,
          body: remoteMessage.notification?.body,
          data,
          android: {
            channelId,
            smallIcon: "ic_notification", // optional, defaults to 'ic_launcher'.
            color: "#f7de4a",
            // pressAction is needed if you want the notification to open the app when pressed
            pressAction: {
              id: "default",
            },
          },
        })
      } catch (err) {
        console.error("Could not display notification", err)
      }
    },
    [ensureChannels],
  )

  useEffect(() => subscribePushTaps(openFromPush), [openFromPush])

  useEffect(() => {
    // A system-drawn push tapped while the app was in the background.
    const unsubscribeBackground = getMessaging().onNotificationOpenedApp(
      (remoteMessage: FirebaseMessagingTypes.RemoteMessage) => {
        openFromPush(remoteMessage.data)
      },
    )

    // A push that arrives while the app is open is drawn by the app, with
    // its data, so tapping it routes the same way.
    const unsubscribeInApp = getMessaging().onMessage(async (remoteMessage) => {
      // A silent live status push moves the lock screen status; it has
      // nothing to draw.
      if (remoteMessage.data?.type === SERVER_STATUS_TYPE) {
        await applyServerStatus(remoteMessage.data, LL)
        return
      }
      onDisplayNotification(remoteMessage)
    })
    const unsubscribeNotifee = notifee.onForegroundEvent(({ type, detail }) => {
      if (type === EventType.PRESS) openFromPush(detail.notification?.data)
    })

    // A tap that launched the app from a quit state: a system-drawn push, or
    // one the app drew before it was closed. Read once per launch, not again
    // when this effect re-subscribes.
    if (!initialTapRead.current) {
      initialTapRead.current = true
      getMessaging()
        .getInitialNotification()
        .then((remoteMessage: FirebaseMessagingTypes.RemoteMessage | null) => {
          if (remoteMessage) openFromPush(remoteMessage.data)
        })
      notifee.getInitialNotification().then((initial) => {
        if (initial) openFromPush(initial.notification.data)
      })
    }

    return () => {
      unsubscribeInApp()
      unsubscribeBackground()
      unsubscribeNotifee()
    }
  }, [openFromPush, onDisplayNotification, LL])

  useEffect(() => {
    ;(async () => {
      if (isAuthed && client) {
        const hasPermission = await hasNotificationPermission()
        if (hasPermission) {
          addDeviceToken(client)
          const unsubscribeFromRefresh = getMessaging().onTokenRefresh(() =>
            addDeviceToken(client),
          )
          return unsubscribeFromRefresh
        }
      }
    })()
  }, [client, isAuthed])

  return <></>
}
