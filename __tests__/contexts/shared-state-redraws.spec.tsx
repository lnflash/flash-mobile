// Shared state redraws only what shows it: a new balance, a chat message, the
// spinner or the scan sheet must not redraw every screen kept in the stack.
import * as React from "react"
import type { Event } from "nostr-tools"
import { Text } from "react-native"
import { act, render, screen, waitFor } from "@testing-library/react-native"

import { ActivityIndicatorProvider } from "@app/contexts/ActivityIndicatorContext"
import { useActivityIndicator } from "@app/hooks/useActivityIndicator"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useStableCallback } from "@app/hooks/use-stable-callback"
import {
  ChatContextProvider,
  useChatContext,
  useChatMessages,
  useProfileArrivals,
} from "@app/screens/chat/chatContext"
import {
  PersistentStateProvider,
  usePersistentStateContext,
  useSavedBalances,
} from "@app/store/persistent-state"
import type { Rumor } from "@app/utils/nostr"

const mockSaveJson = jest.fn()
let mockStored: Record<string, unknown>
jest.mock("@app/utils/storage", () => ({
  ...jest.requireActual("@app/utils/storage"),
  loadJson: (key: string) =>
    Promise.resolve(key === "persistentState" ? mockStored : null),
  saveJson: (...args: unknown[]) => mockSaveJson(...args),
}))
jest.mock("@app/utils/nostr", () => ({
  ...jest.requireActual("@app/utils/nostr"),
  fetchSecretFromLocalStorage: () => Promise.resolve(null),
}))
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({ nostrRuntime: {} }))
jest.mock("@app/nostr/signer", () => ({ getSigner: jest.fn(), clearSigner: jest.fn() }))

beforeEach(() => {
  mockSaveJson.mockClear()
  mockStored = {
    schemaVersion: 7,
    galoyInstance: { id: "Main" },
    galoyAuthToken: "token",
    hasInitializedBreezSDK: false,
    unclaimedDeposits: 0,
    closedQuickStartTypes: [],
    cashDisplayBalance: "$1.00",
  }
})

describe("persistent state", () => {
  let persistent: ReturnType<typeof usePersistentStateContext>
  let draws: { settings: number; config: number; balances: number }

  const Settings = () => {
    persistent = usePersistentStateContext()
    draws.settings += 1
    return null
  }
  const Config = () => {
    const { appConfig } = useAppConfig()
    draws.config += 1
    return <Text>{appConfig.token}</Text>
  }
  const Balance = () => {
    draws.balances += 1
    return <Text>{useSavedBalances().cashDisplayBalance}</Text>
  }

  const mount = async () => {
    draws = { settings: 0, config: 0, balances: 0 }
    render(
      <PersistentStateProvider>
        <Settings />
        <Config />
        <Balance />
      </PersistentStateProvider>,
    )
    await screen.findByText("$1.00")
    draws = { settings: 0, config: 0, balances: 0 }
    mockSaveJson.mockClear()
  }

  it("redraws only the balance for a new balance, and still saves it", async () => {
    await mount()
    act(() =>
      persistent.updateState(
        (state) => state && { ...state, cashDisplayBalance: "$2.00" },
      ),
    )

    screen.getByText("$2.00")
    expect(draws).toEqual({ settings: 0, config: 0, balances: 1 })
    expect(mockSaveJson).toHaveBeenCalledTimes(1)
    expect(mockSaveJson).toHaveBeenCalledWith(
      "persistentState",
      expect.objectContaining({ cashDisplayBalance: "$2.00", galoyAuthToken: "token" }),
    )
  })

  it("redraws the settings, not the balance, for a changed setting", async () => {
    await mount()
    act(() => persistent.updateState((state) => state && { ...state, chatEnabled: true }))

    expect(persistent.persistentState.chatEnabled).toBe(true)
    expect(draws).toEqual({ settings: 1, config: 1, balances: 0 })
  })

  it("neither redraws nor writes when an update changes nothing", async () => {
    await mount()
    act(() =>
      persistent.updateState(
        (state) => state && { ...state, cashDisplayBalance: "$1.00" },
      ),
    )

    expect(draws).toEqual({ settings: 0, config: 0, balances: 0 })
    expect(mockSaveJson).not.toHaveBeenCalled()
  })

  it("drops the balances and the token on a reset", async () => {
    await mount()
    act(() => persistent.resetState())

    expect(screen.queryByText("$1.00")).toBeNull()
    expect(screen.queryByText("token")).toBeNull()
  })
})

describe("chat", () => {
  it("redraws the messages, not the account's readers, when one arrives", async () => {
    let accountDraws = 0
    let messages: ReturnType<typeof useChatMessages> | undefined
    const Account = () => {
      useChatContext()
      accountDraws += 1
      return null
    }
    const Messages = () => {
      messages = useChatMessages()
      return <Text>{`messages: ${messages.rumors.length}`}</Text>
    }
    render(
      <PersistentStateProvider>
        <ChatContextProvider>
          <Account />
          <Messages />
        </ChatContextProvider>
      </PersistentStateProvider>,
    )
    await screen.findByText("messages: 0")
    accountDraws = 0

    act(() => messages?.setRumors([{ id: "1" } as Rumor]))

    screen.getByText("messages: 1")
    expect(accountDraws).toBe(0)
  })
})

describe("chat profiles", () => {
  it("redraw the screens showing people when one lands, and no other reader", async () => {
    let accountDraws = 0
    let chat: ReturnType<typeof useChatContext> | undefined
    const Account = () => {
      chat = useChatContext()
      accountDraws += 1
      return null
    }
    const Person = () => {
      const { profileMap } = useChatContext()
      useProfileArrivals()
      return <Text>{profileMap.get("pubkey")?.name ?? "npub1"}</Text>
    }
    render(
      <PersistentStateProvider>
        <ChatContextProvider>
          <Account />
          <Person />
        </ChatContextProvider>
      </PersistentStateProvider>,
    )
    await screen.findByText("npub1")
    accountDraws = 0

    const profile = { pubkey: "pubkey", content: JSON.stringify({ name: "Dana" }) }
    act(() => chat?.addEventToProfiles(profile as Event))

    screen.getByText("Dana")
    expect(accountDraws).toBe(0)
  })
})

describe("the spinner", () => {
  it("shows without redrawing the screens that can ask for it", async () => {
    let draws = 0
    let toggle: (visible: boolean) => void = () => undefined
    const Screen = () => {
      toggle = useActivityIndicator().toggleActivityIndicator
      draws += 1
      return null
    }
    render(
      <ActivityIndicatorProvider>
        <Screen />
      </ActivityIndicatorProvider>,
    )
    act(() => toggle(true))

    await waitFor(() => expect(screen.toJSON()).not.toBeNull())
    expect(draws).toBe(1)
  })
})

describe("useStableCallback", () => {
  it("keeps one identity and calls the latest render's function", () => {
    const seen = new Set<() => string>()
    let read: () => string = () => ""
    const Reader = ({ name }: { name: string }) => {
      read = useStableCallback(() => name)
      seen.add(read)
      return null
    }
    const { rerender } = render(<Reader name="first" />)
    rerender(<Reader name="second" />)

    expect(seen.size).toBe(1)
    expect(read()).toBe("second")
  })
})
