/**
 * The runtime's subscriptions on the real nostr-tools SimplePool, with only
 * the WebSocket faked. subscription-registry.spec.ts fakes the pool itself and
 * takes the order of its reports as given; this spec checks that order in the
 * installed library, and what the app's own foreground and background calls
 * put on the wire.
 */
import type { Filter } from "nostr-tools"

let mockRefusing = false
const mockSockets: MockWebSocket[] = []
const mockRequests: { url: string; filter: Filter }[] = []

class MockWebSocket {
  static OPEN = 1
  url: string
  readyState = 0
  onopen?: () => void
  onerror?: () => void
  onclose?: (ev: { message?: string }) => void
  onmessage?: (ev: { data: string }) => void

  constructor(url: string) {
    this.url = url
    mockSockets.push(this)
    const refused = mockRefusing
    setTimeout(() => {
      if (refused) {
        this.readyState = 3
        this.onerror?.()
        return
      }
      this.readyState = 1
      this.onopen?.()
    }, 5)
  }

  // A relay with nothing stored: every request is answered with EOSE.
  send(raw: string) {
    const [type, id, filter] = JSON.parse(raw)
    if (type !== "REQ") return
    mockRequests.push({ url: this.url, filter })
    setTimeout(() => this.onmessage?.({ data: JSON.stringify(["EOSE", id]) }), 5)
  }

  close() {
    this.readyState = 3
    setTimeout(() => this.onclose?.({}), 0)
  }
}

jest.mock("nostr-tools", () => {
  const actual = jest.requireActual("nostr-tools")
  return {
    ...actual,
    SimplePool: class extends actual.SimplePool {
      constructor() {
        super({ websocketImplementation: MockWebSocket })
      }
    },
  }
})

// Loaded here and not imported: the runtime module makes a pool, and with it
// reads MockWebSocket, as soon as it is loaded.
/* eslint-disable @typescript-eslint/no-var-requires */
const { SimplePool } = require("nostr-tools")
const { NostrRuntime } = require("@app/nostr/runtime/NostrRuntime")
const { RelayManager } = require("@app/nostr/runtime/RelayManager")
/* eslint-enable @typescript-eslint/no-var-requires */

const DEFAULT_RELAYS: string[] = new RelayManager().getReadRelays()
// The inbox listens on more relays than the runtime's default ones.
const INBOX_RELAYS = ["wss://relay.flashapp.me", ...DEFAULT_RELAYS]
const GIFT_WRAPS: Filter = { kinds: [1059] }

const onWire = (urls: string[]) => urls.map((url) => `${url}/`).sort()
const giftWrapRequests = () =>
  mockRequests.filter(({ filter }) => filter.kinds?.includes(1059))

let random: jest.SpyInstance
let runtime: InstanceType<typeof NostrRuntime>

beforeEach(() => {
  jest.useFakeTimers()
  // The middle of the range: a retry waits exactly its nominal time.
  random = jest.spyOn(Math, "random").mockReturnValue(0.5)
  mockRefusing = false
  mockSockets.length = 0
  mockRequests.length = 0
  runtime = new NostrRuntime()
})

afterEach(() => {
  runtime.stop()
  random.mockRestore()
  jest.useRealTimers()
})

describe("nostr-tools' SimplePool, when it reaches none of a subscription's relays", () => {
  it("reports the end of stored events and then the close, in one turn", async () => {
    mockRefusing = true
    const reports: string[] = []

    new SimplePool().subscribeMany(DEFAULT_RELAYS, GIFT_WRAPS, {
      oneose: () => {
        reports.push("end of stored events")
        Promise.resolve().then(() => reports.push("next turn"))
      },
      onclose: () => reports.push("close"),
    })
    await jest.advanceTimersByTimeAsync(100)

    expect(mockSockets).toHaveLength(DEFAULT_RELAYS.length)
    expect(reports).toEqual(["end of stored events", "close", "next turn"])
  })
})

