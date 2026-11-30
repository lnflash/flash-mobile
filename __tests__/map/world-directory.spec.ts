/* eslint-disable camelcase -- BTC Map wire fixtures */
import { buildPinIndex } from "../../app/components/map-screen/world-pins"
import {
  refreshChanges,
  type Changes,
} from "../../app/components/map-screen/world-changes"
import type { Place } from "../../app/components/map-screen/map-places"
const place = (id: number, longitude: number, latitude = 0): Place => ({
  key: String(id),
  name: "Shop " + id,
  source: "btcmap",
  coordinate: { latitude, longitude },
})
const area = (longitudeDelta: number, longitude = 0) => ({
  longitude,
  latitude: 0,
  longitudeDelta,
  latitudeDelta: longitudeDelta,
})
const cursor = "2026-11-29T11:00:00.000Z"
const old: Changes = { cursor, checked: 0, records: [[10, 1, 1, "Old name"], [50]] }
const row = (id: number, time: number) => ({
  id,
  lat: 2,
  lon: 3,
  name: "New name",
  updated_at: new Date(Date.parse(cursor) + time).toISOString(),
})
it("expands a worldwide cluster down to individual shops and preserves the entire count", () => {
  const idx = buildPinIndex([place(1, 24.91), place(2, 24.94), place(3, -74)])
  const pins = idx.query(area(360), 400)
  expect(pins.reduce((s, p) => s + ("members" in p ? p.members.length : 1), 0)).toBe(3)
  expect(pins.some((p) => "members" in p && p.members.length === 2)).toBe(true)
  expect(idx.query(area(0.001, 24.91), 400).map((p) => p.key)).toEqual(["1"])
})
it("counts buffered cells once across the date line and keeps collocated businesses accessible", () => {
  const idx = buildPinIndex([
    place(1, 179.99),
    place(2, -179.99),
    place(3, -179.99),
    place(4, 80),
  ])
  expect(
    idx
      .inArea(area(0.1, 180))
      .map((p) => p.key)
      .sort(),
  ).toEqual(["1", "2", "3"])
  const pins = idx.query(area(0.1, 180), 400)
  expect(
    pins.flatMap((p) => ("members" in p ? p.members.map((q) => q.key) : [p.key])).sort(),
  ).toEqual(["1", "2", "3"])
})
it("replays a full page boundary, retains older tombstones, and upserts moves and deletes", async () => {
  const a = row(10, 10),
    b = row(11, 10),
    c = { ...row(12, 10), deleted_at: cursor }
  const get = jest
    .fn()
    .mockResolvedValueOnce([a, b])
    .mockResolvedValueOnce([a, b])
    .mockResolvedValueOnce([a, b, c])
  const result = await refreshChanges(old, get, 2)
  expect(result.records).toEqual([
    [10, 2, 3, "New name", "", ""],
    [50],
    [11, 2, 3, "New name", "", ""],
    [12],
  ])
  expect(result.checked).toBeGreaterThan(0)
  expect(get.mock.calls[2][0]).toContain("limit=4")
  expect(get.mock.calls[1][0]).toContain(encodeURIComponent("2026-11-29T11:00:00.009Z"))
})
it("discards an incomplete refresh without advancing the old cursor", async () => {
  const get = jest
    .fn()
    .mockResolvedValueOnce([row(2, 20)])
    .mockRejectedValueOnce(new Error("offline"))
  await expect(refreshChanges(old, get, 1)).rejects.toThrow("offline")
  expect(old.records).toHaveLength(2)
  expect(old.cursor).toBe(cursor)
  await expect(refreshChanges(old, async () => [{}])).rejects.toThrow()
})
