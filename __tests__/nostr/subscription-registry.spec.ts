import type { Filter } from "nostr-tools"
import type { RelayManager } from "@app/nostr/runtime/RelayManager"
import { SubscriptionRegistry } from "@app/nostr/runtime/SubscriptionRegistry"

type Handlers = { onclose: () => void }

/** Relays that call onclose when a subscription is closed, as nostr-tools does. */
const fakeRelays = () => {
  const open = new Set<Handlers>()
  const subscribe = jest.fn((_filter: Filter, handlers: Handlers) => {
    open.add(handlers)
    return {
      close: () => {
        if (open.delete(handlers)) handlers.onclose()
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
