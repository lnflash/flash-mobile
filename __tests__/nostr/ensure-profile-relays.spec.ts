/**
 * The relay check against the real nostr-tools SimplePool, with only the
 * WebSocket faked. The other spec fakes the pool itself, so it can only test
 * what its author believed the pool does; this one proves how a real EOSE, a
 * CLOSED (auth-required), a refused connection, a dropped connection and a
 * silent relay reach `queryRelayForProfile` and `checkProfile`.
 */
import { finalizeEvent } from "nostr-tools"

type Mode = "empty" | "found" | "auth" | "refuse" | "drop" | "silent"

const SECRET = new Uint8Array(32).fill(7)
const mockProfile = finalizeEvent(
  // eslint-disable-next-line camelcase
  { kind: 0, content: '{"name":"real"}', tags: [], created_at: 1700000000 },
  SECRET,
)
const PK = mockProfile.pubkey

let mockModes: Record<string, Mode> = {}
const mockModeFor = (url: string): Mode => mockModes[url.replace(/\/$/, "")] ?? "empty"

class MockWebSocket {
  url: string
  readyState = 0
  onopen?: () => void
  onerror?: () => void
  onclose?: (ev: { message?: string }) => void
  onmessage?: (ev: { data: string }) => void

  constructor(url: string) {
    this.url = url
    setTimeout(() => {
      if (mockModeFor(url) === "refuse") {
        this.readyState = 3
        this.onerror?.()
        return
      }
      this.readyState = 1
      this.onopen?.()
    }, 0)
  }

  send(raw: string) {
    const msg = JSON.parse(raw)
    if (msg[0] !== "REQ") return
    const id = msg[1]
    const reply = (m: unknown[]) =>
      setTimeout(() => this.onmessage?.({ data: JSON.stringify(m) }), 0)
    switch (mockModeFor(this.url)) {
      case "empty":
        reply(["EOSE", id])
        break
      case "found":
        reply(["EVENT", id, mockProfile])
        reply(["EOSE", id])
        break
      case "auth":
        reply(["CLOSED", id, "auth-required: sign in first"])
        break
      // A socket the pool already holds open drops the request instead.
      case "refuse":
      case "drop":
        setTimeout(() => {
          this.readyState = 3
          this.onclose?.({})
        }, 0)
        break
      default:
        break
    }
  }

  close() {
    this.readyState = 3
  }
}

jest.mock("@app/utils/nostr/pool", () => {
  const { SimplePool } = jest.requireActual("nostr-tools")
  return { pool: new SimplePool({ websocketImplementation: MockWebSocket }) }
})
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: { getEvent: () => undefined },
}))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ep = require("@app/nostr/ensure-profile")
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { pool } = require("@app/utils/nostr/pool")

const FLASH = "wss://relay.flashapp.me"
const ISLAND = "wss://relay.islandbitcoin.com"
const DAMUS = "wss://relay.damus.io"
const NOSLOL = "wss://nos.lol"
const SHORT = 300

const only = (fallback: Mode, set: Record<string, Mode>) => {
  mockModes = {
    ...Object.fromEntries(ep.PROFILE_CHECK_RELAYS.map((r: string) => [r, fallback])),
    ...set,
  }
}

beforeEach(() => {
  mockModes = {}
  jest.spyOn(console, "warn").mockImplementation(() => {})
})

afterAll(async () => {
  pool.destroy?.()
  // nostr-tools leaves each subscription's EOSE timer (2 x SHORT) running.
  await new Promise((resolve) => {
    setTimeout(resolve, SHORT * 3)
  })
})

describe("queryRelayForProfile on a real SimplePool", () => {
  it("reads a real EOSE with no event as empty", async () => {
    only("empty", {})
    await expect(ep.queryRelayForProfile(FLASH, PK, SHORT)).resolves.toBe("empty")
  })

  it("reads a returned kind 0 as found", async () => {
    only("found", {})
    await expect(ep.queryRelayForProfile(ISLAND, PK, SHORT)).resolves.toBe("found")
  })

  it("reads a CLOSED auth-required as failed, though the pool fires oneose first", async () => {
    only("auth", {})
    await expect(ep.queryRelayForProfile(DAMUS, PK, SHORT)).resolves.toBe("failed")
  })

  it("reads a refused connection as failed", async () => {
    only("refuse", {})
    await expect(ep.queryRelayForProfile(NOSLOL, PK, SHORT)).resolves.toBe("failed")
  })

  it("reads a connection dropped after the request as failed", async () => {
    only("drop", {})
    await expect(ep.queryRelayForProfile(FLASH, PK, SHORT)).resolves.toBe("failed")
  })

  it("reads a relay that never answers as failed, not as the pool's fake EOSE", async () => {
    only("silent", {})
    await expect(ep.queryRelayForProfile(ISLAND, PK, SHORT)).resolves.toBe("failed")
  })
})

describe("checkProfile on a real SimplePool", () => {
  it("is missing when a core and a public relay sent EOSE and the rest refused", async () => {
    only("refuse", { [FLASH]: "empty", [DAMUS]: "empty" })
    await expect(ep.checkProfile(PK, SHORT)).resolves.toBe("missing")
  })

  it("is unknown when only the core relays answered (an imported key's profile is public)", async () => {
    only("refuse", { [FLASH]: "empty", [ISLAND]: "empty" })
    await expect(ep.checkProfile(PK, SHORT)).resolves.toBe("unknown")
  })

  it("is unknown when public relays answered but every core relay needs auth", async () => {
    only("empty", { [FLASH]: "auth", [ISLAND]: "drop" })
    await expect(ep.checkProfile(PK, SHORT)).resolves.toBe("unknown")
  })

  it("exists when one relay returns the profile, whatever the others say", async () => {
    only("empty", { [NOSLOL]: "found" })
    await expect(ep.checkProfile(PK, SHORT)).resolves.toBe("exists")
  })
})
