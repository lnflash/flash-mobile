/**
 * useNostrProfile.saveNewNostrKey — the relink path.
 *
 * Contract under test: when a local Nostr key already exists, generation is
 * unreachable. Whatever happens to the backend relink (success, refusal, a
 * rejected mutation), the keychain is never overwritten — every DM ever
 * encrypted to the existing key would otherwise become unreadable.
 *
 * The relink itself fires only for `unregistered` (backend npub null) and only
 * once `me` has loaded. `mismatch` is never repaired here: replacing a
 * registered npub is the user's decision (ensurer prompt / Reconnect), and
 * this path runs right after a username is set — seconds after they may have
 * declined. A key another account on this device generated (the keychain
 * survives logout) is never registered here either: that is the ensurer's
 * prompt, not a silent default.
 */
import { renderHook, act } from "@testing-library/react-native"
import * as Keychain from "react-native-keychain"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { nip19, getPublicKey } from "nostr-tools"
import { getNostrKeyOwner, setNostrKeyOwner } from "@app/nostr/key-owner"
import {
  clearNostrKeyGeneratedHere,
  markNostrKeyGeneratedHere,
} from "@app/nostr/key-origin"

const LOCAL_HEX = "a".repeat(64)
const LOCAL_NPUB = nip19.npubEncode(LOCAL_HEX)
const OTHER_NPUB = nip19.npubEncode("b".repeat(64))
const FRESH_SK = new Uint8Array(32).fill(7)
const FRESH_NPUB = nip19.npubEncode(getPublicKey(FRESH_SK))
const KEYCHAIN_KEY = "nostr_creds_key"
const ACCOUNT_A = "account-a"
const ACCOUNT_B = "account-b"

const mockGetSigner = jest.fn()
const mockUserUpdateNpubMutation = jest.fn()
const mockEnsureContactListExists = jest.fn()
const mockGenerateSecretKey = jest.fn()
const mockEnsureProfile = jest.fn()
type MockMe = { id?: string; npub?: string | null; username?: string | null } | null
// `undefined` = the network-only query has not returned yet.
let mockData: { me: MockMe } | undefined

jest.mock("nostr-tools", () => {
  const actual = jest.requireActual("nostr-tools")
  return {
    ...actual,
    generateSecretKey: () => mockGenerateSecretKey(),
  }
})

jest.mock("@app/graphql/is-authed-context", () => ({
  useIsAuthed: () => true,
}))

jest.mock("@app/graphql/generated", () => ({
  useHomeAuthedQuery: () => ({ data: mockData }),
  useUserUpdateNpubMutation: () => [mockUserUpdateNpubMutation],
}))

jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "flashapp.me" } },
  }),
}))

jest.mock("@app/utils/nostr", () => ({
  createContactListEvent: jest.fn(),
  ensureContactListExists: (...args: unknown[]) => mockEnsureContactListExists(...args),
  setPreferredRelay: jest.fn(),
}))

jest.mock("@app/nostr/signer", () => ({
  getSigner: () => mockGetSigner(),
  createSignerFromKey: jest.fn(),
  clearSigner: jest.fn(),
}))

jest.mock("@app/utils/nostr/publish-helpers", () => ({
  publishEventToRelays: jest.fn(),
  verifyEventOnRelays: jest.fn(),
  getPublishingRelays: () => [],
}))

jest.mock("@app/utils/nostr/pool", () => ({ pool: {} }))
jest.mock("@app/nostr/ensure-profile", () => ({
  ensureProfileExists: (...args: unknown[]) => mockEnsureProfile(...args),
  markProfileKnown: jest.fn(),
}))
jest.mock("@app/utils/nostr/image-generation", () => ({
  generateRoboHashAvatar: jest.fn(),
  generateGradientBanner: jest.fn(),
}))
jest.mock("@app/utils/nostr/media-upload", () => ({ uploadToNostrBuild: jest.fn() }))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const useNostrProfile = require("@app/hooks/use-nostr-profile").default

const existingSigner = { getPublicKey: async () => LOCAL_HEX }

/** The HomeAuthed query has returned with this `me`. */
const loaded = (me: MockMe) => {
  mockData = { me }
}

const saveNewNostrKey = async (options?: { username?: string }) => {
  const { result } = renderHook(() => useNostrProfile())
  let returned: unknown
  await act(async () => {
    returned = await result.current.saveNewNostrKey(undefined, undefined, options)
  })
  return returned
}

