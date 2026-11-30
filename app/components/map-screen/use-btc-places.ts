import { useEffect, useMemo, useRef, useState } from "react"
import { Area, btcPlaces, Coordinate, distanceKm, Place } from "./map-places"

const ENDPOINT = "https://api.btcmap.org/v4/places/search"
const FIELDS = "id,lat,lon,name,address,opening_hours"
const validFor = 5 * 60_000
type Window = Coordinate & { radius: number }
type Entry = { at: number; places: Place[]; window?: Window }
const cache = new Map<string, Entry>()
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
  // Fetch beyond the edges and keep the request stable through nearby zoom levels.
  const radius = Math.min(500, 2 ** Math.ceil(Math.log2(viewportRadius(area) * 1.5)))
  return `lat=${lat}&lon=${lon}&radius_km=${radius}`
}

function queryWindow(key: string): Window | undefined {
  const match = /^lat=([-\d.]+)&lon=([-\d.]+)&radius_km=(\d+)$/.exec(key)
  return match
    ? {
        latitude: Number(match[1]),
        longitude: Number(match[2]),
        radius: Number(match[3]),
      }
    : undefined
}

function inside(place: Place, window: Window) {
  return distanceKm(window, place.coordinate) <= window.radius
}

// Use known nearby businesses while a new region loads. Name searches are independent.
function rememberedViewport(window: Window, previous: Place[]) {
  const remembered = new Map(previous.map((place) => [place.key, place]))
  const since = Date.now() - validFor
  for (const entry of cache.values()) {
    if (entry.window && entry.at >= since) {
      for (const place of entry.places) {
        if (inside(place, window)) remembered.set(place.key, place)
      }
    }
  }
  return Array.from(remembered.values())
}

// A current response replaces older observations within its circle, including removals.
// Leave records beyond it available for the next zoom out.
function storeResult(key: string, places: Place[], window?: Window) {
  cache.delete(key)
  if (window) {
    const ids = new Set(places.map((place) => place.key))
    for (const [otherKey, entry] of cache) {
      const other = entry.window
      if (other && distanceKm(window, other) <= window.radius + other.radius) {
        const outside = entry.places.filter((p) => !ids.has(p.key) && !inside(p, window))
        cache.set(otherKey, {
          ...entry,
          places: outside.concat(places.filter((p) => inside(p, other))),
        })
      }
    }
  }
  cache.set(key, { at: Date.now(), places, window })
  if (cache.size > 24) cache.delete(cache.keys().next().value as string)
}

type Outcome = { key: string; places: Place[]; failed: boolean; busy: boolean }
const none: Place[] = []

export function useBtcPlaces(key: string, refresh: number, enabled: boolean) {
  const [result, setResult] = useState<Outcome>()
  const lastViewport = useRef<Place[]>(none)
  const window = useMemo(() => queryWindow(key), [key])
  const fallback = useMemo(
    () => (enabled && window ? rememberedViewport(window, lastViewport.current) : none),
    [enabled, window],
  )
  const lastRefresh = useRef(refresh)
  useEffect(() => {
    if (!enabled || !key) return
    const saved = cache.get(key)
    const forced = lastRefresh.current !== refresh
    lastRefresh.current = refresh
    if (saved && !forced && Date.now() - saved.at < validFor) {
      if (window) lastViewport.current = saved.places
      setResult({ key, places: saved.places, failed: false, busy: false })
      return
    }
    const places = saved?.places ?? fallback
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
        if (window) lastViewport.current = next
        storeResult(key, next, window)
        setResult({ key, places: next, failed: false, busy: false })
      } catch {
        if (current) setResult({ key, places, failed: true, busy: false })
      } finally {
        clearTimeout(deadline)
      }
    }
    const timer = setTimeout(request, window ? 90 : 425)
    return () => {
      current = false
      clearTimeout(timer)
      clearTimeout(deadline)
      controller.abort()
    }
  }, [key, refresh, enabled, window, fallback])
  if (!enabled || !key) return { places: none, busy: false, failed: false }
  if (result?.key === key) return result
  return {
    places: cache.get(key)?.places ?? fallback,
    busy: true,
    failed: false,
  }
}
