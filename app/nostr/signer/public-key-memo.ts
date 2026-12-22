import AsyncStorage from "@react-native-async-storage/async-storage"
import { sha256 } from "js-sha256"
import { getPublicKey } from "nostr-tools"

// Working out the public key takes about 0.3 s of the only JavaScript thread
// on a phone, on every launch, and it never changes. The saved copy names the
// secret key it belongs to by a one-way hash, so after an import or a new key
// it is not used.
const STORAGE_KEY = "nostrPublicKey"

const fingerprint = (sk: Uint8Array) =>
  sha256.create().update("flash-public-key-memo").update(sk).hex()

export const readOrDerivePublicKey = async (sk: Uint8Array): Promise<string> => {
  const owner = fingerprint(sk)
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? "null")
    if (saved?.owner === owner && /^[0-9a-f]{64}$/.test(saved.publicKey)) {
      return saved.publicKey
    }
  } catch {
    // Unreadable: work it out again.
  }
  const publicKey = getPublicKey(sk)
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ owner, publicKey })).catch(
    () => undefined,
  )
  return publicKey
}

/** With the key itself: when it is deleted from the phone, so is this. */
export const forgetPublicKey = () => AsyncStorage.removeItem(STORAGE_KEY)
