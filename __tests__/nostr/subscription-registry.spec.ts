import type { Filter } from "nostr-tools"
import type { RelayManager } from "@app/nostr/runtime/RelayManager"
import { SubscriptionRegistry } from "@app/nostr/runtime/SubscriptionRegistry"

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

  it("still reconnects when a relay drops the live subscription", () => {
    const { open, subscribe, manager } = fakeRelays()
    const registry = new SubscriptionRegistry(manager)
    registry.ensure("a", { kinds: [0] }, jest.fn())

    const [live] = Array.from(open)
    open.delete(live)
    live.onclose()
    expect(subscribe).toHaveBeenCalledTimes(2)
    expect(open.size).toBe(1)
  })
})
