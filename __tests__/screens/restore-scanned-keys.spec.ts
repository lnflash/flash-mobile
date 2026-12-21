/**
 * Sign-in QR key restore.
 *
 * The QR in Settings carries the Nostr key as `nsec1…`; the login screen used
 * to run it through `hexToBytes`, which threw after the auth token had been
 * saved, so a successful login showed "could not use the code". The restore
 * must accept the key in both shapes and never throw.
 */
import * as Keychain from "react-native-keychain"
import { bytesToHex } from "@noble/curves/abstract/utils"
import { generateSecretKey, nip19 } from "nostr-tools"

import { KEYCHAIN_NOSTRCREDS_KEY } from "@app/components/import-nsec/utils"
import { KEYCHAIN_MNEMONIC_KEY } from "@app/utils/breez-sdk"
import {
  restoreScannedKeys,
  toNsec,
} from "@app/screens/phone-auth-screen/restore-scanned-keys"

const storedNsec = async () => {
  const creds = await Keychain.getInternetCredentials(KEYCHAIN_NOSTRCREDS_KEY)
  return creds ? creds.password : null
}

describe("toNsec", () => {
  it("keeps a bech32 nsec as it is", () => {
    const nsec = nip19.nsecEncode(generateSecretKey())
    expect(toNsec(nsec)).toBe(nsec)
  })

  it("encodes a hex secret key as nsec", () => {
    const sk = generateSecretKey()
    expect(toNsec(bytesToHex(sk))).toBe(nip19.nsecEncode(sk))
  })

  it("rejects anything else", () => {
    expect(toNsec("")).toBeNull()
    expect(toNsec(undefined)).toBeNull()
    expect(toNsec("not-a-key")).toBeNull()
    expect(toNsec(nip19.npubEncode("a".repeat(64)))).toBeNull()
  })
})

describe("restoreScannedKeys", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await Keychain.resetInternetCredentials({ server: KEYCHAIN_NOSTRCREDS_KEY })
    await Keychain.resetInternetCredentials({ server: KEYCHAIN_MNEMONIC_KEY })
  })

  it("stores the nsec the Settings QR code carries", async () => {
    const nsec = nip19.nsecEncode(generateSecretKey())
    const onError = jest.fn()

    const result = await restoreScannedKeys({ mnemonicKey: "seed words", nsec }, onError)

    expect(result).toEqual({ mnemonicRestored: true, nsecRestored: true })
    expect(onError).not.toHaveBeenCalled()
    expect(await storedNsec()).toBe(nsec)
  })

  it("does not throw on an unreadable key, and still restores the mnemonic", async () => {
    const onError = jest.fn()

    const result = await restoreScannedKeys(
      { mnemonicKey: "seed words", nsec: "garbage" },
      onError,
    )

    expect(result).toEqual({ mnemonicRestored: true, nsecRestored: false })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(await storedNsec()).toBeNull()
  })

  it("does not throw when the keychain refuses a write", async () => {
    const spy = jest
      .spyOn(Keychain, "setInternetCredentials")
      .mockRejectedValue(new Error("keychain locked"))
    const onError = jest.fn()

    await expect(
      restoreScannedKeys(
        { mnemonicKey: "seed", nsec: nip19.nsecEncode(generateSecretKey()) },
        onError,
      ),
    ).resolves.toEqual({ mnemonicRestored: false, nsecRestored: false })
    expect(onError).toHaveBeenCalledTimes(2)
    spy.mockRestore()
  })

  it("does nothing when the QR carried no keys", async () => {
    const onError = jest.fn()
    await expect(
      restoreScannedKeys({ mnemonicKey: "", nsec: "" }, onError),
    ).resolves.toEqual({ mnemonicRestored: false, nsecRestored: false })
    expect(onError).not.toHaveBeenCalled()
  })
})