describe("useNostrProfile.saveNewNostrKey with an existing local key", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await AsyncStorage.clear()
    mockData = undefined
    // The local key is one this app generated, unless a test says otherwise.
    await markNostrKeyGeneratedHere(LOCAL_NPUB)
    mockGetSigner.mockResolvedValue(existingSigner)
    mockEnsureContactListExists.mockResolvedValue(undefined)
    mockEnsureProfile.mockResolvedValue("published")
    jest.spyOn(console, "log").mockImplementation(() => {})
    jest.spyOn(console, "warn").mockImplementation(() => {})
    jest.spyOn(console, "error").mockImplementation(() => {})
  })

  it("never creates a contact list for a key this app did not generate", async () => {
    // An imported key, or one from before the origin record existed: it may
    // have a contact list elsewhere, and a new list would replace it.
    await clearNostrKeyGeneratedHere(LOCAL_NPUB)
    loaded({ id: ACCOUNT_A, npub: LOCAL_NPUB })

    await saveNewNostrKey()

    expect(mockEnsureContactListExists).not.toHaveBeenCalled()
  })

  it("gives a key this app generated its first contact list", async () => {
    loaded({ id: ACCOUNT_A, npub: LOCAL_NPUB })

    await saveNewNostrKey()

    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
  })

  it("registers the local key when the backend has none, without touching the keychain", async () => {
    loaded({ id: ACCOUNT_A, npub: null })
    mockUserUpdateNpubMutation.mockResolvedValue({
      data: { userUpdateNpub: { errors: [] } },
    })

    await saveNewNostrKey()

    expect(mockUserUpdateNpubMutation).toHaveBeenCalledTimes(1)
    expect(mockUserUpdateNpubMutation).toHaveBeenCalledWith({
      variables: { input: { npub: LOCAL_NPUB } },
    })
    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
    // The key is now this account's.
    expect(await getNostrKeyOwner(LOCAL_NPUB)).toBe(ACCOUNT_A)
  })

  it("registers a key it generated for this same account", async () => {
    await setNostrKeyOwner(LOCAL_NPUB, ACCOUNT_A)
    loaded({ id: ACCOUNT_A, npub: null })
    mockUserUpdateNpubMutation.mockResolvedValue({
      data: { userUpdateNpub: { errors: [] } },
    })

    await saveNewNostrKey()

    expect(mockUserUpdateNpubMutation).toHaveBeenCalledTimes(1)
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
  })

  it("never registers a key another account on this device generated", async () => {
    // Shared phone: A generated the key and logged out (keychain kept); B
    // signs up and sets a username. Registering A's key on B strands A.
    await setNostrKeyOwner(LOCAL_NPUB, ACCOUNT_A)
    loaded({ id: ACCOUNT_B, npub: null, username: "bob" })

    await saveNewNostrKey()

    expect(mockUserUpdateNpubMutation).not.toHaveBeenCalled()
    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
    expect(await getNostrKeyOwner(LOCAL_NPUB)).toBe(ACCOUNT_A)
  })

  it("leaves the owner record alone when the backend refuses the relink", async () => {
    loaded({ id: ACCOUNT_A, npub: null })
    mockUserUpdateNpubMutation.mockResolvedValue({
      data: { userUpdateNpub: { errors: [{ code: "NPUB_NOT_AVAILABLE" }] } },
    })

    await saveNewNostrKey()

    expect(await getNostrKeyOwner(LOCAL_NPUB)).toBeNull()
  })

  it("does not write to the backend when the local key is already linked", async () => {
    loaded({ npub: LOCAL_NPUB })

    await saveNewNostrKey()

    expect(mockUserUpdateNpubMutation).not.toHaveBeenCalled()
    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
  })

  it("never regenerates when the relink mutation rejects", async () => {
    loaded({ npub: null })
    mockUserUpdateNpubMutation.mockRejectedValue(new Error("timeout"))

    await expect(saveNewNostrKey()).resolves.toBeUndefined()

    expect(mockUserUpdateNpubMutation).toHaveBeenCalledTimes(1)
    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
  })

  it("never overwrites a registered npub that differs from the local key (mismatch)", async () => {
    // Phone registered K1; this device holds K2 and the user just declined
    // the ensurer prompt. Setting a username must not flip the account.
    loaded({ npub: OTHER_NPUB, username: "alice" })

    await saveNewNostrKey()

    expect(mockUserUpdateNpubMutation).not.toHaveBeenCalled()
    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
  })

  it("does not relink while the backend query has not returned (me undefined)", async () => {
    // network-only query still in flight: an undefined backend npub is
    // unknown state, not "unregistered".
    mockData = undefined

    await saveNewNostrKey()

    expect(mockUserUpdateNpubMutation).not.toHaveBeenCalled()
    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
  })

  it("never regenerates when the backend refuses the relink", async () => {
    loaded({ npub: null })
    mockUserUpdateNpubMutation.mockResolvedValue({
      data: { userUpdateNpub: { errors: [{ code: "NPUB_NOT_AVAILABLE" }] } },
    })

    await saveNewNostrKey()

    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
    expect(mockEnsureContactListExists).toHaveBeenCalledWith(existingSigner)
  })

  it("never regenerates when reading the existing key's pubkey fails", async () => {
    loaded({ npub: null })
    mockGetSigner.mockResolvedValue({
      getPublicKey: async () => {
        throw new Error("keychain locked")
      },
    })

    await saveNewNostrKey()

    expect(mockUserUpdateNpubMutation).not.toHaveBeenCalled()
    expect(mockGenerateSecretKey).not.toHaveBeenCalled()
    expect(Keychain.setInternetCredentials).not.toHaveBeenCalled()
  })
})

