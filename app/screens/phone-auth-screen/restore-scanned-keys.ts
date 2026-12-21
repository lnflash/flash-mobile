import * as Keychain from "react-native-keychain"
import { nip19 } from "nostr-tools"
import { hexToBytes } from "@noble/curves/abstract/utils"

import { KEYCHAIN_MNEMONIC_KEY } from "@app/utils/breez-sdk"
import { KEYCHAIN_NOSTRCREDS_KEY, validateNsec } from "@app/components/import-nsec/utils"

const HEX_SECRET_KEY = /^[0-9a-f]{64}$/i

/**
 * The Nostr key carried by a sign-in QR code, as the bech32 `nsec1…` string
 * the keychain stores. The QR shown in Settings writes `nsec1…`
 * (`signer.getSecretKeyNsec`), and older builds may have written the raw
 * 32-byte key as hex, so both are accepted. Anything else is `null`.
 */
export const toNsec = (value: string | undefined | null): string | null => {
  const trimmed = value?.trim()
  if (!trimmed) return null
  if (validateNsec(trimmed)) {
    try {
      const decoded = nip19.decode(trimmed)
      return decoded.type === "nsec" ? trimmed : null
    } catch {
      return null
    }
  }
  if (HEX_SECRET_KEY.test(trimmed)) {
    return nip19.nsecEncode(hexToBytes(trimmed.toLowerCase()))
  }
  return null
}

export type RestoredKeys = {
  mnemonicRestored: boolean
  nsecRestored: boolean
}

/**
 * Stores the wallet keys handed over by a sign-in QR code. Runs after the
 * login itself has succeeded and the auth token is saved, so it must never
 * throw: a key that can't be restored is reported through `onError` and
 * skipped, and the login still completes. (A throw here used to land in the
 * login screen's catch and show "could not use the code" for a login that had
 * in fact gone through.)
 */
export const restoreScannedKeys = async (
  { mnemonicKey, nsec }: { mnemonicKey?: string; nsec?: string },
  onError: (err: unknown) => void = () => {},
): Promise<RestoredKeys> => {
  const result: RestoredKeys = { mnemonicRestored: false, nsecRestored: false }

  if (mnemonicKey) {
    try {
      await Keychain.setInternetCredentials(
        KEYCHAIN_MNEMONIC_KEY,
        KEYCHAIN_MNEMONIC_KEY,
        mnemonicKey,
      )
      result.mnemonicRestored = true
    } catch (err) {
      onError(err)
    }
  }

  if (nsec) {
    try {
      const normalized = toNsec(nsec)
      if (!normalized) throw new Error("Sign-in QR carried an unreadable Nostr key")
      await Keychain.setInternetCredentials(
        KEYCHAIN_NOSTRCREDS_KEY,
        KEYCHAIN_NOSTRCREDS_KEY,
        normalized,
      )
      result.nsecRestored = true
    } catch (err) {
      onError(err)
    }
  }

  return result
}
