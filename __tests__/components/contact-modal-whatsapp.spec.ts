import { Linking } from "react-native"
import Toast from "react-native-toast-message"

import {
  openSupportEmailAction,
  openWhatsAppAction,
} from "../../app/components/contact-modal/contact-modal.logic"
import {
  CONTACT_EMAIL_ADDRESS,
  WHATSAPP_BRIDGE_NUMBER_URL,
  WHATSAPP_BRIDGE_URL,
} from "../../app/config"
import { loadAllLocales } from "../../app/i18n/i18n-util.sync"
import {
  fetchWhatsAppSupportPhone,
  resolveWhatsAppSupportUrl,
} from "../../app/utils/external"

beforeAll(() => {
  loadAllLocales()
})

const reply = (status: number, body: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response)

const MSG = "Flash 0.6.8 (91) · Pixel 7 · account rewards_notifier"
const FALLBACK = "https://wa.flashapp.me/"

describe("support bridge constants", () => {
  it("point at the bridge and its number endpoint", () => {
    expect(WHATSAPP_BRIDGE_URL).toBe("https://wa.flashapp.me")
    expect(WHATSAPP_BRIDGE_NUMBER_URL).toBe("https://wa.flashapp.me/number")
  })
})

describe("resolveWhatsAppSupportUrl", () => {
  let fetchSpy: jest.SpyInstance

  beforeEach(() => {
    fetchSpy = jest.spyOn(global, "fetch")
  })
  afterEach(() => {
    fetchSpy.mockRestore()
    jest.useRealTimers()
  })

  it("connected: wa.me with the bridge's number and the encoded message", async () => {
    fetchSpy.mockResolvedValue(
      reply(200, { ok: true, uptime: 1.2, phone: "18762536977" }),
    )
    const url = await resolveWhatsAppSupportUrl(MSG)
    expect(url).toBe(`https://wa.me/18762536977?text=${encodeURIComponent(MSG)}`)
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://wa.flashapp.me/number",
      expect.objectContaining({ signal: expect.anything() }),
    )
  })

  it("empty or missing message: no ?text=", async () => {
    fetchSpy.mockResolvedValue(reply(200, { ok: true, phone: "18762536977" }))
    expect(await resolveWhatsAppSupportUrl("")).toBe("https://wa.me/18762536977")
    expect(await resolveWhatsAppSupportUrl()).toBe("https://wa.me/18762536977")
  })

  it("503: falls back to the bridge page", async () => {
    fetchSpy.mockResolvedValue(reply(503, { ok: false }))
    expect(await resolveWhatsAppSupportUrl()).toBe(FALLBACK)
  })

  it("fallback keeps the message", async () => {
    fetchSpy.mockResolvedValue(reply(503, { ok: false, phone: null }))
    expect(await resolveWhatsAppSupportUrl("hi there")).toBe(
      `${FALLBACK}?text=hi%20there`,
    )
  })

  it("200 with ok:false: falls back", async () => {
    fetchSpy.mockResolvedValue(reply(200, { ok: false, phone: "18762536977" }))
    expect(await resolveWhatsAppSupportUrl()).toBe(FALLBACK)
  })

  const badPhones: unknown[] = [
    "+18762536977",
    "abc",
    "123456",
    "1234567890123456",
    "",
    null,
    18762536977,
  ]
  badPhones.forEach((phone) => {
    it(`bad phone ${JSON.stringify(phone)}: falls back`, async () => {
      fetchSpy.mockResolvedValue(reply(200, { ok: true, phone }))
      expect(await resolveWhatsAppSupportUrl()).toBe(FALLBACK)
    })
  })

  it("invalid JSON: falls back", async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("bad json")
      },
    } as unknown as Response)
    expect(await resolveWhatsAppSupportUrl()).toBe(FALLBACK)
  })

  it("network error: falls back and does not throw", async () => {
    fetchSpy.mockRejectedValue(new TypeError("Network request failed"))
    await expect(resolveWhatsAppSupportUrl("x")).resolves.toBe(`${FALLBACK}?text=x`)
  })

  it("timeout after 3 seconds: aborts and falls back", async () => {
    jest.useFakeTimers()
    fetchSpy.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")))
        }),
    )
    const pending = resolveWhatsAppSupportUrl()
    await jest.advanceTimersByTimeAsync(2900)
    let settled = false
    pending.then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    await jest.advanceTimersByTimeAsync(200)
    await expect(pending).resolves.toBe(FALLBACK)
  })

  it("leaves no timer pending after a successful resolve", async () => {
    jest.useFakeTimers()
    fetchSpy.mockResolvedValue(reply(200, { ok: true, phone: "18762536977" }))
    await resolveWhatsAppSupportUrl()
    expect(jest.getTimerCount()).toBe(0)
  })
})

