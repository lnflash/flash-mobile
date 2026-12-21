import { useCallback, useEffect, useRef, useState } from "react"
import { Platform } from "react-native"

import {
  APPROVAL_GRACE_SECONDS,
  buildRequest,
  CLOCK_SKEW_SECONDS,
  createRequester,
  DeviceKind,
  HandoverKeys,
  matchCode,
  nowSeconds,
  openReply,
  Requester,
  ScannedHandover,
  SESSION_TTL_SECONDS,
} from "./protocol"
import { listenForHandover, publishHandover } from "./transport"

const PUBLISH_ATTEMPTS = 3
const RETRY_DELAY_MS = 2000

export type ReceiverState =
  | { step: "idle" }
  | { step: "waiting"; code: string }
  | { step: "received"; keys: HandoverKeys }
  | { step: "denied" }
  | { step: "expired" }
  | { step: "failed" }

const deviceKind = (): DeviceKind | undefined => {
  if (Platform.OS === "ios") return "ios"
  if (Platform.OS === "android") return "android"
  return undefined
}

/**
 * The new phone's side of the sign-in handover (see `protocol.ts`): asks the
 * old phone for the keys and waits for its answer.
 */
export const useHandoverReceiver = () => {
  const [state, setState] = useState<ReceiverState>({ step: "idle" })
  const closer = useRef<(() => void) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requester = useRef<Requester | null>(null)
  // One one-time key per scanned code, so rescanning the same code (a retry,
  // or the camera reading it on several frames) answers with the same key
  // and doesn't look like a second phone to the old one.
  const requesterFor = useRef<Map<string, Requester>>(new Map())

  const stop = useCallback(() => {
    closer.current?.()
    closer.current = null
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    requester.current = null
  }, [])

  useEffect(() => stop, [stop])

  const start = useCallback(
    async (scanned: ScannedHandover) => {
      // Already waiting on this code: nothing to do.
      if (requester.current?.scanned.secret === scanned.secret) return
      stop()
      // Judged on this phone's clock, with room for skew: the old phone
      // enforces the real expiry on its own clock.
      if (nowSeconds() >= scanned.expiresAt + CLOCK_SKEW_SECONDS) {
        setState({ step: "expired" })
        return
      }
      let r = requesterFor.current.get(scanned.secret)
      if (!r) {
        r = createRequester(scanned)
        requesterFor.current.set(scanned.secret, r)
      }
      const mine = r
      requester.current = mine
      closer.current = listenForHandover(mine.publicKey, (event) => {
        if (requester.current !== mine) return
        const reply = openReply(event, mine)
        if (!reply) return
        stop()
        setState(
          reply.type === "keys"
            ? { step: "received", keys: reply.keys }
            : { step: "denied" },
        )
      })
      timer.current = setTimeout(() => {
        if (requester.current !== mine) return
        stop()
        setState({ step: "expired" })
      }, (SESSION_TTL_SECONDS + APPROVAL_GRACE_SECONDS) * 1000)

      setState({
        step: "waiting",
        code: matchCode(scanned.publicKey, mine.publicKey, scanned.secret),
      })
      const request = buildRequest(mine, deviceKind())
      for (let attempt = 0; attempt < PUBLISH_ATTEMPTS; attempt += 1) {
        if (requester.current !== mine) return
        if (await publishHandover(request)) return
        await new Promise((resolve) => {
          setTimeout(resolve, RETRY_DELAY_MS)
        })
      }
      // No relay took the request at all: this phone is offline.
      if (requester.current === mine) {
        stop()
        setState({ step: "failed" })
      }
    },
    [stop],
  )

  const reset = useCallback(() => {
    stop()
    setState({ step: "idle" })
  }, [stop])

  return { state, start, reset }
}
