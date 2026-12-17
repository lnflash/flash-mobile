import { Linking } from "react-native"

import { WHATSAPP_BRIDGE_NUMBER_URL, WHATSAPP_BRIDGE_URL } from "@app/config"

export const openWhatsAppUrl: (url: string) => Promise<void> = async (url: string) =>
  Linking.openURL(url)

const WHATSAPP_RESOLVE_TIMEOUT_MS = 3000

const withText = (base: string, message?: string) =>
  message ? `${base}?text=${encodeURIComponent(message)}` : base

// The one place the support chat URL is derived. Asks the support bridge for the
// connected number and returns https://wa.me/<digits>; in every other case
// (non-200, ok !== true, bad phone, bad JSON, timeout, network error) returns
// the bridge's own page, which redirects to the chat or shows an unavailable
// notice. Never throws.
export const resolveWhatsAppSupportUrl = async (message?: string): Promise<string> => {
  const fallback = withText(`${WHATSAPP_BRIDGE_URL}/`, message)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), WHATSAPP_RESOLVE_TIMEOUT_MS)
  try {
    const res = await fetch(WHATSAPP_BRIDGE_NUMBER_URL, { signal: controller.signal })
    if (!res.ok) return fallback
    const body = await res.json()
    if (body?.ok !== true || typeof body.phone !== "string") return fallback
    if (!/^\d{7,15}$/.test(body.phone)) return fallback
    return withText(`https://wa.me/${body.phone}`, message)
  } catch {
    return fallback
  } finally {
    clearTimeout(timer)
  }
}
