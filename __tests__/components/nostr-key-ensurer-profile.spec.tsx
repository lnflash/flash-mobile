/**
 * NostrKeyEnsurer — the profile half. A key with no kind 0 leaves the account
 * nameless to every Nostr client, so each session start asks
 * `ensureProfileExists` for a key that is (or has just become) this account's.
 *
 * Contract under test:
 *  - linked          → ask, with the account's username and the linked npub.
 *  - unregistered    → ask only after the silent relink succeeded.
 *  - refused relink  → never ask: the key is not this account's.
 *  - mismatch        → never ask.
 *  - fresh           → ask after the new key is registered; never when the
 *                      backend refused it.
 */
import React from "react"
import { Alert } from "react-native"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { render, waitFor } from "@testing-library/react-native"
import { nip19 } from "nostr-tools"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"

const mockUserUpdateNpub = jest.fn()
const mockFetchSecret = jest.fn()
const mockGetSigner = jest.fn()
const mockGenerateAndStoreKey = jest.fn()
const mockEnsureProfile = jest.fn()
let mockMe: { id?: string; npub?: string | null; username?: string | null } | null = null

jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/graphql/generated", () => ({
  useNostrKeyCheckQuery: () => ({ data: { me: mockMe } }),
  useUserUpdateNpubMutation: () => [mockUserUpdateNpub],
}))
jest.mock("@app/navigation/navigation-container-wrapper", () => ({
  useAuthenticationContext: () => ({ isAppLocked: false }),
}))
jest.mock("@app/screens/chat/chatContext", () => ({
  useChatContext: () => ({ initializeChat: jest.fn() }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/utils/nostr", () => ({
  fetchSecretFromLocalStorage: () => mockFetchSecret(),
}))
jest.mock("@app/nostr/signer", () => ({
  getSigner: () => mockGetSigner(),
  generateAndStoreKey: (...args: unknown[]) => mockGenerateAndStoreKey(...args),
}))
jest.mock("@app/nostr/ensure-profile", () => ({
  ensureProfileExists: (...args: unknown[]) => mockEnsureProfile(...args),
}))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "flashapp.me" } },
  }),
}))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const NostrKeyEnsurer = require("@app/components/nostr-key-ensurer").default
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { setNostrKeyOwner } = require("@app/nostr/key-owner")

loadLocale("en")

const LOCAL_HEX = "a".repeat(64)
const LOCAL_NPUB = nip19.npubEncode(LOCAL_HEX)
const OTHER_NPUB = nip19.npubEncode("b".repeat(64))
const ACCOUNT_A = "account-a"
const signer = { getPublicKey: async () => LOCAL_HEX }

const flush = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

const withLocalKey = () => {
  mockFetchSecret.mockResolvedValue("nsec1local")
  mockGetSigner.mockResolvedValue(signer)
}

const mutationAnswers = (errors: { code: string }[]) =>
  mockUserUpdateNpub.mockResolvedValue({ data: { userUpdateNpub: { errors } } })

