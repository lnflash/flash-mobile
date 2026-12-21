import { useCallback, useEffect, useRef, useState } from "react"
import * as Keychain from "react-native-keychain"

import { KEYCHAIN_MNEMONIC_KEY } from "@app/utils/breez-sdk"
import { getSigner } from "@app/nostr/signer"
import {
  buildDenied,
  buildKeys,
  canStillApprove,
  createSession,
  encodeSessionQR,
  HandoverKeys,
  HandoverSession,
  IncomingRequest,
  isExpired,
  nowSeconds,
  openRequest,
} from "./protocol"
import { listenForHandover, publishHandover } from "./transport"

export type SenderState =
  | { step: "showing"; qr: string; expiresAt: number }
  | { step: "confirm"; request: IncomingRequest }
  | { step: "sending" }
  | { step: "sent" }
  | { step: "failed" }
  /** A second phone answered the same code: someone else saw it. */
  | { step: "intercepted" }

/** The wallet keys, read only at the moment the user approves. */
const readKeys = async (phone: string): Promise<HandoverKeys> => {
  const keys: HandoverKeys = { phone }
  try {
    const mnemonic = await Keychain.getInternetCredentials(KEYCHAIN_MNEMONIC_KEY)
    if (mnemonic && mnemonic.password) keys.mnemonicKey = mnemonic.password
  } catch {
    // no Bitcoin wallet on this phone
  }
  try {
    const signer = await getSigner()
    if (signer.getSecretKeyNsec) keys.nsec = await signer.getSecretKeyNsec()
  } catch {
    // no chat key on this phone
  }
  return keys
}

/**
 * The old phone's side of the sign-in handover (see `protocol.ts`). While
 * `active`, shows a fresh QR, renews it when it expires, and waits for one new
 * phone to answer. Keys leave only through `approve`.
 */
export const useHandoverSender = (active: boolean, phone: string | undefined) => {
  const [state, setState] = useState<SenderState | null>(null)
  const session = useRef<HandoverSession | null>(null)
  const request = useRef<IncomingRequest | null>(null)
  const closer = useRef<(() => void) | null>(null)

  const stop = useCallback(() => {
    closer.current?.()
    closer.current = null
    session.current = null
    request.current = null
  }, [])

  const start = useCallback(() => {
    stop()
    const s = createSession()
    session.current = s
    closer.current = listenForHandover(s.publicKey, (event) => {
      const current = session.current
      if (!current || current !== s) return
      const incoming = openRequest(event, s)
      if (!incoming) return
      const first = request.current
      if (!first) {
        request.current = incoming
        setState({ step: "confirm", request: incoming })
      } else if (first.requesterPk !== incoming.requesterPk) {
        // Two phones answered one code. Send nothing to either.
        stop()
        setState({ step: "intercepted" })
      }
    })
    setState({ step: "showing", qr: encodeSessionQR(s), expiresAt: s.expiresAt })
  }, [stop])

  useEffect(() => {
    if (active && phone) start()
    else {
      stop()
      setState(null)
    }
    return stop
  }, [active, phone, start, stop])

  // Renew the code when it expires, unless a phone has already answered.
  useEffect(() => {
    if (state?.step !== "showing") return
    const ms = Math.max(0, (state.expiresAt - nowSeconds()) * 1000)
    const timer = setTimeout(() => {
      if (session.current && isExpired(session.current) && !request.current) start()
    }, ms + 250)
    return () => clearTimeout(timer)
  }, [state, start])

  const approve = useCallback(async () => {
    const s = session.current
    const r = request.current
    if (!s || !r || !phone) return
    if (!canStillApprove(s)) {
      start()
      return
    }
    setState({ step: "sending" })
    const keys = await readKeys(phone)
    if (session.current !== s || request.current !== r) return // ended meanwhile
    const ok = await publishHandover(buildKeys(s, { requesterPk: r.requesterPk, keys }))
    stop()
    setState({ step: ok ? "sent" : "failed" })
  }, [phone, start, stop])

  const deny = useCallback(async () => {
    const s = session.current
    const r = request.current
    if (s && r) publishHandover(buildDenied(s, r.requesterPk)).catch(() => {})
    start()
  }, [start])

  return { state, approve, deny, restart: start }
}
