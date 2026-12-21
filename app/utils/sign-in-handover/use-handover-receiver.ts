import { useCallback, useEffect, useRef, useState } from "react"
import { Platform } from "react-native"

import {
  buildRequest,
  createRequester,
  HandoverKeys,
  isExpired,
  matchCode,
  nowSeconds,
  openReply,
  Requester,
  ScannedHandover,
} from "./protocol"
import { listenForHandover, publishHandover } from "./transport"

/** How long the new phone waits for Approve after the code itself expires. */
const APPROVAL_GRACE_SECONDS = 60

export type ReceiverState =
  | { step: "idle" }
  | { step: "waiting"; code: string }
  | { step: "received"; keys: HandoverKeys }
  | { step: "denied" }
  | { step: "expired" }
  | { step: "failed" }

const deviceLabel = () =>
  Platform.OS === "ios"
    ? "iPhone"
    : Platform.OS === "android"
    ? "Android phone"
    : undefined

/**
 * The new phone's side of the sign-in handover (see `protocol.ts`): asks the
 * old phone for the keys and waits for its answer.
 */
export const useHandoverReceiver = () => {
  const [state, setState] = useState<ReceiverState>({ step: "idle" })
  const closer = useRef<(() => void) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requester = useRef<Requester | null>(null)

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
      stop()
      if (isExpired(scanned)) {
        setState({ step: "expired" })
        return
      }
      const r = createRequester(scanned)
      requester.current = r
      closer.current = listenForHandover(r.publicKey, (event) => {
        if (requester.current !== r) return
        const reply = openReply(event, r)
        if (!reply) return
        stop()
        setState(
          reply.type === "keys"
            ? { step: "received", keys: reply.keys }
            : { step: "denied" },
        )
      })
      const waitMs = (scanned.expiresAt + APPROVAL_GRACE_SECONDS - nowSeconds()) * 1000
      timer.current = setTimeout(() => {
        if (requester.current !== r) return
        stop()
        setState({ step: "expired" })
      }, Math.max(0, waitMs))

      setState({
        step: "waiting",
        code: matchCode(scanned.publicKey, r.publicKey, scanned.secret),
      })
      const ok = await publishHandover(buildRequest(r, deviceLabel()))
      if (!ok && requester.current === r) {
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
