// What Flash keeps about deposits between passes and restarts: the memos
// (deposit-alerts.ts) and the answers the person gave from a notification or
// the lock screen that the app has not acted on yet. Both hold deposit ids
// ("txid:vout"), flight keys and fees, never a secret.
import AsyncStorage from "@react-native-async-storage/async-storage"

import type { DepositChoice, DepositMemo } from "./deposit-alerts"

export const DEPOSIT_MEMO_KEY = "flash.deposits.v1"
export const DEPOSIT_CHOICE_KEY = "flash.depositChoices.v1"
const MAX_MEMOS = 50
const MAX_CHOICES = 20

/** An answer waiting to be applied: by deposit (notification) or flight key (lock screen). */
export type PendingChoice = {
  choice: DepositChoice
  depositId?: string
  flightKey?: string
}

const readArray = async (key: string): Promise<unknown[]> => {
  try {
    const raw = await AsyncStorage.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const isMemo = (value: unknown): value is DepositMemo => {
  const m = value as DepositMemo
  return (
    typeof m === "object" &&
    m !== null &&
    typeof m.id === "string" &&
    typeof m.firstSeenAt === "number" &&
    typeof m.lastSeenAt === "number"
  )
}

const isChoice = (value: unknown): value is PendingChoice => {
  const c = value as PendingChoice
  return (
    typeof c === "object" &&
    c !== null &&
    (c.choice === "claim" || c.choice === "wait") &&
    (typeof c.depositId === "string" || typeof c.flightKey === "string")
  )
}

export const readMemos = async (): Promise<DepositMemo[]> =>
  (await readArray(DEPOSIT_MEMO_KEY)).filter(isMemo)

export const writeMemos = (memos: DepositMemo[]): Promise<void> =>
  AsyncStorage.setItem(DEPOSIT_MEMO_KEY, JSON.stringify(memos.slice(-MAX_MEMOS)))

/** Called from a notification action or a lock screen link, possibly in the background. */
export const addPendingChoice = async (choice: PendingChoice): Promise<void> => {
  if (!isChoice(choice)) return
  const pending = (await readArray(DEPOSIT_CHOICE_KEY)).filter(isChoice)
  await AsyncStorage.setItem(
    DEPOSIT_CHOICE_KEY,
    JSON.stringify([...pending, choice].slice(-MAX_CHOICES)),
  )
}

/** Takes the waiting answers, oldest first, and clears them. */
export const takePendingChoices = async (): Promise<PendingChoice[]> => {
  const pending = (await readArray(DEPOSIT_CHOICE_KEY)).filter(isChoice)
  if (pending.length > 0) await AsyncStorage.removeItem(DEPOSIT_CHOICE_KEY)
  return pending
}

/** Which deposit an answer is about, if Flash still knows it. */
export const choiceDepositId = (
  choice: PendingChoice,
  memos: DepositMemo[],
): string | undefined =>
  choice.depositId ??
  (choice.flightKey ? memos.find((m) => m.flightKey === choice.flightKey)?.id : undefined)
