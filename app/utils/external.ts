import { Linking } from "react-native"

import { WHATSAPP_BRIDGE_NUMBER_URL, WHATSAPP_BRIDGE_URL } from "@app/config"

export const openWhatsAppUrl: (url: string) => Promise<void> = async (url: string) =>
  Linking.openURL(url)

const WHATSAPP_RESOLVE_TIMEOUT_MS = 3000

const withText = (base: string, message?: string) =>
  message ? `${base}?text=${encodeURIComponent(message)}` : base

// Asks the support bridge which number is connected. Returns the digits-only
// phone, or null in every other case (non-200, ok !== true, bad phone, bad JSON,
// timeout, network error). Never throws. The single derivation shared by the
// chat URL resolver and the availability hook.
export const fetchWhatsAppSupportPhone = async (): Promise<string | null> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), WHATSAPP_RESOLVE_TIMEOUT_MS)
  try {
    const res = await fetch(WHATSAPP_BRIDGE_NUMBER_URL, { signal: controller.signal })
    if (!res.ok) return null
    const body = await res.json()
    if (body?.ok !== true || typeof body.phone !== "string") return null
    return /^\d{7,15}$/.test(body.phone) ? body.phone : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// The one place the support chat URL is derived: https://wa.me/<digits> when a
// number is connected, otherwise the bridge's own page, which redirects to the
// chat or shows an unavailable notice. Never throws.
export const resolveWhatsAppSupportUrl = async (message?: string): Promise<string> => {
  const phone = await fetchWhatsAppSupportPhone()
  return phone
    ? withText(`https://wa.me/${phone}`, message)
    : withText(`${WHATSAPP_BRIDGE_URL}/`, message)
}
