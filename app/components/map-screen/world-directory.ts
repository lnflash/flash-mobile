import { useEffect, useSyncExternalStore } from "react"
import { AppState } from "react-native"
import NetInfo from "@react-native-community/netinfo"
import AsyncStorage from "@react-native-async-storage/async-storage"
import RNFS from "react-native-fs"
import seed from "@app/assets/btc-map/world.json"
import type { Place } from "./map-places"
import { refreshChanges, type Changes, type PackedPlace } from "./world-changes"

const cachePath = () => `${RNFS.DocumentDirectoryPath}/btc-map-v1`
const activeKey = "btc-map-v1:slot"
// When the saved places were last checked, kept apart from them: reading the
// whole file only to find that nothing is due blocked the app for 0.4 s. It
// names the bundled list it goes with, as the file does.
const checkedKey = "btc-map-v1:checked"
const day = 24 * 60 * 60_000
let active = 0
let current: Changes | undefined
let places: Place[] | undefined
let busy = false
let manualFailure = false
let retryAt = 0
let pending: Promise<void> | undefined
let hydration: Promise<void> | undefined
let version = 0
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const getVersion = () => version
function notify() {
  version += 1
  listeners.forEach((f) => f())
}

function installChanges(next: Changes) {
  if (next.records.length || current?.records.length) places = undefined
  current = next
}
function hydrate() {
  if (!hydration)
    hydration = (async () => {
      const slot = await AsyncStorage.getItem(activeKey)
      if (slot !== "0" && slot !== "1") return
      active = Number(slot)
      const saved = JSON.parse(await RNFS.readFile(`${cachePath()}/${slot}.json`, "utf8"))
      if (
        saved.seed !== seed.cursor ||
        !Number.isFinite(Date.parse(saved.cursor)) ||
        !Number.isFinite(saved.checked) ||
        !Array.isArray(saved.records)
      )
        return
      installChanges(saved)
      notify()
    })().catch(() => undefined)
  return hydration
}
let base: PackedPlace[] | undefined
function getPlaces() {
  if (!places) {
    base ??= JSON.parse(seed.data) as PackedPlace[]
    const records = new Map(base.map((r) => [r[0], r]))
    for (const row of current?.records ?? []) {
      if (row.length === 1) records.delete(row[0])
      else records.set(row[0], row)
    }
    places = Array.from(
      records.values(),
      ([id, latitude, longitude, name, address, hours]) => ({
        key: `btcmap:${id}`,
        btcId: id,
        name,
        coordinate: { latitude, longitude },
        source: "btcmap" as const,
        address: address || undefined,
        hours: hours || undefined,
      }),
    )
  }
  return places
}
async function getPage(url: string) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    const response = await fetch(url, { credentials: "omit", signal: controller.signal })
    if (response.status === 429) {
      const header = response.headers.get("Retry-After") ?? ""
      const delay = Number(header) * 1000 || Date.parse(header) - Date.now()
      retryAt = Date.now() + (delay > 0 ? delay : 60_000)
    }
    if (!response.ok) throw new Error("Places unavailable")
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}
async function readChecked(): Promise<number> {
  if (current) return current.checked
  const saved = JSON.parse((await AsyncStorage.getItem(checkedKey)) ?? "null")
  return saved?.seed === seed.cursor ? Number(saved.checked) : 0
}
// Best effort: without it, the next launch reads the file to find out.
const saveChecked = () =>
  (current
    ? AsyncStorage.setItem(
        checkedKey,
        JSON.stringify({ seed: seed.cursor, checked: current.checked }),
      )
    : AsyncStorage.removeItem(checkedKey)
  ).catch(() => undefined)
const isCheckDue = async () => {
  const checked = await readChecked().catch(() => 0)
  return !(Date.now() - checked < day)
}
export function refreshDirectory(manual = false) {
  if (pending) return pending
  pending = (async () => {
    if (!manual && !(await isCheckDue())) return
    await hydrate()
    await saveChecked()
    if (Date.now() < retryAt || (!manual && Date.now() - (current?.checked ?? 0) < day))
      return
    const state = await NetInfo.fetch()
    // Wallet API reachability says nothing about the public directory host.
    if (!state.isConnected) return
    busy = true
    manualFailure = false
    notify()
    const before = current ?? { cursor: seed.cursor, checked: 0, records: [] }
    const next = await refreshChanges(before, getPage)
    const slot = 1 - active
    await RNFS.mkdir(cachePath(), { NSURLIsExcludedFromBackupKey: true })
    await RNFS.writeFile(
      `${cachePath()}/${slot}.json`,
      JSON.stringify({ ...next, seed: seed.cursor }),
      "utf8",
    )
    // Only this pointer commits the new cursor and its matching records.
    await AsyncStorage.setItem(activeKey, String(slot))
    // The shared pending promise serializes writers across all refresh triggers.
    // eslint-disable-next-line require-atomic-updates
    active = slot
    installChanges(next)
    await saveChecked()
  })()
    .catch(() => {
      manualFailure = manual
      retryAt = Math.max(retryAt, Date.now() + 60_000)
    })
    .finally(() => {
      pending = undefined
      if (busy) {
        busy = false
        notify()
      }
    })
  return pending
}
export function startDirectoryRefresh() {
  const run = () => {
    if (AppState.currentState === "active") refreshDirectory()
  }
  const app = AppState.addEventListener("change", (state) => {
    if (state === "active") run()
  })
  const network = NetInfo.addEventListener((s) => {
    if (s.isConnected) run()
  })
  // Also retry an interrupted refresh if the radio stays connected. A completed
  // daily check returns above before touching the network.
  const timer = setInterval(run, 60_000)
  run()
  return () => {
    app.remove()
    network()
    clearInterval(timer)
  }
}
export function useWorldDirectory() {
  useSyncExternalStore(subscribe, getVersion)
  useEffect(() => {
    // Nothing usable was saved: refresh now, whatever the saved time says.
    hydrate().then(() => {
      if (!current) saveChecked().then(() => refreshDirectory())
    })
  }, [])
  return { places: getPlaces(), busy, failed: manualFailure }
}
