import Config from "react-native-config"
import { nip19 } from "nostr-tools"
import { AndroidMarket } from "react-native-rate"

// Flash Support nostr identity (hex pubkey). Customers reach support via
// NIP-17 DMs to this key; the nostr-dm-bridge in flash-support-infra relays
// the conversation into Chatwoot. Overridable via env for staging/test.
// npub1qcesn86prsd9v4y48g4gzxg6gnsunlvhnnuq3kvdhftl7n2yrtyshlsgv9
const DEFAULT_SUPPORT_CHAT_PUBKEY =
  "0633099f411c1a5654953a2a81191a44e1c9fd979cf808d98dba57ff4d441ac9"

// The messages screen treats groupId segments as hex pubkeys, so an npub (or
// garbage) here would make support DMs silently go nowhere. Accept hex as-is,
// decode the npub form, and reject anything else back to the baked-in default.
export const normalizeSupportChatPubkey = (raw: string | undefined): string => {
  if (!raw) return DEFAULT_SUPPORT_CHAT_PUBKEY
  if (/^[0-9a-f]{64}$/i.test(raw)) return raw.toLowerCase()
  if (raw.startsWith("npub1")) {
    try {
      const decoded = nip19.decode(raw)
      if (decoded.type === "npub") return decoded.data as string
    } catch {
      // fall through to the rejection below
    }
  }
  console.warn(
    `SUPPORT_CHAT_PUBKEY override "${raw}" is neither a 64-char hex pubkey nor a valid npub; using the default support pubkey`,
  )
  return DEFAULT_SUPPORT_CHAT_PUBKEY
}

export const SUPPORT_CHAT_PUBKEY = normalizeSupportChatPubkey(Config.SUPPORT_CHAT_PUBKEY)

export const WHATSAPP_CONTACT_NUMBER = "+18762909250"
// Derived from the support number, not wa.flashapp.me: that host has served a
// static "WhatsApp support is temporarily unavailable" placeholder since the
// 2026-08 account suspension (#703), dead-ending every button that opened it.
// wa.me requires the number digits-only — a literal "+" in the path 404s.
export const WHATSAPP_SUPPORT_URL = `https://wa.me/${WHATSAPP_CONTACT_NUMBER.replace(
  /\D/g,
  "",
)}`
export const CONTACT_EMAIL_ADDRESS = "support@getflash.io"
export const APP_STORE_LINK =
  "https://apps.apple.com/jm/app/flash-send-spend-and-save/id6451129095"
export const PLAY_STORE_LINK = "https://play.google.com/store/apps/details?id=com.lnflash"
export const CARD_ORDER_ORIGIN = "https://getflash.io"
export const CARD_ORDER_URL = "https://getflash.io/cards/"
export const PREFIX_LINKING = ["https://pay.getflash.io", "flash://"]

// FIXME this should come from globals.lightningAddressDomainAliases
export const LNURL_DOMAINS = ["getflash.io", "pay.flashapp.me", "flashapp.me"]

/**
 * The Cashu mint Flashcard v2 proofs come from: the `mint` of cashucard/cashucard's
 * card-file example (spec/CARD-FILE.md) and flash-pos's FLASH_CASHU_MINT_URL.
 * A card records no mint and no unit, only a keyset id per proof, so reading a
 * card asks this mint's public keyset list (NUT-02) what unit each id is in,
 * and sends nothing about the card.
 *
 * It is also the only mint a top-up is minted at (ENG-616 D2: never through
 * the Flash backend). A top-up sends it a quote request, pays its invoice and
 * sends it blinded outputs: until a proof is spent, the mint cannot tell which
 * card it went to.
 */
export const CASHU_MINT_URL = "https://forge.flashapp.me"

/**
 * The mints a card can be set up for without typing an address (ENG-787), in
 * the order setup lists them, each with the name the app shows for it. Forge
 * (`CASHU_MINT_URL`, "Flash") comes first and is what setup writes unless the
 * owner picks another. A card at any mint, listed or written in, is funded
 * from the Cash wallet at its own mint (ENG-831: no fund list).
 */
export const DEFAULT_CARD_MINTS: readonly { url: string; name: string }[] = [
  { url: CASHU_MINT_URL, name: "Flash" },
  { url: "https://mint.minibits.cash/Bitcoin", name: "Minibits" },
  { url: "https://mint.macadamia.cash", name: "Macadamia" },
  { url: "https://mint.cubabitcoin.org", name: "Cuba" },
]

// A mint's identity for the name lookup: origin and path, less trailing
// slashes, lowercased (as `mintKey` in cashu-card-topup/mint-url.ts).
const displayKey = (url: string): string | undefined => {
  try {
    const parsed = new URL(url)
    return (parsed.origin + parsed.pathname.replace(/\/+$/, "")).toLowerCase()
  } catch {
    return undefined
  }
}

/**
 * The name the app shows for a mint: a listed mint's own name
 * (`DEFAULT_CARD_MINTS`), else its host, as Foxy names one (`mintNameOf`).
 * Never the path: it is the host that says whose mint it is. A string that is
 * not a URL is shown as written.
 */
export const mintDisplayName = (url: string): string => {
  const key = displayKey(url)
  const known = key && DEFAULT_CARD_MINTS.find((mint) => displayKey(mint.url) === key)
  if (known) return known.name
  try {
    return new URL(url).host.toLowerCase() || url
  } catch {
    return url
  }
}

export const ratingOptions = {
  AppleAppID: "6451129095",
  GooglePackageName: "com.lnflash",
  preferredAndroidMarket: AndroidMarket.Google,
  preferInApp: true,
  openAppStoreIfInAppFails: true,
}

export const FLASH_DEEP_LINK_PREFIX = "flash:/"
