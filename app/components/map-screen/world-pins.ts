import { isInArea, type Area, type Coordinate, type Place } from "./map-places"

export type Cluster = { key: string; coordinate: Coordinate; members: Place[] }
export type MapPin = Cluster | Place
type Point = { x: number; y: number; place: Place }
const BASE = 64
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const xOf = (lon: number) => (lon + 180) / 360
function yOf(lat: number) {
  const angle = (clamp(lat, -85.05112878, 85.05112878) * Math.PI) / 180
  return clamp((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2, 0, 1)
}
function addCell(cells: Map<number, Point[]>, p: Point, n: number) {
  const x = Math.floor(p.x * n) % n
  const y = Math.min(n - 1, Math.floor(p.y * n))
  const id = y * n + x
  const cell = cells.get(id)
  if (cell) cell.push(p)
  else cells.set(id, [p])
}
function bounds(area: Area, n: number, margin = 0) {
  const halfWidth = Math.min(360, area.longitudeDelta) / 720
  const north = yOf(area.latitude + area.latitudeDelta / 2)
  const south = yOf(area.latitude - area.latitudeDelta / 2)
  return {
    left: Math.floor((xOf(area.longitude) - halfWidth) * n) - margin,
    right: Math.floor((xOf(area.longitude) + halfWidth) * n) + margin,
    top: clamp(Math.floor(north * n) - margin, 0, n - 1),
    bottom: clamp(Math.floor(south * n) + margin, 0, n - 1),
  }
}
type Bounds = ReturnType<typeof bounds>
function visit(b: Bounds, n: number, callback: (id: number) => void) {
  const end = Math.min(b.right, b.left + n - 1)
  for (let y = b.top; y <= b.bottom; y += 1)
    for (let x = b.left; x <= end; x += 1) callback(y * n + (((x % n) + n) % n))
}
function makePin(group: Point[], id: number, n: number): MapPin {
  if (group.length === 1) return group[0].place
  let latitude = 0
  let longitude = 0
  for (const { place } of group) {
    latitude += place.coordinate.latitude
    longitude += place.coordinate.longitude === 180 ? -180 : place.coordinate.longitude
  }
  return {
    key: `cluster:${n}:${id}`,
    members: group.map((p) => p.place),
    coordinate: {
      latitude: latitude / group.length,
      longitude: longitude / group.length,
    },
  }
}
export function buildPinIndex(places: Place[]) {
  const base = new Map<number, Point[]>()
  for (const place of places) {
    addCell(
      base,
      {
        place,
        x: xOf(place.coordinate.longitude) % 1,
        y: yOf(place.coordinate.latitude),
      },
      BASE,
    )
  }
  const overview = new Map<number, Map<number, MapPin>>()
  function query(area: Area, width: number): MapPin[] {
    if (!Number.isFinite(area.longitudeDelta) || area.longitudeDelta <= 0) return []
    const level = clamp(
      Math.round(Math.log2((360 * width) / (64 * area.longitudeDelta))),
      2,
      20,
    )
    const n = 2 ** level
    const visible = bounds(area, n, 1)
    const pins: MapPin[] = []
    if (n <= BASE) {
      let cached = overview.get(n)
      if (!cached) {
        const cells = new Map<number, Point[]>()
        for (const group of base.values())
          for (const point of group) addCell(cells, point, n)
        cached = new Map()
        for (const [id, group] of cells) cached.set(id, makePin(group, id, n))
        overview.set(n, cached)
      }
      const index = cached
      visit(visible, n, (id) => {
        const pin = index.get(id)
        if (pin) pins.push(pin)
      })
      return pins
    }
    const scale = n / BASE
    const coarse = {
      left: Math.floor(visible.left / scale),
      right: Math.floor(visible.right / scale),
      top: Math.floor(visible.top / scale),
      bottom: Math.floor(visible.bottom / scale),
    }
    const cells = new Map<number, Point[]>()
    visit(coarse, BASE, (id) => {
      for (const p of base.get(id) ?? []) {
        const x = Math.floor(p.x * n)
        const y = Math.min(n - 1, Math.floor(p.y * n))
        const offset = (((x - visible.left) % n) + n) % n
        if (
          y >= visible.top &&
          y <= visible.bottom &&
          offset <= visible.right - visible.left
        )
          addCell(cells, p, n)
      }
    })
    for (const [id, group] of cells) pins.push(makePin(group, id, n))
    return pins
  }
  function inArea(area: Area) {
    const result: Place[] = []
    visit(bounds(area, BASE), BASE, (id) => {
      for (const { place } of base.get(id) ?? [])
        if (isInArea(place.coordinate, area)) result.push(place)
    })
    return result
  }
  return { query, inArea }
}