describe("NostrKeyEnsurer: profile", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await AsyncStorage.clear()
    mockEnsureProfile.mockResolvedValue("published")
    jest.spyOn(Alert, "alert").mockImplementation(() => {})
    jest.spyOn(console, "log").mockImplementation(() => {})
    jest.spyOn(console, "warn").mockImplementation(() => {})
    jest.spyOn(console, "error").mockImplementation(() => {})
  })

  it("asks for a profile once per session for a linked key", async () => {
    withLocalKey()
    mockMe = { id: ACCOUNT_A, npub: LOCAL_NPUB, username: "marcia" }
    const { rerender } = render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockEnsureProfile).toHaveBeenCalledTimes(1))
    expect(mockEnsureProfile).toHaveBeenCalledWith(
      signer,
      { username: "marcia", npub: LOCAL_NPUB },
      "flashapp.me",
    )
    rerender(<NostrKeyEnsurer />)
    await flush()
    expect(mockEnsureProfile).toHaveBeenCalledTimes(1)
  })

  it("asks after a successful silent relink, with the npub just registered", async () => {
    withLocalKey()
    mutationAnswers([])
    mockMe = { id: ACCOUNT_A, npub: null, username: "marcia" }
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockEnsureProfile).toHaveBeenCalledTimes(1))
    expect(mockEnsureProfile).toHaveBeenCalledWith(
      signer,
      { username: "marcia", npub: LOCAL_NPUB },
      "flashapp.me",
    )
  })

  it("never asks when the backend refused the relink", async () => {
    withLocalKey()
    mutationAnswers([{ code: "NPUB_NOT_AVAILABLE" }])
    mockMe = { id: ACCOUNT_A, npub: null, username: "marcia" }
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockUserUpdateNpub).toHaveBeenCalled())
    await flush()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it("never asks for a key another account on this phone generated", async () => {
    withLocalKey()
    await setNostrKeyOwner(LOCAL_NPUB, "account-b")
    mockMe = { id: ACCOUNT_A, npub: null, username: "marcia" }
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockGetSigner).toHaveBeenCalled())
    await flush()
    await flush()
    expect(mockUserUpdateNpub).not.toHaveBeenCalled()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it("never asks on a mismatch", async () => {
    withLocalKey()
    mockMe = { id: ACCOUNT_A, npub: OTHER_NPUB, username: "marcia" }
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockGetSigner).toHaveBeenCalled())
    await flush()
    await flush()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it("asks once the user chose this device on a mismatch and the relink worked", async () => {
    withLocalKey()
    mutationAnswers([])
    mockMe = { id: ACCOUNT_A, npub: OTHER_NPUB, username: "marcia" }
    const alertSpy = Alert.alert as unknown as jest.Mock
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1))
    const buttons = alertSpy.mock.calls[0][2] as { text?: string; onPress?: () => void }[]
    const useThisDevice = buttons.find(
      (b) => b.text === i18nObject("en").Nostr.keyMismatchUseThisDevice(),
    )
    await useThisDevice?.onPress?.()
    await waitFor(() => expect(mockEnsureProfile).toHaveBeenCalledTimes(1))
    expect(mockEnsureProfile).toHaveBeenCalledWith(
      signer,
      { username: "marcia", npub: LOCAL_NPUB },
      "flashapp.me",
    )
  })

  it("asks after generating and registering a fresh key", async () => {
    mockFetchSecret.mockResolvedValue(null)
    mockGenerateAndStoreKey.mockResolvedValue(LOCAL_NPUB)
    mockGetSigner.mockResolvedValue(signer)
    mutationAnswers([])
    mockMe = { id: ACCOUNT_A, npub: null, username: null }
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockEnsureProfile).toHaveBeenCalledTimes(1))
    // No username yet at signup: the helper declines, the name screen asks again.
    expect(mockEnsureProfile).toHaveBeenCalledWith(
      signer,
      { username: null, npub: LOCAL_NPUB },
      "flashapp.me",
    )
  })

  it("never asks when the backend refused the fresh key", async () => {
    mockFetchSecret.mockResolvedValue(null)
    mockGenerateAndStoreKey.mockResolvedValue(LOCAL_NPUB)
    mutationAnswers([{ code: "NPUB_NOT_AVAILABLE" }])
    mockMe = { id: ACCOUNT_A, npub: null, username: "marcia" }
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockUserUpdateNpub).toHaveBeenCalled())
    await flush()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it("never asks when the fresh key's mutation came back without a payload", async () => {
    mockFetchSecret.mockResolvedValue(null)
    mockGenerateAndStoreKey.mockResolvedValue(LOCAL_NPUB)
    mockUserUpdateNpub.mockResolvedValue({ data: null })
    mockMe = { id: ACCOUNT_A, npub: null, username: "marcia" }
    render(<NostrKeyEnsurer />)
    await waitFor(() => expect(mockUserUpdateNpub).toHaveBeenCalled())
    await flush()
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })
})
