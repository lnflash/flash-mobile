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
  for (const row of rows) {
    const coordinate = row?.mapInfo?.coordinates
    const name = clean(row?.mapInfo?.title)
    if (!name || !coordinate || !validPoint(coordinate.latitude, coordinate.longitude))
      continue
    const username = clean(row.username)
    const key = [
      source,
      username ?? "",
      coordinate.latitude,
      coordinate.longitude,
      name,
    ].join(":")
    byKey.set(key, { key, source, name, coordinate, username })
  }
  return Array.from(byKey.values())
}

export function btcPlaces(raw: unknown): Place[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map<number, Place>()
  for (const row of raw) {
    const name = clean(row?.name)
    if (
      !name ||
      !Number.isSafeInteger(row.id) ||
      row.id <= 0 ||
      row.deleted_at ||
      !validPoint(row.lat, row.lon)
    )
      continue
    byId.set(row.id, {
      key: `btcmap:${row.id}`,
      btcId: row.id,
      source: "btcmap",
      name,
      coordinate: { latitude: row.lat, longitude: row.lon },
      address: clean(row.address),
      hours: clean(row.opening_hours),
    })
  }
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

/** Only match across directories. Different named neighbours and same-directory branches survive. */
export function mergePlaces(directories: Place[], btc: Place[], filter: Filter = "all") {
  const byName = new Map<string, Place[]>()
  const merged: Place[] = []
  const add = (place: Place, title: string) => {
    const copy = { ...place }
    const group = byName.get(title)
    if (group) group.push(copy)
    else byName.set(title, [copy])
    merged.push(copy)
  }
  const seen = new Set<string>()
  for (const place of [...directories, ...btc]) {
    if (seen.has(place.key)) continue
    seen.add(place.key)
    if (
      (filter === "flash" || filter === "blink") &&
      place.source !== filter &&
      place.source !== "btcmap"
    )
      continue
    const title = identity(place.name)
    let match: Place | undefined
    let nearest = 0.065
    for (const candidate of byName.get(title) ?? []) {
      if (!title || candidate.source === place.source) continue
      const distance = distanceKm(candidate.coordinate, place.coordinate)
      if (distance <= nearest && (!match || distance < nearest)) {
        nearest = distance
        match = candidate
      }
    }
    if (!match) add(place, title)
    else if (place.source === "btcmap") {
      match.listedOnBtcMap = true
      match.address ??= place.address
      match.hours ??= place.hours
    }
  }
  return merged.filter(
    (p) =>
      filter === "all" ||
      p.source === filter ||
      (filter === "btcmap" && p.listedOnBtcMap),
  )
}
