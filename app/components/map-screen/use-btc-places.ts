import { useEffect, useRef, useState } from "react"
import { Area, btcPlaces, Place } from "./map-places"

const ENDPOINT = "https://api.btcmap.org/v4/places/search"
const FIELDS = "id,lat,lon,name,icon,address,opening_hours,verified_at,osm_id"
const validFor = 5 * 60_000
const cache = new Map<string, { at: number; places: Place[] }>()
let retryAfter = 0
function delayRequests(seconds: number) {
  retryAfter = Math.max(
    retryAfter,
    Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 30) * 1000,
  )
}

/** Share requests for nearby camera positions without sending precise phone coordinates. */
export function viewportRadius(area: Area): number {
  const north = area.latitudeDelta * 55.7
  const east = area.longitudeDelta * 55.7 * Math.cos((area.latitude * Math.PI) / 180)
  return Math.max(10, Math.ceil(Math.hypot(north, east)) + 9)
}

export function viewportRequest(area: Area): string {
  const lat = Number(area.latitude.toFixed(1))
  const lon = Number(area.longitude.toFixed(1))
  const radius = Math.min(500, viewportRadius(area))
  return `lat=${lat}&lon=${lon}&radius_km=${radius}`
}

type Outcome = { key: string; places: Place[]; failed: boolean; busy: boolean }
const none: Place[] = []

export function useBtcPlaces(key: string, refresh: number, enabled: boolean) {
  const [result, setResult] = useState<Outcome>()
  const lastRefresh = useRef(refresh)
  useEffect(() => {
    if (!enabled || !key) return
    const saved = cache.get(key)
    const forced = lastRefresh.current !== refresh
    lastRefresh.current = refresh
    if (saved && !forced && Date.now() - saved.at < validFor) {
      setResult({ key, places: saved.places, failed: false, busy: false })
      return
    }
    const places = saved?.places ?? none
    let current = true
    const controller = new AbortController()
    let deadline: ReturnType<typeof setTimeout>
    setResult({ key, places, failed: false, busy: true })
    const request = async () => {
      try {
        if (Date.now() < retryAfter) throw new Error("Rate limited")
        deadline = setTimeout(() => controller.abort(), 9000)
        const response = await fetch(`${ENDPOINT}?${key}&fields=${FIELDS}`, {
          signal: controller.signal,
          credentials: "omit",
        })
        if (response.status === 429) {
          const seconds = Number(response.headers.get("Retry-After"))
          delayRequests(seconds)
        }
        if (!response.ok) throw new Error("Places unavailable")
        const payload: unknown = await response.json()
        if (!Array.isArray(payload)) throw new Error("Unexpected place response")
        if (!current) return
        const next = btcPlaces(payload)
        cache.delete(key)
        cache.set(key, { at: Date.now(), places: next })
        if (cache.size > 24) cache.delete(cache.keys().next().value as string)
        setResult({ key, places: next, failed: false, busy: false })
      } catch {
        if (current) setResult({ key, places, failed: true, busy: false })
      } finally {
        clearTimeout(deadline)
      }
    }
    const timer = setTimeout(request, 425)
    return () => {
      current = false
      clearTimeout(timer)
      clearTimeout(deadline)
      controller.abort()
    }
  }, [key, refresh, enabled])
  if (!enabled || !key) return { places: none, busy: false, failed: false }
  if (result?.key === key) return result
  return { places: cache.get(key)?.places ?? none, busy: true, failed: false }
}
