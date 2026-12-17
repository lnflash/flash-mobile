import { useEffect, useState } from "react"

import { fetchWhatsAppSupportPhone } from "@app/utils/external"

const CACHE_TTL_MS = 60_000

// Last successful check. Failures are not cached, so a screen that opens while
// the bridge is down checks again the next time it mounts.
let lastConfirmedAt: number | undefined

const isFresh = () =>
  lastConfirmedAt !== undefined && Date.now() - lastConfirmedAt < CACHE_TTL_MS

export const resetWhatsAppSupportCache = () => {
  lastConfirmedAt = undefined
}

// Whether WhatsApp support can be offered right now. False until the support
// bridge confirms a connected number, and false when the check fails or times
// out. A confirmation younger than 60 s is reused so screens do not flicker.
// `enabled` lets a component that stays mounted (the contact modal) re-check
// each time it is shown.
export const useWhatsAppSupportAvailable = (enabled = true): boolean => {
  const [available, setAvailable] = useState<boolean>(isFresh)

  useEffect(() => {
    if (!enabled) return undefined
    if (isFresh()) {
      setAvailable(true)
      return undefined
    }
    let active = true
    fetchWhatsAppSupportPhone().then((phone: string | null) => {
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