describe("fetchWhatsAppSupportPhone", () => {
  let fetchSpy: jest.SpyInstance
  beforeEach(() => {
    fetchSpy = jest.spyOn(global, "fetch")
  })
  afterEach(() => {
    fetchSpy.mockRestore()
    jest.useRealTimers()
  })

  it("returns the digits for a connected number and leaves no timer", async () => {
    jest.useFakeTimers()
    fetchSpy.mockResolvedValue(reply(200, { ok: true, phone: "18762536977" }))
    expect(await fetchWhatsAppSupportPhone()).toBe("18762536977")
    expect(jest.getTimerCount()).toBe(0)
  })

  const nullCases: Array<[string, Response]> = [
    ["503", reply(503, { ok: false })],
    ["ok:false", reply(200, { ok: false, phone: "18762536977" })],
    ["bad phone", reply(200, { ok: true, phone: "+1876" })],
  ]
  nullCases.forEach(([name, res]: [string, Response]) => {
    it(`returns null on ${name}`, async () => {
      fetchSpy.mockResolvedValue(res)
      expect(await fetchWhatsAppSupportPhone()).toBeNull()
    })
  })

  it("returns null on invalid JSON", async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => {
        throw new SyntaxError("bad")
      },
    } as unknown as Response)
    expect(await fetchWhatsAppSupportPhone()).toBeNull()
  })

  it("returns null on a network error", async () => {
    fetchSpy.mockRejectedValue(new TypeError("offline"))
    expect(await fetchWhatsAppSupportPhone()).toBeNull()
  })

  it("returns null on timeout and clears the timer", async () => {
    jest.useFakeTimers()
    fetchSpy.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve: unknown, reject: (e: Error) => void) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")))
        }),
    )
    const pending = fetchWhatsAppSupportPhone()
    await jest.advanceTimersByTimeAsync(3100)
    expect(await pending).toBeNull()
    expect(jest.getTimerCount()).toBe(0)
  })
})

describe("openWhatsAppAction", () => {
  let fetchSpy: jest.SpyInstance
  beforeEach(() => {
    fetchSpy = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(reply(200, { ok: true, phone: "18762536977" }))
  })
  afterEach(() => fetchSpy.mockRestore())

  it("opens the resolved URL with the message", async () => {
    const spy = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
    await openWhatsAppAction("hi from tests")
    expect(spy).toHaveBeenCalledWith("https://wa.me/18762536977?text=hi%20from%20tests")
    spy.mockRestore()
  })

  it("opens the fallback when the bridge is down", async () => {
    fetchSpy.mockResolvedValue(reply(503, { ok: false }))
    const spy = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
    await openWhatsAppAction("hi")
    expect(spy).toHaveBeenCalledWith("https://wa.flashapp.me/?text=hi")
    spy.mockRestore()
  })

  it("shows the email-fallback toast and never rejects when the link cannot open", async () => {
    const openSpy = jest
      .spyOn(Linking, "openURL")
      .mockRejectedValue(new Error("No Activity found to handle Intent"))
    const toastSpy = jest.spyOn(Toast, "show").mockImplementation(() => {})

    await expect(openWhatsAppAction("hi")).resolves.toBeUndefined()

    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        text2: expect.stringContaining(CONTACT_EMAIL_ADDRESS),
      }),
    )
    openSpy.mockRestore()
    toastSpy.mockRestore()
  })

  it("empty message: toast and no rejection when opening fails", async () => {
    const openSpy = jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("nope"))
    const toastSpy = jest.spyOn(Toast, "show").mockImplementation(() => {})
    await expect(openWhatsAppAction("")).resolves.toBeUndefined()
    expect(openSpy).toHaveBeenCalledWith("https://wa.me/18762536977")
    expect(toastSpy).toHaveBeenCalledTimes(1)
    openSpy.mockRestore()
    toastSpy.mockRestore()
  })

  it("ignores a second call while the first is in flight, then works again", async () => {
    let release: (r: Response) => void = () => {}
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        }),
    )
    const openSpy = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)

    const first = openWhatsAppAction("a")
    const second = openWhatsAppAction("a")
    await expect(second).resolves.toBeUndefined()
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    release(reply(200, { ok: true, phone: "18762536977" }))
    await first
    expect(openSpy).toHaveBeenCalledTimes(1)

    await openWhatsAppAction("b")
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(openSpy).toHaveBeenCalledTimes(2)
    openSpy.mockRestore()
  })
})

describe("openSupportEmailAction", () => {
  it("opens the support mailto", async () => {
    const spy = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
    await openSupportEmailAction()
    expect(spy).toHaveBeenCalledWith(`mailto:${CONTACT_EMAIL_ADDRESS}`)
    spy.mockRestore()
  })

  it("shows the address and resolves when no mail app can open it", async () => {
    const spy = jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("no app"))
    const toastSpy = jest.spyOn(Toast, "show").mockImplementation(() => {})
    await expect(openSupportEmailAction()).resolves.toBeUndefined()
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ text2: expect.stringContaining(CONTACT_EMAIL_ADDRESS) }),
    )
    spy.mockRestore()
    toastSpy.mockRestore()
  })
})
