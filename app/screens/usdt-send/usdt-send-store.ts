import AsyncStorage from "@react-native-async-storage/async-storage"
import * as Keychain from "react-native-keychain"
import { sha256 } from "js-sha256"
import {
  definitiveSubmitRefusal,
  type Approval,
  type ApprovalStore,
} from "./usdt-send-engine"

// Everything here is per account: the scope hashes the server, the account and
// its USDT wallet, so one account never sees or approves another's sends. The
// contents (addresses, amounts, keys) live in the Keychain, on this device
// only; AsyncStorage holds just an index of opaque names for sign-out cleanup.
const prefix = "flash.mobile.usdt.send."
const MAX_APPROVALS = 100

export const sendScope = (endpoint: string, accountId: string, walletId: string) =>
  sha256(["flash.mobile.usdt.send.v1", endpoint, accountId, walletId].join("\n"))

let generation = 0
let pending: Promise<unknown> = Promise.resolve()
function serial<T>(op: () => Promise<T>): Promise<T> {
  const run = pending.then(op)
  pending = run.catch(() => undefined)
  return run
}

/** A JSON value in the Keychain, bound to the sign-in it was opened under. */
export function secureJson<T>(name: string) {
  const server = prefix + name
  const opened = generation
  const live = () => {
    if (opened !== generation) throw new Error("Signed out")
  }
  return {
    async read(): Promise<T | null> {
      live()
      const stored = await Keychain.getInternetCredentials(server)
      if (!stored) return null
      if (stored.username !== "usdt-send") throw new Error("Unreadable")
      return JSON.parse(stored.password) as T
    },
    write(value: T) {
      return serial(async () => {
        live()
        await AsyncStorage.setItem(server, "1")
        const saved = await Keychain.setInternetCredentials(
          server,
          "usdt-send",
          JSON.stringify(value),
          { accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY },
        )
        if (!saved) throw new Error("Not saved")
      })
    },
  }
}

export function approvalStore(scope: string): ApprovalStore {
  const file = secureJson<Approval[]>("approvals." + scope)
  return {
    async list() {
      return (await file.read()) ?? []
    },
    async put(approval) {
      const all = (await file.read()) ?? []
      const rest = all.filter((a) => a.quoteId !== approval.quoteId)
      // Oldest settled entries go first; an approval still checking is never dropped.
      const next = [approval, ...rest]
      while (next.length > MAX_APPROVALS) {
        const i = next
          .map((a) => Boolean(a.settled) || definitiveSubmitRefusal(a.refused))
          .lastIndexOf(true)
        if (i <= 0) break
        next.splice(i, 1)
      }
      await file.write(next)
    },
  }
}

const optInKey = (scope: string) => prefix + "simulation." + scope

/** The on-device simulation is switched on per account, never for the phone. */
export const simulationOptedIn = async (scope: string) =>
  (await AsyncStorage.getItem(optInKey(scope))) === "1"

export async function setSimulationOptIn(scope: string, on: boolean) {
  if (on) await AsyncStorage.setItem(optInKey(scope), "1")
  else await AsyncStorage.removeItem(optInKey(scope))
}

/** Sign-out forgets every account's approvals, simulator state and opt-in. */
export function clearUsdtSendsOnLogout() {
  generation += 1
  return serial(async () => {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix))
    for (const key of keys) {
      if (!key.startsWith(prefix + "simulation."))
        await Keychain.resetInternetCredentials({ server: key })
      await AsyncStorage.removeItem(key)
    }
  })
}
