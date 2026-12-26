import type { Filter } from "nostr-tools"
import type { RelayManager } from "@app/nostr/runtime/RelayManager"
import {
  HEALTHY_AFTER_MS,
  RETRY_FIRST_MS,
  RETRY_MAX_MS,
  SubscriptionRegistry,
} from "@app/nostr/runtime/SubscriptionRegistry"

type Handlers = { onclose: () => void; oneose: () => void }

/** Relays that call onclose when a subscription is closed, as nostr-tools does. */
const fakeRelays = () => {
  const open = new Set<Handlers>()
  const subscribe = jest.fn((_filter: Filter, handlers: Handlers) => {
    open.add(handlers)
    return {
      close: () => {
        if (!open.delete(handlers)) return
        handlers.oneose()
        handlers.onclose()
      },
    }
  })
  return { open, subscribe, manager: { subscribe } as unknown as RelayManager }
}

/** Every relay closes the live subscription by itself. */
const drop = (open: Set<Handlers>) => {
  const [live] = Array.from(open)
  open.delete(live)
  live.onclose()
}

describe("SubscriptionRegistry", () => {
  it("replaces a subscription on restore, so release leaves nothing open", () => {
    const { open, subscribe, manager } = fakeRelays()
    const registry = new SubscriptionRegistry(manager)
    registry.ensure("a", { kinds: [0] }, jest.fn())

    registry.restore()
    registry.restore()
    expect(subscribe).toHaveBeenCalledTimes(3)
    expect(open.size).toBe(1)

    registry.release("a")
    expect(open.size).toBe(0)
    expect(subscribe).toHaveBeenCalledTimes(3)
  })

  it("asks for the whole history again until it has arrived once", () => {
    const { open, subscribe, manager } = fakeRelays()
    const registry = new SubscriptionRegistry(manager)
    registry.ensure("a", { kinds: [1059] }, jest.fn())

    registry.restore()
    expect(subscribe.mock.calls[1][0].since).toBeUndefined()
    registry.restore()
    expect(subscribe.mock.calls[2][0].since).toBeUndefined()

    Array.from(open)[0].oneose()
    registry.restore()
    expect(subscribe.mock.calls[3][0].since).toEqual(expect.any(Number))
  })
})

