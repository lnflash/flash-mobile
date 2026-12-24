import * as Keychain from "react-native-keychain"

import { KEYCHAIN_NOSTRCREDS_KEY } from "@app/components/import-nsec/utils"
import { KEYCHAIN_MNEMONIC_KEY } from "@app/utils/breez-sdk"

/**
 * Whether this phone holds a Bitcoin wallet's recovery phrase that the person
 * has not confirmed writing down. Signing out deletes the phrase. A keychain
 * that cannot be read counts as yes: a needless warning costs less than bitcoin.
 */
export const hasUnsavedRecoveryPhrase = async (backedUp?: boolean): Promise<boolean> => {
  if (backedUp) return false
  try {
    return Boolean(await Keychain.getInternetCredentials(KEYCHAIN_MNEMONIC_KEY))
  } catch {
    return true
  }
}

/** Whether this phone holds a chat (Nostr) key. Unreadable counts as yes, as above. */
export const hasChatKey = async (): Promise<boolean> => {
  try {
    return Boolean(await Keychain.getInternetCredentials(KEYCHAIN_NOSTRCREDS_KEY))
  } catch {
    return true
  }
}
