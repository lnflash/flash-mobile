/**
 * Relay connections follow the Enable Chat setting. With chat off the key and
 * the copies saved on the phone are still read, but nothing is subscribed until
 * a screen asks for the user's own profile and contact list.
 */
/* eslint-disable camelcase -- nostr events' own field names */
import React from "react"
import { act, render, waitFor } from "@testing-library/react-native"
import AsyncStorage from "@react-native-async-storage/async-storage"

import { markAppEntered } from "@app/navigation/app-entered"
import {
  ChatContextProvider,
  useChatContext,
  useNostrAccountSync,
} from "@app/screens/chat/chatContext"

const KEY_A = "a".repeat(64)
const KEY_B = "b".repeat(64)

let mockChatEnabled: boolean | undefined
let mockPubkey = KEY_A
const mockOpen = new Map<string, (event: unknown) => void>()
const mockEnsure = jest.fn(
  (key: string, _filter: unknown, onEvent: (event: unknown) => void) =>
    mockOpen.set(key, onEvent),
)
const mockStored = new Map<string, unknown>()
const mockRelease = jest.fn((key: string) => mockOpen.delete(key))

jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: {
    ensureSubscription: (...args: Parameters<typeof mockEnsure>) => mockEnsure(...args),
    releaseSubscription: (key: string) => mockRelease(key),
    getEvent: (key: string) => mockStored.get(key),
    getEventStore: () => ({ clear: jest.fn(), getLatest: jest.fn() }),
  },
}))
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { relayUrl: "wss://relay" } } }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { chatEnabled: mockChatEnabled },
  }),
}))
jest.mock("@app/utils/nostr", () => ({
  fetchSecretFromLocalStorage: async () => "nsec1",
  getDmInboxRelays: () => ["wss://inbox"],
  extraInboxRelays: () => ["wss://extra"],
  getRumorFromWrap: jest.fn(),
  sendStateOf: () => undefined,
  withSendState: jest.fn(),
}))
jest.mock("@app/nostr/signer", () => ({
  getSigner: async () => ({ getPublicKey: async () => mockPubkey }),
  clearSigner: jest.fn(),
}))

let chat: ReturnType<typeof useChatContext>
const Probe: React.FC<{ follow: boolean }> = ({ follow }) => {
  chat = useChatContext()
  useNostrAccountSync(follow)
  return null
}
const tree = (follow = false) => (
  <ChatContextProvider>
    <Probe follow={follow} />
  </ChatContextProvider>
)
const openKeys = () => Array.from(mockOpen.keys()).sort()
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 20)
      }),
  )

const account = (key: string) => [`contacts:${key}`, `profile:${key}`]
const inbox = (key: string) => [`dmRelays:${key}`, `giftwraps:${key}`]
const event = (kind: number, created_at: number, content = "{}") => ({
  id: `${kind}-${created_at}`,
  kind,
  pubkey: KEY_A,
  created_at,
  content,
  tags: [],
})

beforeEach(async () => {
  mockOpen.clear()
  mockStored.clear()
  jest.clearAllMocks()
  mockChatEnabled = undefined
  mockPubkey = KEY_A
  await AsyncStorage.clear()
})

describe("chat connections", () => {
  // First: entering the app lasts for the rest of the launch.
  it("waits for the lock screen to be passed before it connects", async () => {
    mockChatEnabled = true
    render(tree())
    await waitFor(() => expect(chat.userPublicKey).toBe(KEY_A))
    await settle()
    expect(openKeys()).toEqual([])

    act(() => markAppEntered())
    await settle()
    expect(openKeys()).toEqual([...account(KEY_A), ...inbox(KEY_A)].sort())
  })

  it("opens nothing while chat is off, and still knows the key and saved copies", async () => {
    await AsyncStorage.setItem(`contacts_event:${KEY_A}`, JSON.stringify(event(3, 5)))
    await AsyncStorage.setItem(
      `user_profile_event:${KEY_A}`,
      JSON.stringify(event(0, 5, '{"name":"Maya"}')),
    )
    render(tree())
    await waitFor(() => expect(chat.userPublicKey).toBe(KEY_A))
    await settle()

    expect(mockEnsure).not.toHaveBeenCalled()
    expect(chat.contactsEvent?.created_at).toBe(5)
    expect(chat.userProfileEvent?.created_at).toBe(5)
    expect(chat.profileMap.get(KEY_A)).toEqual({ name: "Maya" })
  })

  it("connects when chat is turned on and disconnects when it is turned off", async () => {
    const { rerender } = render(tree())
    await settle()

    mockChatEnabled = true
    rerender(tree())
    await settle()
    expect(openKeys()).toEqual([...account(KEY_A), ...inbox(KEY_A)].sort())

    // The key's own extra inbox relays close with the rest.
    act(() => mockOpen.get(`dmRelays:${KEY_A}`)?.(event(10050, 1)))
    expect(openKeys()).toContain(`giftwraps:${KEY_A}:wss://extra`)

    mockChatEnabled = false
    rerender(tree())
    await settle()
    expect(openKeys()).toEqual([])
  })

  it("listens on the key's own inbox relays again after chat is turned back on", async () => {
    mockChatEnabled = true
    const { rerender } = render(tree())
    await settle()
    // The runtime keeps the list it was given and does not hand it over twice.
    mockStored.set(`10050:${KEY_A}`, event(10050, 1))
    mockChatEnabled = false
    rerender(tree())
    await settle()
    mockChatEnabled = true
    rerender(tree())
    await settle()
    expect(openKeys()).toContain(`giftwraps:${KEY_A}:wss://extra`)
  })

  it("opens each subscription once however often chat is initialized", async () => {
    mockChatEnabled = true
    render(tree())
    await settle()
    await act(async () => chat.initializeChat())
    await settle()
    expect(mockEnsure).toHaveBeenCalledTimes(4)
  })

  it("follows only the account for a screen that needs it with chat off", async () => {
    const { rerender } = render(tree(true))
    await settle()
    expect(openKeys()).toEqual(account(KEY_A))

    act(() => mockOpen.get(`contacts:${KEY_A}`)?.(event(3, 9)))
    expect(chat.contactsEvent?.created_at).toBe(9)
    // An older list from a slower relay does not replace it.
    act(() => mockOpen.get(`contacts:${KEY_A}`)?.(event(3, 7)))
    expect(chat.contactsEvent?.created_at).toBe(9)

    rerender(tree(false))
    await settle()
    expect(openKeys()).toEqual([])
  })

  it("takes a profile another screen already brought in", async () => {
    mockStored.set(`0:${KEY_A}`, event(0, 8))
    render(tree(true))
    await settle()
    expect(chat.userProfileEvent?.created_at).toBe(8)
  })

  it("keeps the account followed when that screen closes with chat on", async () => {
    mockChatEnabled = true
    const { rerender } = render(tree(true))
    await settle()
    rerender(tree(false))
    await settle()
    expect(openKeys()).toEqual([...account(KEY_A), ...inbox(KEY_A)].sort())
  })

  it("lets go of the old key's subscriptions when the key changes", async () => {
    mockChatEnabled = true
    render(tree())
    await settle()
    mockPubkey = KEY_B
    await act(async () => chat.resetChat())
    await settle()
    expect(openKeys()).toEqual([...account(KEY_B), ...inbox(KEY_B)].sort())
  })
})