describe("SubscriptionRegistry, when a subscription closes by itself", () => {
  let random: jest.SpyInstance

  beforeEach(() => {
    jest.useFakeTimers()
    // The middle of the range: a wait is exactly its nominal length.
    random = jest.spyOn(Math, "random").mockReturnValue(0.5)
  })

  afterEach(() => {
    random.mockRestore()
    jest.useRealTimers()
  })

  const start = (filter: Filter = { kinds: [0] }) => {
    const relays = fakeRelays()
    const registry = new SubscriptionRegistry(relays.manager)
    registry.ensure("a", filter, jest.fn())
    return { ...relays, registry }
  }

  /** Drops the live subscription and says how long the next one took to start. */
  const waitAfterDrop = ({ open, subscribe }: ReturnType<typeof fakeRelays>) => {
    const before = subscribe.mock.calls.length
    drop(open)
    let waited = 0
    while (subscribe.mock.calls.length === before && waited <= 2 * RETRY_MAX_MS) {
      jest.advanceTimersByTime(100)
      waited += 100
    }
    return waited
  }

  it("subscribes again after a wait, not at once", () => {
    const { open, subscribe } = start()

    drop(open)
    expect(subscribe).toHaveBeenCalledTimes(1)
    expect(open.size).toBe(0)

    jest.advanceTimersByTime(RETRY_FIRST_MS - 1)
    expect(subscribe).toHaveBeenCalledTimes(1)

    jest.advanceTimersByTime(1)
    expect(subscribe).toHaveBeenCalledTimes(2)
    expect(open.size).toBe(1)
  })

  it("waits twice as long after each close in a row, a minute at most", () => {
    const relays = start()

    const waits = Array.from({ length: 9 }, () => waitAfterDrop(relays))

    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000])
    expect(RETRY_MAX_MS).toBe(60000)
  })

  it("moves a wait by up to a fifth either way, never past the most", () => {
    random.mockReturnValue(0)
    expect(waitAfterDrop(start())).toBe(800)

    random.mockReturnValue(1)
    const relays = start()
    expect(waitAfterDrop(relays)).toBe(1200)
    Array.from({ length: 8 }, () => waitAfterDrop(relays))
    expect(waitAfterDrop(relays)).toBe(RETRY_MAX_MS)
  })

  it("starts the wait over once a subscription has stayed open", () => {
    const relays = start()
    expect(waitAfterDrop(relays)).toBe(1000)
    expect(waitAfterDrop(relays)).toBe(2000)

    // Open, but not for long enough to count.
    jest.advanceTimersByTime(HEALTHY_AFTER_MS - 100)
    expect(waitAfterDrop(relays)).toBe(4000)

    jest.advanceTimersByTime(HEALTHY_AFTER_MS)
    expect(waitAfterDrop(relays)).toBe(1000)
    expect(waitAfterDrop(relays)).toBe(2000)
  })

  it("subscribes at once on restore, and starts the wait over", () => {
    const relays = start()
    const { open, subscribe, registry } = relays
    waitAfterDrop(relays)
    waitAfterDrop(relays)
    drop(open)
    expect(subscribe).toHaveBeenCalledTimes(3)

    registry.restore()
    expect(subscribe).toHaveBeenCalledTimes(4)
    expect(open.size).toBe(1)
    // The wait that was running is gone, not left to start one more.
    expect(jest.getTimerCount()).toBe(0)
    // Longer than that wait, and too short for the subscription to count as
    // one that stayed open.
    jest.advanceTimersByTime(HEALTHY_AFTER_MS - 100)
    expect(subscribe).toHaveBeenCalledTimes(4)

    expect(waitAfterDrop(relays)).toBe(1000)
  })

  it("stops waiting when the subscription is released", () => {
    const { open, subscribe, registry } = start()
    drop(open)

    registry.release("a")
    expect(jest.getTimerCount()).toBe(0)
    jest.advanceTimersByTime(RETRY_MAX_MS)
    expect(subscribe).toHaveBeenCalledTimes(1)
  })

  it("stops waiting when everything is cleared", () => {
    const { open, subscribe, registry } = start()
    registry.ensure("b", { kinds: [3] }, jest.fn())
    Array.from(open).forEach((handlers) => {
      open.delete(handlers)
      handlers.onclose()
    })
    expect(jest.getTimerCount()).toBe(2)

    registry.clear()
    expect(jest.getTimerCount()).toBe(0)
    jest.advanceTimersByTime(RETRY_MAX_MS)
    expect(subscribe).toHaveBeenCalledTimes(2)
  })

  it("starts nothing for an entry that was released and made again meanwhile", () => {
    const { open, subscribe, registry } = start()
    drop(open)

    registry.release("a")
    registry.ensure("a", { kinds: [0] }, jest.fn())
    expect(subscribe).toHaveBeenCalledTimes(2)

    jest.advanceTimersByTime(RETRY_MAX_MS)
    expect(subscribe).toHaveBeenCalledTimes(2)
    expect(open.size).toBe(1)
  })

  it("keeps one wait for an entry, however often its close is reported", () => {
    const relays = start()
    const [live] = Array.from(relays.open)
    relays.open.delete(live)

    live.onclose()
    live.onclose()
    expect(jest.getTimerCount()).toBe(1)
    jest.advanceTimersByTime(RETRY_FIRST_MS)
    expect(relays.subscribe).toHaveBeenCalledTimes(2)

    // The second report did not lengthen the next wait either.
    expect(waitAfterDrop(relays)).toBe(2000)
  })

  it("does not reconnect a subscription that was replaced", () => {
    const { open, subscribe, registry } = start()
    const [first] = Array.from(open)

    registry.restore()
    // The replaced one reporting its close again changes nothing.
    first.onclose()
    expect(jest.getTimerCount()).toBe(0)
    expect(subscribe).toHaveBeenCalledTimes(2)
  })

  describe("while the app is in the background", () => {
    it("drops the wait that was running", () => {
      const { open, subscribe, registry } = start()
      drop(open)
      expect(jest.getTimerCount()).toBe(1)

      registry.pause()
      expect(jest.getTimerCount()).toBe(0)
      jest.advanceTimersByTime(RETRY_MAX_MS)
      expect(subscribe).toHaveBeenCalledTimes(1)
    })

    it("starts no wait for a subscription that closes", () => {
      const { open, subscribe, registry } = start()

      registry.pause()
      drop(open)
      expect(jest.getTimerCount()).toBe(0)
      jest.advanceTimersByTime(RETRY_MAX_MS)
      expect(subscribe).toHaveBeenCalledTimes(1)
    })

    it("subscribes at once on restore, and waits after a close from then on", () => {
      const relays = start()
      const { open, subscribe, registry } = relays
      registry.pause()
      drop(open)
      jest.advanceTimersByTime(RETRY_MAX_MS)

      registry.restore()
      expect(subscribe).toHaveBeenCalledTimes(2)
      expect(open.size).toBe(1)

      expect(waitAfterDrop(relays)).toBe(1000)
    })

    it("is over before restore subscribes, so a close reported at once is retried", () => {
      const { subscribe, registry } = start()
      registry.pause()
      subscribe.mockImplementationOnce((_filter, handlers) => {
        handlers.onclose()
        return { close: jest.fn() }
      })

      registry.restore()
      expect(subscribe).toHaveBeenCalledTimes(2)
      jest.advanceTimersByTime(RETRY_FIRST_MS)
      expect(subscribe).toHaveBeenCalledTimes(3)
    })

    it("is no longer there once everything is cleared", () => {
      const relays = start()
      relays.registry.pause()
      relays.registry.clear()

      relays.registry.ensure("a", { kinds: [0] }, jest.fn())
      expect(waitAfterDrop(relays)).toBe(1000)
    })
  })

  describe("and the history", () => {
    const giftWraps: Filter = { kinds: [1059] }
    const TWO_DAYS = 2 * 24 * 60 * 60
    const HOUR_MS = 60 * 60 * 1000
    const seconds = () => Math.floor(Date.now() / 1000)

    it("is asked for in full again when no relay could be reached", () => {
      const relays = start(giftWraps)
      const [live] = Array.from(relays.open)
      relays.open.delete(live)

      // What the pool reports when every relay failed: the end of stored
      // events and the close, in the same turn.
      live.oneose()
      live.onclose()
      jest.advanceTimersByTime(RETRY_FIRST_MS)

      expect(relays.subscribe).toHaveBeenCalledTimes(2)
      expect(relays.subscribe.mock.calls[1][0].since).toBeUndefined()

      // Coming back to the foreground after such a start asks for all of it too.
      const [next] = Array.from(relays.open)
      relays.open.delete(next)
      next.oneose()
      next.onclose()
      relays.registry.restore()
      expect(relays.subscribe.mock.calls[2][0].since).toBeUndefined()
    })

    it("is asked for by its last days once relays sent it, then closed", async () => {
      const relays = start(giftWraps)
      const [live] = Array.from(relays.open)
      relays.open.delete(live)

      live.oneose()
      await Promise.resolve()
      live.onclose()
      jest.advanceTimersByTime(RETRY_FIRST_MS)

      expect(relays.subscribe).toHaveBeenCalledTimes(2)
      expect(relays.subscribe.mock.calls[1][0].since).toEqual(expect.any(Number))
    })

    it("stays loaded when a later subscription reaches no relay", async () => {
      const relays = start(giftWraps)
      Array.from(relays.open)[0].oneose()
      await Promise.resolve()
      relays.registry.restore()

      const [live] = Array.from(relays.open)
      relays.open.delete(live)
      live.oneose()
      live.onclose()
      jest.advanceTimersByTime(RETRY_FIRST_MS)

      expect(relays.subscribe.mock.calls[2][0].since).toEqual(expect.any(Number))
    })

    it("is asked for from two days before the subscription closed, however long ago", async () => {
      const relays = start(giftWraps)
      Array.from(relays.open)[0].oneose()
      await Promise.resolve()
      const closedAt = seconds()
      drop(relays.open)

      // For an hour no relay can be reached.
      for (let waited = 0; waited < HOUR_MS; waited += 1000) {
        jest.advanceTimersByTime(1000)
        Array.from(relays.open).forEach((live) => {
          relays.open.delete(live)
          live.oneose()
          live.onclose()
        })
      }
      relays.registry.restore()

      const asked = relays.subscribe.mock.calls.slice(1).map(([filter]) => filter.since)
      expect(asked.length).toBeGreaterThan(60)
      expect(new Set(asked)).toEqual(new Set([closedAt - TWO_DAYS]))
    })

    it("is asked for from two days before the app went to the background", async () => {
      const relays = start(giftWraps)
      Array.from(relays.open)[0].oneose()
      await Promise.resolve()
      const leftAt = seconds()
      relays.registry.pause()

      jest.advanceTimersByTime(HOUR_MS)
      relays.registry.restore()

      expect(relays.subscribe).toHaveBeenCalledTimes(2)
      expect(relays.subscribe.mock.calls[1][0].since).toBe(leftAt - TWO_DAYS)
    })
  })
})
