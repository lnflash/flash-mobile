import { loadJson, saveJson } from "@app/utils/storage"

/**
 * Flash users this account has paid whose Nostr key is not yet confirmed to
 * be on the account's Nostr contact list.
 *
 * The app's own paid-before record (send-bitcoin-screen/known-recipients.ts)
 * is what decides whether a recipient is new. The Nostr contact list is a
 * copy we keep in step when it is safe: a payment never creates a list and
 * never publishes on an unclear answer from the relays (see addToContactList),
 * so a recipient can be paid long before their key can be added. They wait
 * here and go out together the next time the list can be confirmed.
 */

const MAX_PENDING = 500

const storageKey = (accountId: string) => `nostr_contact_sync_pending:${accountId}`

export const loadPendingContacts = async (
  accountId: string | undefined,
): Promise<string[]> => {
  if (!accountId) return []
  const saved = await loadJson(storageKey(accountId))
  return Array.isArray(saved)
    ? saved.filter((entry): entry is string => typeof entry === "string")
    : []
}

/** Queues a pubkey and returns everything now waiting, the new one included. */
export const queueContactForSync = async (
  accountId: string | undefined,
  hexPubkey: string,
): Promise<string[]> => {
  if (!accountId) return [hexPubkey]
  const pending = await loadPendingContacts(accountId)
  if (pending.includes(hexPubkey)) return pending
  const next = [...pending, hexPubkey].slice(-MAX_PENDING)
  await saveJson(storageKey(accountId), next)
  return next
}

/** Drops pubkeys that are now confirmed to be on the contact list. */
export const markContactsSynced = async (
  accountId: string | undefined,
  hexPubkeys: readonly string[],
): Promise<void> => {
  if (!accountId) return
  const pending = await loadPendingContacts(accountId)
  const remaining = pending.filter((pubkey) => !hexPubkeys.includes(pubkey))
  if (remaining.length !== pending.length) {
    await saveJson(storageKey(accountId), remaining)
  }
}