describe("the runtime's subscriptions on a real pool", () => {
  it("try again after a wait, and ask for the whole history until relays have sent it", async () => {
    mockRefusing = true
    runtime.ensureSubscription("inbox", GIFT_WRAPS, undefined, undefined, INBOX_RELAYS)

    // Tried at the start, a second later and two seconds after that.
    await jest.advanceTimersByTimeAsync(900)
    expect(mockSockets).toHaveLength(INBOX_RELAYS.length)
    await jest.advanceTimersByTimeAsync(3100)
    expect(mockSockets).toHaveLength(3 * INBOX_RELAYS.length)
    expect(mockRequests).toEqual([])

    mockRefusing = false
    runtime.onForeground()
    await jest.advanceTimersByTimeAsync(100)
    expect(mockRequests.map(({ url }) => url).sort()).toEqual(onWire(INBOX_RELAYS))
    expect(mockRequests.map(({ filter }) => filter.since)).toEqual(
      INBOX_RELAYS.map(() => undefined),
    )

    // The relays have answered: from now on the last days are enough.
    mockRequests.length = 0
    runtime.onForeground()
    await jest.advanceTimersByTimeAsync(100)
    expect(mockRequests.map(({ filter }) => typeof filter.since)).toEqual(
      INBOX_RELAYS.map(() => "number"),
    )
  })

  it("try at once on another network, and leave alone what works or is in the background", async () => {
    mockRefusing = true
    runtime.ensureSubscription("inbox", GIFT_WRAPS, undefined, undefined, INBOX_RELAYS)
    // Tries after 0, 1, 3 and 7 seconds; the next would be after 15.
    await jest.advanceTimersByTimeAsync(7500)
    expect(mockSockets).toHaveLength(4 * INBOX_RELAYS.length)

    runtime.onNetworkChange()
    await jest.advanceTimersByTimeAsync(100)
    expect(mockSockets).toHaveLength(5 * INBOX_RELAYS.length)
    mockRefusing = false
    // The waits started over.
    await jest.advanceTimersByTimeAsync(1100)
    expect(mockSockets).toHaveLength(6 * INBOX_RELAYS.length)
    expect(mockRequests).toHaveLength(INBOX_RELAYS.length)

    runtime.onNetworkChange()
    await jest.advanceTimersByTimeAsync(100)
    expect(mockRequests).toHaveLength(INBOX_RELAYS.length)

    runtime.onBackground()
    await jest.advanceTimersByTimeAsync(100)
    runtime.onNetworkChange()
    await jest.advanceTimersByTimeAsync(5000)
    expect(mockRequests).toHaveLength(INBOX_RELAYS.length)
    expect(mockSockets).toHaveLength(6 * INBOX_RELAYS.length)
  })

  it("close every connection in the background, open none there, and start on new ones in front", async () => {
    runtime.ensureSubscription("inbox", GIFT_WRAPS, undefined, undefined, INBOX_RELAYS)
    runtime.ensureSubscription("contacts", { kinds: [3] })
    await jest.advanceTimersByTimeAsync(100)
    const earlier = [...mockSockets]
    expect(earlier.map(({ url }) => url).sort()).toEqual(onWire(INBOX_RELAYS))
    expect(earlier.map(({ readyState }) => readyState)).toEqual(earlier.map(() => 1))

    runtime.onBackground()
    await jest.advanceTimersByTimeAsync(5000)
    expect(earlier.map(({ readyState }) => readyState)).toEqual(earlier.map(() => 3))
    expect(mockSockets).toHaveLength(earlier.length)

    mockRequests.length = 0
    runtime.onForeground()
    await jest.advanceTimersByTimeAsync(100)
    const opened = mockSockets.slice(earlier.length)
    expect(opened.map(({ url }) => url).sort()).toEqual(onWire(INBOX_RELAYS))
    expect(
      giftWrapRequests()
        .map(({ url }) => url)
        .sort(),
    ).toEqual(onWire(INBOX_RELAYS))
    expect(mockRequests).toHaveLength(INBOX_RELAYS.length + DEFAULT_RELAYS.length)
  })
})
