import {
  btcPlaces,
  directoryPlaces,
  mergePlaces,
  INITIAL_AREA,
  isInArea,
  paymentAddress,
  pointInViewport,
  searchText,
} from "../../app/components/map-screen/map-places"
import { viewportRequest } from "../../app/components/map-screen/use-btc-places"

const site = { latitude: 18.0328222, longitude: -76.8068043 }
const directory = (title: string, username = "shop") => ({
  username,
  mapInfo: { title, coordinates: site },
})
const btc = (id: number, name: string, lat = site.latitude) => ({
  id,
  name,
  lat,
  lon: site.longitude,
})
it("shows the real Kingston place from the website's feed without inventing a wallet", () => {
  const [result] = btcPlaces([btc(27177, "PuzzleIT! Jamaica")])
  expect(result.key).toBe("btcmap:27177")
  expect(isInArea(result.coordinate, INITIAL_AREA)).toBe(true)
  expect(paymentAddress(result)).toBeUndefined()
})
it("combines a shared storefront once and keeps differently named next-door merchants", () => {
  const flash = directoryPlaces("flash", [directory("Café Coco")])
  const nearby = btcPlaces([
    { ...btc(1, "CAFE COCO", site.latitude + 0.0001), address: "24 Main Street" },
    btc(2, "Hotel"),
    btc(2, "Hotel"),
    btc(3, "Cafe Coco", site.latitude + 0.01),
  ])
  const combined = mergePlaces(flash, nearby)
  expect(combined.map((p) => p.name)).toEqual(["Café Coco", "Hotel", "Cafe Coco"])
  expect(combined[0]).toMatchObject({
    source: "flash",
    listedOnBtcMap: true,
    address: "24 Main Street",
  })
  expect(paymentAddress(combined[0])).toBe("shop@flashapp.me")
  expect(mergePlaces(flash, nearby, "btcmap")).toHaveLength(3)
  expect(flash[0].listedOnBtcMap).toBeUndefined()
})
it("keeps the selected directory's payment destination, including when two sources list one storefront", () => {
  const flash = directoryPlaces("flash", [directory("Corner Shop", "corner")])
  const blink = directoryPlaces("blink", [directory("Corner Shop", "bitcoinshop")])
  const places = btcPlaces([btc(6, "Corner Shop")])
  expect(mergePlaces([...flash, ...blink], places).map(paymentAddress)).toEqual([
    "corner@flashapp.me",
    "bitcoinshop@blink.sv",
    undefined,
  ])
  for (const [filter, expected] of [
    ["flash", "corner@flashapp.me"],
    ["blink", "bitcoinshop@blink.sv"],
  ] as const) {
    const merged = mergePlaces([...flash, ...blink], places, filter)
    expect(merged).toHaveLength(1)
    expect(paymentAddress(merged[0])).toBe(expected)
  }
})
it("ignores incomplete and retired locations and retains distinct non-Latin names", () => {
  const valid = btc(1, "茶店")
  expect(
    btcPlaces([
      null,
      {},
      {
        ...valid,
        // eslint-disable-next-line camelcase -- external API field
        deleted_at: "yesterday",
      },
      { ...valid, lat: null },
      { ...valid, lon: 181 },
      { ...valid, name: " " },
      valid,
    ]),
  ).toHaveLength(1)
  expect(searchText("  CAFÉ ")).toBe("cafe")
  expect(searchText("茶店")).toBe("茶店")
})
it("handles both sides of the date line, limits wide queries and rounds precise coordinates", () => {
  const area = {
    latitude: 5.421321,
    longitude: 179.932125,
    latitudeDelta: 2,
    longitudeDelta: 4,
  }
  expect(isInArea({ latitude: 5, longitude: -179 }, area)).toBe(true)
  expect(isInArea({ latitude: 5, longitude: -175 }, area)).toBe(false)
  expect(viewportRequest(area)).toMatch(/^lat=5\.4&lon=179\.9&radius_km=\d+$/)
  expect(viewportRequest({ ...area, latitudeDelta: 85, longitudeDelta: 180 })).toContain(
    "radius_km=500",
  )
})

it("places a pin on a north-up map across the date line and excludes offscreen points", () => {
  const area = { latitude: 0, longitude: 179, latitudeDelta: 4, longitudeDelta: 4 }
  const size = { width: 400, height: 400 }
  expect(pointInViewport(area, area, size)).toEqual({ x: 200, y: 200 })
  const east = pointInViewport({ latitude: 1, longitude: -180 }, area, size)
  expect(east?.x).toBe(300)
  expect(east?.y).toBeCloseTo(100, 1)
  expect(pointInViewport({ latitude: 0, longitude: 160 }, area, size)).toBeUndefined()
})
