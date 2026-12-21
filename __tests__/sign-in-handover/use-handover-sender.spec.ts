/**
 * The old phone's side of the sign-in handover: keys leave only on Approve,
 * and a second phone answering the same code ends the session with nothing
 * sent.
 */
import { act, renderHook } from "@testing-library/react-hooks"
import * as Keychain from "react-native-keychain"
import type { Event } from "nostr-tools"

import {
  buildRequest,
  createRequester,
  openReply,
  parseSessionQR,
} from "@app/utils/sign-in-handover/protocol"
import { useHandoverSender } from "@app/utils/sign-in-handover/use-handover-sender"
import { KEYCHAIN_MNEMONIC_KEY } from "@app/utils/breez-sdk"

let listener: ((e: Event) => void) | null = null
const published: Event[] = []

jest.mock("@app/utils/sign-in-handover/transport", () => ({
  listenForHandover: (_pk: string, onEvent: (e: Event) => void) => {
    listener = onEvent
    return () => {
      listener = null
    }
  },
  publishHandover: async (e: Event) => {
    published.push(e)
    return true
  },
}))

jest.mock("@app/nostr/signer", () => ({
  getSigner: async () => {
    throw new Error("No signer available")
  },
}))

const PHONE = "+18765550100"

const scannedFrom = (state: unknown) => {
  const qr = (state as { qr: string }).qr
  const scanned = parseSessionQR(qr)
  if (!scanned) throw new Error("no QR")
  return scanned
}

describe("useHandoverSender", () => {
  beforeEach(async () => {
    published.length = 0
    listener = null
    await Keychain.setInternetCredentials(
      KEYCHAIN_MNEMONIC_KEY,
      KEYCHAIN_MNEMONIC_KEY,
      "seed words",
    )
  })

  it("sends the keys after Approve, and only then", async () => {
    const { result } = renderHook(() => useHandoverSender(true, PHONE))
    expect(result.current.state?.step).toBe("showing")
    const requester = createRequester(scannedFrom(result.current.state))

    act(() => listener?.(buildRequest(requester, "iPhone")))
    expect(result.current.state?.step).toBe("confirm")
    expect(published).toHaveLength(0)

    await act(async () => {
      await result.current.approve()
    })
    expect(result.current.state?.step).toBe("sent")
    expect(published).toHaveLength(1)
    // No chat key on this phone: phone and wallet phrase only.
    expect(openReply(published[0], requester)).toEqual({
      type: "keys",
      keys: { phone: PHONE, mnemonicKey: "seed words", nsec: undefined },
    })
  })

  it("ends the session and sends nothing when two phones answer", async () => {
    const { result } = renderHook(() => useHandoverSender(true, PHONE))
    const scanned = scannedFrom(result.current.state)

    act(() => listener?.(buildRequest(createRequester(scanned), "iPhone")))
    act(() => listener?.(buildRequest(createRequester(scanned), "Android phone")))

    expect(result.current.state?.step).toBe("intercepted")
    await act(async () => {
      await result.current.approve()
    })
    expect(published).toHaveLength(0)
  })

  it("sends a denial and shows a fresh code on Deny", async () => {
    const { result } = renderHook(() => useHandoverSender(true, PHONE))
    const first = scannedFrom(result.current.state)
    const requester = createRequester(first)

    act(() => listener?.(buildRequest(requester, "iPhone")))
    await act(async () => {
      await result.current.deny()
    })

    expect(openReply(published[0], requester)).toEqual({ type: "denied" })
    expect(result.current.state?.step).toBe("showing")
    expect(scannedFrom(result.current.state).publicKey).not.toBe(first.publicKey)
  })

  it("shows nothing while closed", () => {
    const { result } = renderHook(() => useHandoverSender(false, PHONE))
    expect(result.current.state).toBeNull()
    expect(listener).toBeNull()
  })
})
