import { loadJson, saveJson } from "@app/utils/storage"

/**
 * The recipients this account has already paid from this device.
 *
 * The send flow warns before a first payment to a username or Lightning
 * address ("You've never sent money to this address"). Whether a payment is a
 * first one used to be answered by the Nostr contact list alone, which fails
 * in several ordinary cases: an account with no contact list yet, a public
 * relay that drops the update, a recipient reached through their Lightning
 * address. Each of them made the warning return on every send.
 *
 * This record is written when a payment goes through and is the warning's own
 * memory, so it no longer depends on a relay round trip. It only ever removes
 * a warning for a destination the user has confirmed and paid before.
 */

const MAX_KNOWN_RECIPIENTS = 500

const storageKey = (accountId: string) => `known_recipients:${accountId}`

type RecipientDescriptor = {
  paymentType: string
  /** The username for an intraledger send, the lnurl or address for LNURL. */
  destination: string | undefined
}

/**
 * A stable key for a recipient that can be paid again, or null for a
 * destination that has no identity worth remembering (a one-off invoice, an
 * on-chain address).
 *
 * A Flash user is the same recipient whether reached by username or by their
 * Flash Lightning address, so both map to one key.
 */
export const recipientKey = (
  { paymentType, destination }: RecipientDescriptor,
  lnAddressHostname: string,
): string | null => {
  const value = destination?.trim().toLowerCase()
  if (!value) return null

  if (paymentType === "intraledger") {
    return `flash:${value}`
  }

  if (paymentType === "lnurl") {
    const parts = value.split("@")
    if (parts.length === 2 && parts[0] && parts[1]) {
      return parts[1] === lnAddressHostname.toLowerCase()
        ? `flash:${parts[0]}`
        : `lnaddr:${value}`
    }
    return `lnurl:${value}`
  }

  return null
}

export const loadKnownRecipients = async (
  accountId: string | undefined,
): Promise<string[]> => {
  if (!accountId) return []
  const saved = await loadJson(storageKey(accountId))
  return Array.isArray(saved)
    ? saved.filter((entry): entry is string => typeof entry === "string")
    : []
}

export const rememberRecipient = async (
  accountId: string | undefined,
  key: string | null,
): Promise<void> => {
  if (!accountId || !key) return
  const known = await loadKnownRecipients(accountId)
  // Already the most recent: nothing to write.
  if (known[known.length - 1] === key) return
  // Kept oldest first, so a repeat payment moves the recipient to the end.
  const next = [...known.filter((entry) => entry !== key), key]
  await saveJson(storageKey(accountId), next.slice(-MAX_KNOWN_RECIPIENTS))
}

/** A paid-before recipient as the Send screen lists it. */
export type PaidRecipient = {
  key: string
  /** What the user reads, and what goes into the destination field. */
  destination: string
  kind: "flash" | "lightning-address"
}

/**
 * The paid-before record as a list to pick from: most recent first, narrowed
 * by what the user has typed.
 *
 * A raw LNURL is left out. It is a long opaque string nobody can recognise,
 * and showing it would invite picking the wrong one.
 */
export const listPaidRecipients = (
  keys: readonly string[],
  filter = "",
): PaidRecipient[] => {
  const needle = filter.trim().toLowerCase()
  const recipients: PaidRecipient[] = []
  for (const key of [...keys].reverse()) {
    let recipient: PaidRecipient | null = null
    if (key.startsWith("flash:")) {
      recipient = { key, destination: key.slice("flash:".length), kind: "flash" }
    } else if (key.startsWith("lnaddr:")) {
      recipient = {
        key,
        destination: key.slice("lnaddr:".length),
        kind: "lightning-address",
      }
    }
    if (recipient && recipient.destination && recipient.destination.includes(needle)) {
      recipients.push(recipient)
    }
  }
  return recipients
}

/**
 * Whether a Flash user is someone this account already knows, by any of the
 * three records: a payment made from this device, the account's contacts, or
 * the Nostr contact list.
 */
export const isKnownFlashRecipient = ({
  handle,
  lnAddressHostname,
  paidRecipients,
  accountContactUsernames,
  recipientNostrPubkey,
  nostrContactPubkeys,
}: {
  handle: string
  lnAddressHostname: string
  paidRecipients: readonly string[]
  accountContactUsernames: readonly string[]
  recipientNostrPubkey: string | undefined
  nostrContactPubkeys: readonly string[]
}): boolean => {
  const key = recipientKey(
    { paymentType: "intraledger", destination: handle },
    lnAddressHostname,
  )
  if (key !== null && paidRecipients.includes(key)) return true

  const name = handle.trim().toLowerCase()
  if (accountContactUsernames.some((username) => username.toLowerCase() === name)) {
    return true
  }

  return (
    recipientNostrPubkey !== undefined &&
    nostrContactPubkeys.includes(recipientNostrPubkey)
  )
}
