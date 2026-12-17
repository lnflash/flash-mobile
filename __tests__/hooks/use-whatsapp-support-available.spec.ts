import { act, renderHook } from "@testing-library/react-native"

import {
  resetWhatsAppSupportCache,
  useWhatsAppSupportAvailable,
} from "../../app/hooks/use-whatsapp-support-available"

const reply = (status: number, body: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body } as Response)

const GOOD = reply(200, { ok: true, phone: "18762536977" })

describe("useWhatsAppSupportAvailable", () => {
  let fetchSpy: jest.SpyInstance

  beforeEach(() => {
    resetWhatsAppSupportCache()
    fetchSpy = jest.spyOn(global, "fetch")
  })
  afterEach(() => {
    fetchSpy.mockRestore()
    jest.useRealTimers()
  })

  it("is hidden first, then available after a good response", async () => {
    fetchSpy.mockResolvedValue(GOOD)
    const { result } = renderHook(() => useWhatsAppSupportAvailable())
    expect(result.current).toBe(false)
    await act(async () => {})
    expect(result.current).toBe(true)
  })

  const failures: Array<[string, () => Promise<Response>]> = [
    ["503", async () => reply(503, { ok: false })],
    ["ok:false", async () => reply(200, { ok: false, phone: "18762536977" })],
    ["bad phone", async () => reply(200, { ok: true, phone: "abc" })],
    ["network error", async () => Promise.reject(new TypeError("offline"))],
  ]
  failures.forEach(([name, impl]: [string, () => Promise<Response>]) => {
    it(`stays hidden on ${name}`, async () => {
      fetchSpy.mockImplementation(impl)
      const { result } = renderHook(() => useWhatsAppSupportAvailable())
      await act(async () => {})
      expect(result.current).toBe(false)
    })
  })

  it("stays hidden when the check times out", async () => {
    jest.useFakeTimers()
    fetchSpy.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve: unknown, reject: (e: Error) => void) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")))
        }),
    )
    const { result } = renderHook(() => useWhatsAppSupportAvailable())
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3100)
    })
    expect(result.current).toBe(false)
  })

  it("renders available at once from a cache younger than 60 s, with no new fetch", async () => {
    jest.useFakeTimers()
    fetchSpy.mockResolvedValue(GOOD)
    const first = renderHook(() => useWhatsAppSupportAvailable())
    await act(async () => {})
    expect(first.result.current).toBe(true)
    first.unmount()

    await act(async () => {
      await jest.advanceTimersByTimeAsync(59_000)
    })
    const second = renderHook(() => useWhatsAppSupportAvailable())
    expect(second.result.current).toBe(true)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it("checks again once the cache is older than 60 s", async () => {
    jest.useFakeTimers()
    fetchSpy.mockResolvedValue(GOOD)
    const first = renderHook(() => useWhatsAppSupportAvailable())
    await act(async () => {})
    first.unmount()

    await act(async () => {
      await jest.advanceTimersByTimeAsync(61_000)
    })
    const second = renderHook(() => useWhatsAppSupportAvailable())
    expect(second.result.current).toBe(false)
    await act(async () => {})
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(second.result.current).toBe(true)
  })

  it("a check that finishes after unmount does not warm the cache", async () => {
    let release: (r: Response) => void = () => {}
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve: (r: Response) => void) => {
          release = resolve
        }),
    )
    const first = renderHook(() => useWhatsAppSupportAvailable())
    first.unmount()
    await act(async () => {
      release(GOOD)
    })

    fetchSpy.mockResolvedValue(GOOD)
    const second = renderHook(() => useWhatsAppSupportAvailable())
    expect(second.result.current).toBe(false)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    await act(async () => {})
    expect(second.result.current).toBe(true)
  })

  it("two hooks mounted together share one fetch", async () => {
    fetchSpy.mockResolvedValue(GOOD)
    const a = renderHook(() => useWhatsAppSupportAvailable())
    const b = renderHook(() => useWhatsAppSupportAvailable())
    await act(async () => {})
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(a.result.current).toBe(true)
    expect(b.result.current).toBe(true)
  })

  const recheckCases: Array<[string, Response, boolean]> = [
    ["good", GOOD, true],
    ["bad", reply(503, { ok: false }), false],
  ]
  recheckCases.forEach(([name, second, expected]: [string, Response, boolean]) => {
    it(`stale re-check reads hidden until it resolves (${name})`, async () => {
      jest.useFakeTimers()
      fetchSpy.mockResolvedValueOnce(GOOD)
      const hook = renderHook(
        (props: { enabled: boolean }) => useWhatsAppSupportAvailable(props.enabled),
        { initialProps: { enabled: true } },
      )
      await act(async () => {})
      expect(hook.result.current).toBe(true)

      hook.rerender({ enabled: false })
      await act(async () => {
        await jest.advanceTimersByTimeAsync(120_000)
      })

      let release: (r: Response) => void = () => {}
      fetchSpy.mockImplementationOnce(
        () =>
          new Promise<Response>((resolve: (r: Response) => void) => {
            release = resolve
          }),
      )
      hook.rerender({ enabled: true })
      expect(hook.result.current).toBe(false)

      await act(async () => {
        release(second)
      })
      expect(hook.result.current).toBe(expected)
    })
  })
})