describe("useNostrProfile.saveNewNostrKey: profile for an existing key", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await AsyncStorage.clear()
    mockGetSigner.mockResolvedValue(existingSigner)
    mockEnsureContactListExists.mockResolvedValue(undefined)
    mockEnsureProfile.mockResolvedValue("published")
    jest.spyOn(console, "log").mockImplementation(() => {})
    jest.spyOn(console, "warn").mockImplementation(() => {})
    jest.spyOn(console, "error").mockImplementation(() => {})
  })

  it("asks for a profile for a linked key, with the username passed in over the stale one", async () => {
    // The name screen calls this before HomeAuthed has refetched the username.
    loaded({ id: ACCOUNT_A, npub: LOCAL_NPUB, username: null })
    await saveNewNostrKey({ username: "marcia" })
    expect(mockEnsureProfile).toHaveBeenCalledWith(
      existingSigner,
      { username: "marcia", npub: LOCAL_NPUB },
      "flashapp.me",
    )
  })

  it("asks after a successful relink, with the npub just registered", async () => {
    loaded({ id: ACCOUNT_A, npub: null, username: "marcia" })
    mockUserUpdateNpubMutation.mockResolvedValue({
      data: { userUpdateNpub: { errors: [] } },
    })
    await saveNewNostrKey()
    expect(mockEnsureProfile).toHaveBeenCalledWith(
      existingSigner,
      { username: "marcia", npub: LOCAL_NPUB },
      "flashapp.me",
    )
  })

  it("never asks when the backend refused the relink", async () => {
    loaded({ id: ACCOUNT_A, npub: null, username: "marcia" })
    mockUserUpdateNpubMutation.mockResolvedValue({
      data: { userUpdateNpub: { errors: [{ code: "NPUB_NOT_AVAILABLE" }] } },
    })
    await saveNewNostrKey()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it("never asks on a mismatch", async () => {
    loaded({ id: ACCOUNT_A, npub: OTHER_NPUB, username: "marcia" })
    await saveNewNostrKey()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it("never asks for a key another account on this device generated", async () => {
    await setNostrKeyOwner(LOCAL_NPUB, ACCOUNT_B)
    loaded({ id: ACCOUNT_A, npub: null, username: "marcia" })
    await saveNewNostrKey()
    expect(mockUserUpdateNpubMutation).not.toHaveBeenCalled()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it("never asks while the backend query has not returned", async () => {
    mockData = undefined
    await saveNewNostrKey({ username: "marcia" })
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })
})

describe("useNostrProfile.saveNewNostrKey with no local key (fresh path)", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await AsyncStorage.clear()
    mockData = undefined
    mockGetSigner.mockRejectedValue(new Error("No signer available"))
    mockGenerateSecretKey.mockReturnValue(FRESH_SK)
    mockUserUpdateNpubMutation.mockResolvedValue({
      data: { userUpdateNpub: { errors: [] } },
    })
    jest.spyOn(console, "log").mockImplementation(() => {})
    jest.spyOn(console, "warn").mockImplementation(() => {})
    jest.spyOn(console, "error").mockImplementation(() => {})
  })

  it("generates a key, stores it, registers it and records the account as owner", async () => {
    loaded({ id: ACCOUNT_A, npub: null, username: "alice" })

    await saveNewNostrKey()

    expect(mockGenerateSecretKey).toHaveBeenCalledTimes(1)
    expect(Keychain.setInternetCredentials).toHaveBeenCalledWith(
      KEYCHAIN_KEY,
      KEYCHAIN_KEY,
      nip19.nsecEncode(FRESH_SK),
    )
    expect(mockUserUpdateNpubMutation).toHaveBeenCalledWith({
      variables: { input: { npub: FRESH_NPUB } },
    })
    // The stamp the shared-phone guard depends on: without it the next
    // account to log in on this device registers this key as its own.
    expect(await getNostrKeyOwner(FRESH_NPUB)).toBe(ACCOUNT_A)
  })

  it("leaves the key ownerless when the account id is not loaded", async () => {
    loaded({ npub: null })

    await saveNewNostrKey()

    expect(Keychain.setInternetCredentials).toHaveBeenCalledTimes(1)
    expect(await getNostrKeyOwner(FRESH_NPUB)).toBeNull()
  })
})

describe("useNostrProfile.deleteNostrKeys", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await AsyncStorage.clear()
    mockData = undefined
  })

  it("removes the keychain entry and every owner record, nothing else", async () => {
    await setNostrKeyOwner(LOCAL_NPUB, ACCOUNT_A)
    await setNostrKeyOwner(OTHER_NPUB, ACCOUNT_B)
    await AsyncStorage.setItem("lastSeen_x", "1")
    const { result } = renderHook(() => useNostrProfile())

    await act(async () => {
      await result.current.deleteNostrKeys()
    })

    expect(Keychain.resetInternetCredentials).toHaveBeenCalledWith({
      server: KEYCHAIN_KEY,
    })
    // A stale owner record would make the next generated key look foreign
    // to the very account that deleted it.
    expect(await getNostrKeyOwner(LOCAL_NPUB)).toBeNull()
    expect(await getNostrKeyOwner(OTHER_NPUB)).toBeNull()
    expect(await AsyncStorage.getItem("lastSeen_x")).toBe("1")
  })
})
