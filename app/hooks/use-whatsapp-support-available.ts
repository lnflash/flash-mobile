import { useEffect, useState } from "react"

import { fetchWhatsAppSupportPhone } from "@app/utils/external"

const CACHE_TTL_MS = 60_000

// Last successful check. Failures are not cached, so a screen that opens while
// the bridge is down checks again the next time it mounts.
let lastConfirmedAt: number | undefined

const isFresh = () =>
  lastConfirmedAt !== undefined && Date.now() - lastConfirmedAt < CACHE_TTL_MS

// One check at a time: hooks mounted together share a single fetch.
let inFlight: Promise<string | null> | undefined

const sharedCheck = (): Promise<string | null> => {
  if (!inFlight) {
    inFlight = fetchWhatsAppSupportPhone().finally(() => {
      inFlight = undefined
    })
  }
  return inFlight
}

export const resetWhatsAppSupportCache = () => {
  lastConfirmedAt = undefined
  inFlight = undefined
}

// Whether WhatsApp support can be offered right now. False until the support
// bridge confirms a connected number, and false when the check fails or times
// out. A confirmation younger than 60 s is reused so screens do not flicker.
// When the cache is stale the hook reports false until a new check succeeds.
// `enabled` lets a component that stays mounted (the contact modal) re-check
// each time it is shown. A check that finishes after unmount changes nothing.
export const useWhatsAppSupportAvailable = (enabled = true): boolean => {
  const [available, setAvailable] = useState<boolean>(isFresh)

  useEffect(() => {
    if (!enabled) {
      setAvailable(isFresh())
      return undefined
    }
    if (isFresh()) {
      setAvailable(true)
      return undefined
    }
    setAvailable(false)
    let active = true
    sharedCheck().then((phone: string | null) => {
      if (!active) return
      if (phone) lastConfirmedAt = Date.now()
      setAvailable(phone !== null)
    })
    return () => {
      active = false
    }
  }, [enabled])

  return available
}
