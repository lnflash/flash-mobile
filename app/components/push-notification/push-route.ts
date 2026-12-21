/**
 * Where a tapped push opens the app.
 *
 * The server puts a `type` in every push's data (and, for money pushes, the
 * wallet `currency`). The tap lands on the screen that type is about; a type
 * this build does not know opens the app where it is, never a guess.
 *
 * Push data is never turned into a URL or opened as a link: whoever can get a
 * push onto the device would otherwise choose what the app opens.
 */

export type PushData = { [key: string]: unknown } | undefined

export type PushRoute =
  | { name: "history"; currency?: string }
  | { name: "accountScreen" }
  | { name: "TopupCashout" }
  | { name: "VisaCardHistory" }
  | { name: "MyReferrals" }

const HISTORY_TYPES = new Set([
  "paid-invoice",
  "intra_ledger_receipt",
  "intra_ledger_payment",
  "onchain_receipt",
  "onchain_receipt_pending",
  "onchain_payment",
  "ln_send_succeeded",
  "ln_send_failed",
  "balance",
  "cashout_sent",
  "payment_split_received",
  "payment_split_failed",
  "payment_split_disabled",
])

const HISTORY_PREFIXES = ["bridge_deposit_", "bridge_withdrawal_", "fygaro_topup_"]

// Sign-ins and login-method changes: the Account screen lists the phone, email
// and two-factor settings. A locked account has nothing to open.
const ACCOUNT_TYPES = new Set([
  "security_new_sign_in",
  "security_phone_added",
  "security_phone_removed",
  "security_email_added",
  "security_email_removed",
  "security_totp_enabled",
  "security_totp_disabled",
])

const stringField = (data: PushData, key: string): string | undefined => {
  const value = data?.[key]
  return typeof value === "string" && value !== "" ? value : undefined
}

export const routeForPush = (data: PushData): PushRoute | null => {
  const type = stringField(data, "type")
  if (!type) return null

  if (HISTORY_TYPES.has(type) || HISTORY_PREFIXES.some((p) => type.startsWith(p))) {
    return { name: "history", currency: stringField(data, "currency") }
  }
  if (ACCOUNT_TYPES.has(type)) return { name: "accountScreen" }
  if (type.startsWith("bridge_kyc_")) return { name: "TopupCashout" }
  if (type === "virtual_card") return { name: "VisaCardHistory" }
  if (type.startsWith("referral_")) return { name: "MyReferrals" }
  return null
}

/**
 * The Android notification channels, one per server category. The server names
 * the channel on every push (flash domain/notifications AndroidChannelId), so
 * the ids must match it. Background pushes are drawn by Android itself on the
 * channel the server named; foreground pushes are drawn by the app on the same
 * channel.
 */
export const PushChannels = {
  payments: { id: "payments", importance: "high" },
  security: { id: "security", importance: "high" },
  account: { id: "account", importance: "default" },
  price: { id: "price", importance: "low" },
  marketing: { id: "marketing", importance: "low" },
} as const

export type PushChannelId = keyof typeof PushChannels

export const channelForCategory = (category: unknown): PushChannelId => {
  switch (category) {
    case "Security":
      return "security"
    case "Account":
    case "AdminPushNotification":
      return "account"
    case "Price":
      return "price"
    case "Marketing":
      return "marketing"
    default:
      return "payments"
  }
}
