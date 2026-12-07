import AsyncStorage from "@react-native-async-storage/async-storage"
import { NativeModules } from "react-native"
import { sha256 } from "js-sha256"
import { liveStatusAllowed } from "@app/live-status/payment-flight"
import type { Receipt } from "./usdt-engine"

type FlightBridge = {
  followUsdt(
    key: string,
    amountMinor: number,
    stage: number,
    id: string,
    endpoint: string,
    wallet: string,
    address: string,
    network: string,
    hideAmount: boolean,
  ): Promise<void>
  stopAllUsdt(): Promise<void>
  stopUsdt(key: string): Promise<void>
}
const flight = () => (NativeModules as { PaymentFlight?: FlightBridge }).PaymentFlight
const registry = "flash.mobile.usdt.followed."
const scopeKey = "flash.mobile.usdt.wallet-scope"
let generation = 0
let cleanup: Promise<unknown> = Promise.resolve()
export const hasUsdtConsent = (endpoint: string, id: string) =>
  AsyncStorage.getItem(registry + followKey(endpoint, id)).then((v) => v === "1")

export const followKey = (endpoint: string, id: string) =>
  sha256("flash.pos.usdt-flight.v1\n" + endpoint + "\n" + id)

// eslint-disable-next-line max-params -- the opt-in flag and amount privacy are independent
export async function updateUsdtLockScreen(
  endpoint: string,
  receipt: Receipt,
  hideAmount: boolean,
  ask = false,
) {
  if (
    endpoint !== "https://api.test.flashapp.me/graphql" &&
    endpoint !== "https://api.flashapp.me/graphql"
  ) {
    throw new Error("Tracking unavailable")
  }
  const session = generation
  await cleanup
  if (generation !== session) throw new Error("Wallet changed")
  if ((await liveStatusAllowed(ask)) !== "following")
    throw new Error("Tracking unavailable")
  const native = flight()
  if (!native?.followUsdt) throw new Error("Tracking unavailable")
  const key = followKey(endpoint, receipt.id)
  const stage = { AWAITING_PAYMENT: -1, DETECTED: 0, PAID: 1 }[receipt.status]
  // Only a one-way local correlation key is indexed for cleanup on logout.
  if (!ask && !(await hasUsdtConsent(endpoint, receipt.id))) return
  if (session !== generation) throw new Error("Wallet changed")
  await native.followUsdt(
    key,
    receipt.amountMinor,
    stage,
    receipt.id,
    endpoint,
    receipt.recipientWalletId,
    receipt.address,
    receipt.network,
    hideAmount,
  )
  if (session !== generation) {
    await native.stopUsdt(key)
    throw new Error("Wallet changed")
  }
  if (ask) {
    await AsyncStorage.setItem(registry + key, "1")
    if (session !== generation) {
      await AsyncStorage.removeItem(registry + key)
      await native.stopUsdt(key)
      throw new Error("Wallet changed")
    }
  }
}

export async function stopUsdtLockScreen(endpoint: string, id: string) {
  const key = followKey(endpoint, id)
  await flight()?.stopUsdt(key)
  await AsyncStorage.removeItem(registry + key)
}

export function stopAllUsdtLockScreens() {
  generation += 1
  cleanup = cleanup
    .catch(() => undefined)
    .then(async () => {
      const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(registry))
      if (keys.length) await AsyncStorage.multiRemove(keys)
      await flight()?.stopAllUsdt?.()
    })
  return cleanup
}

/** Called only once the authenticated cash wallet has been resolved. */
export async function setUsdtWalletScope(endpoint: string, wallet: string) {
  const scope = sha256(endpoint + "\n" + wallet)
  const previous = await AsyncStorage.getItem(scopeKey)
  if (previous && previous !== scope) await stopAllUsdtLockScreens()
  await AsyncStorage.setItem(scopeKey, scope)
}
