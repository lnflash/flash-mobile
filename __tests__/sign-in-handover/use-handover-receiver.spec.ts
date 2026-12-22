/**
 * The new phone's side of the sign-in handover: one key per scanned code,
 * so a rescan or several camera frames never look like a second phone.
 */
import { act, renderHook } from "@testing-library/react-native"
import type { Event } from "nostr-tools"

import {
  buildKeys,
  createSession,
  encodeSessionQR,
  HandoverSession,
  openRequest,
  parseSessionQR,
} from "@app/utils/sign-in-handover/protocol"
import { useHandoverReceiver } from "@app/utils/sign-in-handover/use-handover-receiver"

const listeners = new Map<string, (e: Event) => void>()
const published: Event[] = []
let online = true

jest.mock("@app/utils/sign-in-handover/transport", () => ({
  listenForHandover: (pk: string, onEvent: (e: Event) => void) => {
    listeners.set(pk, onEvent)
    return () => listeners.delete(pk)
  },
  publishHandover: async (e: Event) => {
    if (!online) return false
    published.push(e)
    return true
  },
}))

const scan = (session: HandoverSession) => {
  const scanned = parseSessionQR(encodeSessionQR(session))
  if (!scanned) throw new Error("no QR")
  return scanned
}

describe("useHandoverReceiver", () => {
  beforeEach(() => {
    listeners.clear()
    published.length = 0
    online = true
  })

  it("receives the keys the old phone approves", async () => {
    const session = createSession()
    const { result } = renderHook(() => useHandoverReceiver())
    await act(async () => {
      await result.current.start(scan(session))
    })
    expect(result.current.state.step).toBe("waiting")
    const request = openRequest(published[0], session)
    expect(request).not.toBeNull()
    expect(result.current.state).toEqual({ step: "waiting", code: request?.code })

    const keys = { phone: "+18765550100", mnemonicKey: "seed" }
    act(() =>
      listeners.get(request!.requesterPk)?.(
        buildKeys(session, { requesterPk: request!.requesterPk, keys }),
      ),
    )
    expect(result.current.state).toEqual({
      step: "received",
      keys: { ...keys, nsec: undefined },
    })
  })

  it("answers a rescanned code with the same one-time key", async () => {
    const session = createSession()
    const { result } = renderHook(() => useHandoverReceiver())
    await act(async () => {
      await result.current.start(scan(session))
      await result.current.start(scan(session))
    })
    act(() => result.current.reset())
    await act(async () => {
      await result.current.start(scan(session))
    })
    const senders = new Set(published.map((e) => e.pubkey))
    expect(senders.size).toBe(1)
  })

  it("reports an offline phone instead of waiting", async () => {
    jest.useFakeTimers()
    online = false
    const { result } = renderHook(() => useHandoverReceiver())
    const pending = act(async () => {
      await result.current.start(scan(createSession()))
    })
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000)
    })
    await pending
    expect(result.current.state.step).toBe("failed")
    jest.useRealTimers()
  })
})
