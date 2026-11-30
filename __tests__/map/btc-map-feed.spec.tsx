import { act, renderHook } from "@testing-library/react-native"
import { useBtcPlaces } from "../../app/components/map-screen/use-btc-places"

const original = global.fetch
const fetcher = jest.fn()
const place = (id: number) => ({ id, name: "Coffee", lat: 18, lon: -77 })
const ok = (id: number) => ({ ok: true, status: 200, json: async () => [place(id)] })
async function start() {
  await act(async () => {
    jest.advanceTimersByTime(450)
  })
}
beforeEach(() => {
  jest.useFakeTimers()
  fetcher.mockReset()
  global.fetch = fetcher
})
afterEach(() => {
  global.fetch = original
  jest.useRealTimers()
})

it("waits for typing to pause and excludes superseded responses, even if the native fetch ignores AbortSignal", async () => {
  let finish: (value: unknown) => void = () => undefined
  fetcher
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    .mockResolvedValueOnce(ok(2))
  const { result, rerender } = renderHook(
    ({ key }: { key: string }) => useBtcPlaces(key, 0, true),
    { initialProps: { key: "name=Ca" } },
  )
  expect(fetcher).not.toHaveBeenCalled()
  await start()
  rerender({ key: "name=Cafe%20Two" })
  await start()
  expect(result.current.places[0]?.btcId).toBe(2)
  await act(async () => {
    finish(ok(1))
  })
  expect(result.current.places[0]?.btcId).toBe(2)
  expect(fetcher.mock.calls[1][0]).toContain("name=Cafe%20Two")
  expect(fetcher.mock.calls[1][1].credentials).toBe("omit")
})
it("retains the last good places for the area when an explicit refresh is offline", async () => {
  fetcher.mockResolvedValueOnce(ok(3)).mockRejectedValueOnce(new Error("offline"))
  const { result, rerender } = renderHook(
    ({ refresh }: { refresh: number }) =>
      useBtcPlaces("lat=18&lon=-77&radius_km=120", refresh, true),
    { initialProps: { refresh: 0 } },
  )
  await start()
  expect(result.current.failed).toBe(false)
  rerender({ refresh: 1 })
  await start()
  expect(result.current.failed).toBe(true)
  expect(result.current.places[0]?.btcId).toBe(3)
})
it("does not call the API for an inactive screen or an empty search", async () => {
  const { rerender } = renderHook(
    ({ key, focus }: { key: string; focus: boolean }) => useBtcPlaces(key, 0, focus),
    { initialProps: { key: "name=Test", focus: false } },
  )
  await start()
  rerender({ key: "", focus: true })
  await start()
  expect(fetcher).not.toHaveBeenCalled()
})

it("keeps the previous viewport pins during a zoom, then replaces them with the new result", async () => {
  let finish!: (value: unknown) => void
  fetcher.mockResolvedValueOnce(ok(61)).mockReturnValueOnce(
    new Promise((r) => {
      finish = r
    }),
  )
  const { result, rerender } = renderHook(
    ({ key }: { key: string }) => useBtcPlaces(key, 0, true),
    { initialProps: { key: "lat=18.1&lon=-77&radius_km=32" } },
  )
  await start()
  rerender({ key: "lat=18.1&lon=-77&radius_km=64" })
  expect(result.current.places.map((p) => p.btcId)).toEqual([61])
  await start()
  expect(result.current.busy).toBe(true)
  expect(result.current.places.map((p) => p.btcId)).toEqual([61])
  await act(async () => {
    finish(ok(62))
  })
  expect(result.current.places.map((p) => p.btcId)).toEqual([62])
})

it("shows nearby places from an earlier, wider search before the next response", async () => {
  const first = { ...place(81), lat: 40.54, lon: 14.5 }
  const second = { ...place(82), lat: 40.31, lon: 14.5 }
  fetcher
    .mockResolvedValueOnce({ ok: true, json: async () => [first, second] })
    .mockResolvedValueOnce({ ok: true, json: async () => [first] })
  const { result, rerender } = renderHook(
    ({ key }: { key: string }) => useBtcPlaces(key, 0, true),
    { initialProps: { key: "lat=40.5&lon=14.5&radius_km=128" } },
  )
  await start()
  rerender({ key: "lat=40.5&lon=14.5&radius_km=16" })
  await start()
  expect(result.current.places.map((p) => p.btcId)).toEqual([81])
  rerender({ key: "lat=40.4&lon=14.5&radius_km=64" })
  expect(result.current.places.map((p) => p.btcId)).toEqual([81, 82])
  expect(result.current.busy).toBe(true)
})
