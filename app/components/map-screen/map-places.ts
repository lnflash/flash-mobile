export type Source = "flash" | "blink" | "btcmap"
export type Filter = Source | "all"
export type Coordinate = { latitude: number; longitude: number }
export type Area = Coordinate & { latitudeDelta: number; longitudeDelta: number }
export type Place = {
  key: string
  name: string
  coordinate: Coordinate
  source: Source
  btcId?: number
  username?: string
  address?: string
  hours?: string
  listedOnBtcMap?: boolean
}

export const INITIAL_AREA: Area = {
  latitude: 18.018,
  longitude: -77.329,
  latitudeDelta: 2.1,
  longitudeDelta: 2.1,
}
export const sourceName = { flash: "Flash", blink: "Blink", btcmap: "BTC Map" } as const

export function paymentAddress(place: Place) {
  if (!place.username || place.source === "btcmap") return undefined
  const domain = place.source === "flash" ? "flashapp.me" : "blink.sv"
  return `${place.username}@${domain}`
}

export function searchText(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
}
const identity = (text: string) => searchText(text).replace(/[\s.,'’"_-]+/g, "")
function validPoint(lat: unknown, lon: unknown) {
  return (
    typeof lat === "number" &&
    Number.isFinite(lat) &&
    Math.abs(lat) <= 90 &&
    typeof lon === "number" &&
    Number.isFinite(lon) &&
    Math.abs(lon) <= 180
  )
}
const clean = (s: unknown) => (typeof s === "string" ? s.trim() || undefined : undefined)

type DirectoryRow = {
  username?: string | null
  mapInfo: { title: string; coordinates: Coordinate }
}
export function directoryPlaces(
  source: "flash" | "blink",
  rows: ReadonlyArray<DirectoryRow>,
): Place[] {
  const byKey = new Map<string, Place>()
  rows.forEach((row) => {
    const coordinate = row?.mapInfo?.coordinates
    const name = clean(row?.mapInfo?.title)
    if (!name || !coordinate || !validPoint(coordinate.latitude, coordinate.longitude))
      return
    const username = clean(row.username)
    const key = [
      source,
      username ?? "",
      coordinate.latitude,
      coordinate.longitude,
      name,
    ].join(":")
    byKey.set(key, { key, source, name, coordinate, username })
  })
  return Array.from(byKey.values())
}

export function btcPlaces(raw: unknown): Place[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map<number, Place>()
  raw.forEach((row) => {
    const name = clean(row?.name)
    if (
      !name ||
      !Number.isSafeInteger(row.id) ||
      row.id <= 0 ||
      row.deleted_at ||
      !validPoint(row.lat, row.lon)
    )
      return
    byId.set(row.id, {
      key: `btcmap:${row.id}`,
      btcId: row.id,
      source: "btcmap",
      name,
      coordinate: { latitude: row.lat, longitude: row.lon },
      address: clean(row.address),
      hours: clean(row.opening_hours),
    })
  })
  return Array.from(byId.values())
}

function longitudeDistance(a: number, b: number) {
  return Math.abs(((a - b + 540) % 360) - 180)
}
export function distanceKm(a: Coordinate, b: Coordinate) {
  const radians = Math.PI / 180
  const h =
    Math.sin(((a.latitude - b.latitude) * radians) / 2) ** 2 +
    Math.cos(a.latitude * radians) *
      Math.cos(b.latitude * radians) *
      Math.sin((longitudeDistance(a.longitude, b.longitude) * radians) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}
export function isInArea(point: Coordinate, area: Area) {
  return (
    Math.abs(point.latitude - area.latitude) <= area.latitudeDelta / 2 &&
    longitudeDistance(point.longitude, area.longitude) <= area.longitudeDelta / 2
  )
}

/** BTC Map can enrich a listing, but two wallet identities always remain independent. */
export function mergePlaces(directories: Place[], btc: Place[], filter: Filter = "all") {
  const merged = directories.map((place) => ({ ...place }))
  const byName = new Map<string, Place[]>()
  for (const place of merged) {
    const title = identity(place.name)
    const group = byName.get(title)
    if (group) group.push(place)
    else byName.set(title, [place])
  }
  const seen = new Set<string>()
  btc.forEach((place) => {
    if (seen.has(place.key)) return
    seen.add(place.key)
    const title = identity(place.name)
    const nearby = title
      ? (byName.get(title) ?? []).filter(
          (candidate) => distanceKm(candidate.coordinate, place.coordinate) <= 0.065,
        )
      : []
    if (nearby.length !== 1 || nearby[0].listedOnBtcMap) {
      merged.push(place)
      return
    }
    const match = nearby[0]
    match.listedOnBtcMap = true
    match.address ??= place.address
    match.hours ??= place.hours
  })
  return merged.filter(
    (p) =>
      filter === "all" ||
      p.source === filter ||
      (filter === "btcmap" && p.listedOnBtcMap),
  )
}

// MapKit's flat north-up map uses the same Mercator scale on both screen axes.
export function pointInViewport(
  point: Coordinate,
  camera: Area,
  size: { width: number; height: number },
) {
  "worklet"
  if (size.width <= 0 || size.height <= 0 || camera.longitudeDelta <= 0) return undefined
  const worldScale = size.width / camera.longitudeDelta
  const mercator = (lat: number) =>
    (Math.asinh(
      Math.tan((Math.max(-85.05113, Math.min(85.05113, lat)) * Math.PI) / 180),
    ) *
      180) /
    Math.PI
  const x =
    size.width / 2 +
    (((point.longitude - camera.longitude + 540) % 360) - 180) * worldScale
  const y =
    size.height / 2 + (mercator(camera.latitude) - mercator(point.latitude)) * worldScale
  if (x < 0 || x > size.width || y < 0 || y > size.height) return undefined
  return { x, y }
}
