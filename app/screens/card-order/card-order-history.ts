// The eCash Card orders placed from this phone, kept on this phone only.
//
// Only the order id and the time it was saved are kept, in the app's own
// storage. Nothing goes to the account or to a server: the order service
// already knows the order, and the status page is opened by its id. The id is
// what a buyer would otherwise have to keep as a link, so it is treated like
// that link: shown only in the app, never logged.

import AsyncStorage from "@react-native-async-storage/async-storage"

import { isOrderId } from "./card-order-bridge"

export const SAVED_ORDERS_KEY = "cardOrders/v1"
// Enough for a buyer who orders now and then; the oldest drop off first.
export const MAX_SAVED_ORDERS = 20

export type SavedCardOrder = { id: string; savedAt: string }

const isSaved = (value: unknown): value is SavedCardOrder =>
  typeof value === "object" &&
  value !== null &&
  isOrderId((value as SavedCardOrder).id) &&
  typeof (value as SavedCardOrder).savedAt === "string" &&
  !Number.isNaN(Date.parse((value as SavedCardOrder).savedAt))

// Newest first. Anything unreadable is dropped, never thrown.
export const readSavedOrders = async (): Promise<SavedCardOrder[]> => {
  try {
    const raw = await AsyncStorage.getItem(SAVED_ORDERS_KEY)
    if (!raw) return []
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    const seen = new Set<string>()
    return list
      .filter(isSaved)
      .filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)))
      .slice(0, MAX_SAVED_ORDERS)
  } catch {
    return []
  }
}

const write = async (list: SavedCardOrder[]): Promise<void> => {
  try {
    await AsyncStorage.setItem(
      SAVED_ORDERS_KEY,
      JSON.stringify(list.slice(0, MAX_SAVED_ORDERS)),
    )
  } catch {
    // Storage full or unavailable: the order page and the email still have the link.
  }
}

// Saves an order once, at the top. Saving it again keeps its first time.
export const saveOrder = async (
  id: string,
  now: Date = new Date(),
): Promise<SavedCardOrder[]> => {
  const list = await readSavedOrders()
  if (!isOrderId(id) || list.some((o) => o.id === id)) return list
  const next = [{ id, savedAt: now.toISOString() }, ...list].slice(0, MAX_SAVED_ORDERS)
  await write(next)
  return next
}

export const forgetOrders = async (ids: string[]): Promise<SavedCardOrder[]> => {
  const list = await readSavedOrders()
  const next = list.filter((o) => !ids.includes(o.id))
  if (next.length !== list.length) await write(next)
  return next
}
