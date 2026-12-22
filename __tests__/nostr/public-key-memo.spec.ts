// The chat public key is worked out once per secret key, then read back.
import AsyncStorage from "@react-native-async-storage/async-storage"
import { generateSecretKey, getPublicKey } from "nostr-tools"

import { readOrDerivePublicKey } from "@app/nostr/signer/public-key-memo"

const KEY = "nostrPublicKey"

describe("readOrDerivePublicKey", () => {
  beforeEach(() => AsyncStorage.clear())

  it("saves the public key and answers from the saved copy", async () => {
    const sk = generateSecretKey()
    expect(await readOrDerivePublicKey(sk)).toBe(getPublicKey(sk))
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) as string)
    const marked = { ...saved, publicKey: "a".repeat(64) }
    await AsyncStorage.setItem(KEY, JSON.stringify(marked))
    expect(await readOrDerivePublicKey(sk)).toBe("a".repeat(64))
  })

  it("never gives one key's public key for another", async () => {
    await readOrDerivePublicKey(generateSecretKey())
    const imported = generateSecretKey()
    expect(await readOrDerivePublicKey(imported)).toBe(getPublicKey(imported))
  })

  it("works it out again when the saved copy is damaged", async () => {
    const sk = generateSecretKey()
    await AsyncStorage.setItem(KEY, "{")
    expect(await readOrDerivePublicKey(sk)).toBe(getPublicKey(sk))
  })

  it("does not save the secret key", async () => {
    const sk = generateSecretKey()
    await readOrDerivePublicKey(sk)
    const saved = (await AsyncStorage.getItem(KEY)) as string
    expect(saved).not.toContain(Buffer.from(sk).toString("hex"))
  })
})
