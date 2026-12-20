// The deposit notifications: one when bitcoin arrives on-chain, and one with
// Claim now / Wait when the claim fee is over the usual limit. An answer is
// only written down here (deposit-store.ts); the deposit watcher acts on it
// once the app is open and unlocked, so a tap in the background never moves
// money by itself.
import notifee, {
  AndroidImportance,
  AndroidVisibility,
  AuthorizationStatus,
  EventType,
  type Event,
} from "@notifee/react-native"
import { sha256 } from "js-sha256"

import type { TranslationFunctions } from "@app/i18n/i18n-types"

import type { DepositChoice } from "./deposit-alerts"
import { addPendingChoice } from "./deposit-store"
import { satsText } from "./flight-labels"

export const DEPOSIT_CHANNEL = "flash_onchain_deposits"
export const FEE_CATEGORY = "flash-deposit-fee"
export const CLAIM_ACTION = "deposit-claim"
export const WAIT_ACTION = "deposit-wait"

const notificationId = (kind: "arrived" | "fee", depositId: string): string =>
  "deposit-" + kind + "-" + sha256("flash.mobile.deposit.v1\n" + depositId).slice(0, 32)

/** Only when the person already allowed notifications: this never asks. */
const allowed = async (): Promise<boolean> => {
  try {
    const settings = await notifee.getNotificationSettings()
    return settings.authorizationStatus >= AuthorizationStatus.AUTHORIZED
  } catch {
    return false
  }
}

const channel = (LL: TranslationFunctions): Promise<string> =>
  notifee.createChannel({
    id: DEPOSIT_CHANNEL,
    name: LL.LiveStatus.depositChannel(),
    importance: AndroidImportance.HIGH,
  })

export const notifyDepositArrived = async (
  LL: TranslationFunctions,
  deposit: { id: string; sats: number },
): Promise<void> => {
  if (!(await allowed())) return
  await notifee.displayNotification({
    id: notificationId("arrived", deposit.id),
    title: LL.LiveStatus.depositArrivedTitle(),
    body: LL.LiveStatus.depositArrivedBody({ amount: satsText(LL, deposit.sats) }),
    data: { kind: "deposit", depositId: deposit.id },
    android: {
      channelId: await channel(LL),
      smallIcon: "ic_notification",
      color: "#f7de4a",
      visibility: AndroidVisibility.PRIVATE,
      pressAction: { id: "default" },
    },
  })
}

export const notifyDepositFee = async (
  LL: TranslationFunctions,
  deposit: { id: string; sats: number },
  feeSats: number,
): Promise<void> => {
  if (!(await allowed())) return
  const s = LL.LiveStatus
  await notifee.setNotificationCategories([
    {
      id: FEE_CATEGORY,
      actions: [
        { id: CLAIM_ACTION, title: s.claimNow(), foreground: true },
        { id: WAIT_ACTION, title: s.wait() },
      ],
    },
  ])
  // The arrival notice is out of date once there is a question to answer.
  await notifee.cancelNotification(notificationId("arrived", deposit.id))
  await notifee.displayNotification({
    id: notificationId("fee", deposit.id),
    title: s.depositFeeTitle(),
    body: s.depositFeeBody({
      amount: satsText(LL, deposit.sats),
      fee: satsText(LL, feeSats),
    }),
    data: { kind: "deposit-fee", depositId: deposit.id },
    ios: { categoryId: FEE_CATEGORY },
    android: {
      channelId: await channel(LL),
      smallIcon: "ic_notification",
      color: "#f7de4a",
      visibility: AndroidVisibility.PRIVATE,
      pressAction: { id: "default" },
      actions: [
        {
          title: s.claimNow(),
          pressAction: { id: CLAIM_ACTION, launchActivity: "default" },
        },
        { title: s.wait(), pressAction: { id: WAIT_ACTION } },
      ],
    },
  })
}

export const clearDepositFeeNotice = (depositId: string): Promise<void> =>
  notifee.cancelNotification(notificationId("fee", depositId)).catch(() => undefined)

/** The answer a notification event carries, if it is a deposit answer. */
export const choiceFromEvent = (
  event: Pick<Event, "type" | "detail">,
): { choice: DepositChoice; depositId: string } | undefined => {
  if (event.type !== EventType.ACTION_PRESS) return undefined
  const depositId = event.detail.notification?.data?.depositId
  if (typeof depositId !== "string") return undefined
  const action = event.detail.pressAction?.id
  if (action === CLAIM_ACTION) return { choice: "claim", depositId }
  if (action === WAIT_ACTION) return { choice: "wait", depositId }
  return undefined
}

/** Writes the answer down and takes the question away. Safe in the background. */
export const handleDepositEvent = async (
  event: Pick<Event, "type" | "detail">,
): Promise<boolean> => {
  const found = choiceFromEvent(event)
  if (!found) return false
  await addPendingChoice(found)
  await clearDepositFeeNotice(found.depositId)
  return true
}
