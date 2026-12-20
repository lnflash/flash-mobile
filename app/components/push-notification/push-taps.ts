import { PushData } from "./push-route"

/**
 * Taps on app-drawn notifications that Notifee reports through its background
 * handler (registered in index.js, before the app tree mounts). They are held
 * here until PushNotificationComponent subscribes, then handed to it in order.
 */
type Listener = (data: PushData) => void

let queued: PushData[] = []
let listener: Listener | null = null

export const recordPushTap = (data: PushData): void => {
  if (listener) listener(data)
  else queued.push(data)
}

export const subscribePushTaps = (next: Listener): (() => void) => {
  listener = next
  const backlog = queued
  queued = []
  backlog.forEach(next)
  return () => {
    if (listener === next) listener = null
  }
}
