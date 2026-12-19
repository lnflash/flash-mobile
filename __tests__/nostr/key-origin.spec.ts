import AsyncStorage from "@react-native-async-storage/async-storage"
import * as Keychain from "react-native-keychain"
import {
  clearNostrKeyGeneratedHere,
  markNostrKeyGeneratedHere,
  wasNostrKeyGeneratedHere,
} from "@app/nostr/key-origin"
import { importNsec } from "@app/components/import-nsec/utils"
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools"

jest.mock("@app/utils/nostr", () => ({
  fetchSecretFromLocalStorage: jest.fn(),
}))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { generateAndStoreKey } = require("@app/nostr/signer")

describe("nostr key origin", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await AsyncStorage.clear()
  })

  it("treats a key with no record as not generated here", async () => {
    expect(await wasNostrKeyGeneratedHere("npub1unknown")).toBe(false)
  })

  it("remembers a key marked as generated here, per key", async () => {
    await markNostrKeyGeneratedHere("npub1mine")
    expect(await wasNostrKeyGeneratedHere("npub1mine")).toBe(true)
    expect(await wasNostrKeyGeneratedHere("npub1other")).toBe(false)
  })

  it("forgets the mark when cleared", async () => {
    await markNostrKeyGeneratedHere("npub1mine")
    await clearNostrKeyGeneratedHere("npub1mine")
    expect(await wasNostrKeyGeneratedHere("npub1mine")).toBe(false)
  })

  it("marks a key the app generates", async () => {
    const npub = await generateAndStoreKey("account-a")
    expect(await wasNostrKeyGeneratedHere(npub)).toBe(true)
  })

  it("does not mark an imported key, and unmarks a generated key imported by hand", async () => {
    const secretKey = generateSecretKey()
    const nsec = nip19.nsecEncode(secretKey)
    const npub = nip19.npubEncode(getPublicKey(secretKey))
    ;(Keychain.getInternetCredentials as jest.Mock).mockResolvedValue(false)
    await markNostrKeyGeneratedHere(npub)

    const imported = await importNsec(nsec, {
      onError: jest.fn(),
      updateFlashBackend: async () => true,
      accountId: "account-a",
    })

    expect(imported).toBe(true)
    expect(await wasNostrKeyGeneratedHere(npub)).toBe(false)
  })
})
