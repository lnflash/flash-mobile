/**
 * The Chat tab's one list: Support pinned first, then direct messages. The
 * pinned row is the user's private conversation with Flash Support. A DM from
 * a stranger the user has not answered stays out of the main list and sits
 * behind the Requests chip; there it shows who and when, but not the sender's
 * picture or the message text. Search doubles as the contact list.
 *
 * The group chat room is there only while Remote Config's groupChatEnabled is
 * on and the instance has a group server.
 */
/* eslint-disable camelcase -- nostr events' own field names, and the
   testing library's UNSAFE_ queries */
import React from "react"
import { Image, Keyboard, StyleSheet } from "react-native"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import SupportPicture from "@app/assets/images/Flash-Mascot.png"
import { SUPPORT_CHAT_PUBKEY } from "@app/config"
import theme from "@app/rne-theme/theme"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { Rumor } from "@app/utils/nostr"

import type { GroupServer } from "../GroupChat/constants"
import { ChatInbox } from "../inbox/ChatInbox"
import { updateLastSeen } from "../utils"
import { FakeGroupServer, newPerson, signerOf } from "./fake-group-server"

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const STRANGER = "c".repeat(64)
const CONTACT = "d".repeat(64)

const SUPPORT_GROUP = [ME, SUPPORT_CHAT_PUBKEY].sort().join(",")

const mockNavigate = jest.fn()
const mockEnsure = jest.fn()
const mockRelease = jest.fn()
let mockRumors: Rumor[] = []
// There is group chat when both of these say so.
let mockGroupChatEnabled = false
let mockGroupServer: GroupServer | undefined
// Whether rows read their unread state, as they do on a focused screen.
let mockFocused = false

jest.mock("@react-navigation/native", () => {
  const { useEffect } = jest.requireActual("react")
  return {
    useNavigation: () => ({ navigate: mockNavigate }),
    useFocusEffect: (effect: () => void) =>
      useEffect(() => (mockFocused ? effect() : undefined), [effect]),
  }
})
jest.mock("@app/config/feature-flags-context", () => ({
  useFeatureFlags: () => ({ groupChatEnabled: mockGroupChatEnabled }),
}))
jest.mock("../GroupChat/constants", () => ({
  groupServerFor: (enabled: boolean) => (enabled ? mockGroupServer : undefined),
}))
jest.mock("@app/nostr/signer", () => ({ getSigner: () => mockGetSigner() }))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { chatEnabled: true },
    updateState: jest.fn(),
  }),
}))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { name: "Flash" } } }),
}))
jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: {
    ensureSubscription: (...args: unknown[]) => mockEnsure(...args),
    releaseSubscription: (...args: unknown[]) => mockRelease(...args),
    getEvent: () => undefined,
    getEventStore: () => ({
      getAllCanonical: () => [],
      subscribe: () => () => undefined,
    }),
  },
}))
const mockSearch = jest.fn()
// The real bar's callbacks, so a test can answer a lookup the way it would.
const mockSearchBar: {
  current: {
    onTextChange?: (t: string) => void
    setSearchedUsers?: (users: unknown[]) => void
    onSearchStateChange?: (state: string) => void
  }
} = { current: {} }
let mockPaidKeys: string[] = []
jest.mock("@app/graphql/generated", () => ({
  useHomeAuthedQuery: () => ({ data: { me: { id: "account-1" } } }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/screens/send-bitcoin-screen/known-recipients", () => ({
  ...jest.requireActual("@app/screens/send-bitcoin-screen/known-recipients"),
  loadKnownRecipients: jest.fn(async () => mockPaidKeys),
}))
jest.mock("../UserSearchBar", () => {
  const ReactActual = jest.requireActual("react")
  const { TextInput } = jest.requireActual("react-native")
  return {
    UserSearchBar: ReactActual.forwardRef(
      (
        props: {
          onTextChange?: (t: string) => void
          onFocusChange?: (f: boolean) => void
          setSearchedUsers?: (users: unknown[]) => void
          onSearchStateChange?: (state: string) => void
        },
        ref: unknown,
      ) => {
        mockSearchBar.current = props
        ReactActual.useImperativeHandle(ref, () => ({
          focus: jest.fn(),
          clear: jest.fn(),
          search: mockSearch,
        }))
        return (
          <TextInput
            testID="inbox-search"
            onChangeText={props.onTextChange}
            onFocus={() => props.onFocusChange?.(true)}
          />
        )
      },
    ),
  }
})
jest.mock("../chatContext", () => {
  const profileMap = new Map([
    ["b".repeat(64), { name: "Friend", picture: "https://example.com/friend.png" }],
    ["c".repeat(64), { name: "Spammer", picture: "https://example.com/spammer.png" }],
    ["d".repeat(64), { name: "Dana", nip05: "dana@example.com" }],
  ])
  const contactsEvent = {
    id: "contacts",
    kind: 3,
    pubkey: "a".repeat(64),
    created_at: 1,
    content: "",
    sig: "",
    tags: [
      ["p", "b".repeat(64)],
      ["p", "d".repeat(64)],
    ],
  }
  return {
    useChatContext: () => ({
      userPublicKey: "a".repeat(64),
      contactsEvent,
      profileMap,
      addEventToProfiles: jest.fn(),
    }),
    useChatMessages: () => ({ rumors: mockRumors }),
    useProfileArrivals: () => 0,
  }
})

loadLocale("en")
jest.setTimeout(30000)

const NOW = Math.floor(Date.now() / 1000)
const rumor = (id: string, from: string, content: string): Rumor => ({
  id,
  kind: 14,
  pubkey: from,
  created_at: NOW - 120,
  content,
  tags: [["p", ME]],
})

const STRANGER_GROUP = [ME, STRANGER].sort().join(",")

const settle = () => act(async () => undefined)

const inbox = () => (
  <ThemeProvider theme={theme}>
    <ChatInbox />
  </ThemeProvider>
)

const renderInbox = (rumors: Rumor[]) => {
  mockRumors = rumors
  return render(inbox())
}

const BOTH = [
  rumor("r1", FRIEND, "see you at the market"),
  rumor("r2", STRANGER, "claim your free prize here"),
]

let groupServer: FakeGroupServer
const mockGetSigner = async () => ({
  ...(await signerOf(newPerson())()),
  getPublicKey: async () => ME,
})

describe("ChatInbox", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    mockGroupChatEnabled = false
    mockGroupServer = undefined
    mockFocused = false
    groupServer = new FakeGroupServer()
    groupServer.install()
    await AsyncStorage.clear()
  })
  afterEach(() => groupServer.uninstall())

  it("shows Support and conversations in one list, without requests", () => {
    const { getByTestId, getByText, queryByText } = renderInbox(BOTH)

    expect(within(getByTestId("inbox-support")).getByText("Flash Support")).toBeTruthy()
    expect(getByText(/see you at the market/)).toBeTruthy()
    expect(queryByText("Spammer")).toBeNull()
    expect(queryByText(/free prize/)).toBeNull()
  })

  describe("the pinned Flash Support row", () => {
    const fromSupport = rumor("s1", SUPPORT_CHAT_PUBKEY, "We have looked into it")

    it("opens the private conversation with Support", () => {
      const { getByTestId } = renderInbox(BOTH)

      fireEvent.press(getByTestId("inbox-support"))

      expect(mockNavigate).toHaveBeenCalledTimes(1)
      expect(mockNavigate).toHaveBeenCalledWith("Primary", {
        screen: "Chat",
        params: {
          screen: "messages",
          params: { groupId: SUPPORT_GROUP },
          initial: false,
        },
      })
    })

    it("comes first and says Pinned while the conversation is empty", () => {
      const { getByTestId, UNSAFE_getAllByProps } = renderInbox(BOTH)

      const support = getByTestId("inbox-support")
      expect(within(support).getByText("Pinned")).toBeTruthy()
      expect(within(support).queryByText(/ago|now/)).toBeNull()
      expect(within(support).queryByTestId("inbox-support-unread")).toBeNull()
      // Support's own picture, and the pin.
      expect(within(support).UNSAFE_getByType(Image).props.source).toBe(SupportPicture)
      expect(within(support).UNSAFE_getByProps({ name: "pin" })).toBeTruthy()
      const rows = UNSAFE_getAllByProps({ accessibilityRole: "button" })
        .map((row) => row.props.testID)
        .filter((id) => /^(inbox-support|conversation-)/.test(id ?? ""))
      expect(rows[0]).toBe("inbox-support")
    })

    it("shows the newest message, its time and the unread dot", async () => {
      mockFocused = true
      const { getByTestId } = renderInbox([fromSupport])
      await act(async () => undefined)

      const support = getByTestId("inbox-support")
      expect(within(support).getByText("Flash Support")).toBeTruthy()
      expect(within(support).getByText(/We have looked into it/)).toBeTruthy()
      expect(within(support).getByText(/^\d+m ago$/)).toBeTruthy()
      expect(within(support).queryByText("Pinned")).toBeNull()
      expect(within(support).getByTestId("inbox-support-unread")).toBeTruthy()
    })

    it("shows no unread dot once the conversation has been read", async () => {
      mockFocused = true
      await AsyncStorage.setItem(`lastSeen_${SUPPORT_GROUP}`, String(NOW))
      const { getByTestId } = renderInbox([fromSupport])
      await act(async () => undefined)

      const support = getByTestId("inbox-support")
      expect(within(support).getByText(/We have looked into it/)).toBeTruthy()
      expect(within(support).queryByTestId("inbox-support-unread")).toBeNull()
    })

    it("is the only place the conversation shows, and never a request", () => {
      // Support wrote first; the user has not answered and has not added it.
      const { queryByTestId, getAllByText } = renderInbox([
        rumor("r1", FRIEND, "see you at the market"),
        fromSupport,
      ])

      expect(getAllByText(/We have looked into it/)).toHaveLength(1)
      expect(queryByTestId(`conversation-${SUPPORT_GROUP}`)).toBeNull()
      expect(queryByTestId(`message-request-${SUPPORT_GROUP}`)).toBeNull()
      expect(queryByTestId("inbox-filter-requests")).toBeNull()
    })

    it("is left out of the request count", async () => {
      const { getByTestId, getByText, queryByTestId } = renderInbox([
        ...BOTH,
        fromSupport,
      ])

      expect(getByText("Requests · 1")).toBeTruthy()
      await act(async () => {
        fireEvent.press(getByTestId("inbox-filter-requests"))
      })
      expect(getByTestId(`message-request-${STRANGER_GROUP}`)).toBeTruthy()
      expect(queryByTestId(`message-request-${SUPPORT_GROUP}`)).toBeNull()
    })
  })

  describe("without group chat", () => {
    const cases: [string, boolean, boolean][] = [
      ["the flag off and no group server", false, false],
      ["the flag on but no group server", true, false],
      ["a group server but the flag off", false, true],
    ]
    cases.forEach(([name, enabled, hasServer]) => {
      it(`with ${name}, shows no room and connects to nothing`, async () => {
        mockFocused = true
        mockGroupChatEnabled = enabled
        mockGroupServer = hasServer ? groupServer.server : undefined

        const { queryByTestId } = renderInbox(BOTH)
        await settle()

        expect(queryByTestId("inbox-group")).toBeNull()
        expect(groupServer.sockets).toEqual([])
      })
    })

    it("leaves the chips out when All would be the only one", () => {
      const { queryByTestId } = renderInbox([rumor("r1", FRIEND, "hi")])

      expect(queryByTestId("inbox-filters")).toBeNull()
      expect(queryByTestId("inbox-filter-all")).toBeNull()
    })

    it("shows All and Requests when there is a request", () => {
      const { getByTestId } = renderInbox(BOTH)

      expect(getByTestId("inbox-filter-all")).toBeTruthy()
      expect(getByTestId("inbox-filter-requests")).toBeTruthy()
    })
  })

  describe("with group chat", () => {
    const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms))
    const roomKey = `lastSeen_room:wss://groups.example.com:${ME}`

    beforeEach(() => {
      jest.useFakeTimers({ now: NOW * 1000 })
      mockFocused = true
      mockGroupChatEnabled = true
      mockGroupServer = groupServer.server
    })
    afterEach(async () => {
      cleanup()
      await jest.advanceTimersByTimeAsync(60 * 1000)
      jest.useRealTimers()
    })

    it("shows the room after Support, without a chip, and opens it", async () => {
      const { getByTestId, queryByTestId, UNSAFE_getAllByProps } = renderInbox([
        rumor("r1", FRIEND, "hi"),
      ])
      expect(
        within(getByTestId("inbox-group")).getByText("News from the Flash team"),
      ).toBeTruthy()
      await pass(300)

      const buttons = UNSAFE_getAllByProps({ accessibilityRole: "button" })
      const ids = buttons.map((button) => button.props.testID)
      expect(ids.indexOf("inbox-group")).toBeGreaterThan(ids.indexOf("inbox-support"))
      expect(ids.indexOf("inbox-group")).toBeLessThan(
        ids.indexOf(`conversation-${[ME, FRIEND].sort().join(",")}`),
      )
      expect(queryByTestId("inbox-filters")).toBeNull()

      fireEvent.press(getByTestId("inbox-group"))
      expect(mockNavigate).toHaveBeenCalledWith("Nip29GroupChat")
    })

    it("shows the newest message, and a dot until it has been read", async () => {
      groupServer.message(groupServer.admin, "We are\nopen", NOW - 120)
      const { getByTestId, queryByTestId } = renderInbox(BOTH)
      await pass(300)

      const row = within(getByTestId("inbox-group"))
      expect(row.getByText("Flash Community")).toBeTruthy()
      expect(row.getByText(/^npub1\w+: We are open$/)).toBeTruthy()
      expect(row.getByText("2m ago")).toBeTruthy()
      expect(getByTestId("inbox-group-unread")).toBeTruthy()

      await act(async () => updateLastSeen(roomKey.slice("lastSeen_".length), NOW - 120))
      expect(queryByTestId("inbox-group-unread")).toBeNull()

      groupServer.message(groupServer.admin, "And closed", NOW)
      await pass(300)
      expect(getByTestId("inbox-group-unread")).toBeTruthy()
    })

    it("connects only while the inbox is in front", async () => {
      mockFocused = false
      const { getByTestId } = renderInbox(BOTH)
      await pass(300)

      expect(getByTestId("inbox-group")).toBeTruthy()
      expect(groupServer.sockets).toEqual([])
    })

    it("takes the room away, and hangs up, when group chat goes away", async () => {
      const { queryByTestId, getByText, rerender } = renderInbox(BOTH)
      await pass(300)
      expect(groupServer.socket.readyState).toBe(1)

      mockGroupChatEnabled = false
      rerender(inbox())
      await pass(30 * 1000)

      expect(queryByTestId("inbox-group")).toBeNull()
      expect(getByText(/see you at the market/)).toBeTruthy()
      expect(groupServer.socket.readyState).toBe(3)
    })
  })

  it("puts a stranger's message behind Requests, without picture or text", async () => {
    const { getByTestId, getByText, queryByText, UNSAFE_queryAllByType } =
      renderInbox(BOTH)

    const uris = () =>
      UNSAFE_queryAllByType(Image).map(
        (image) => (image.props.source as { uri?: string })?.uri,
      )
    expect(uris()).toContain("https://example.com/friend.png")
    expect(getByText("Requests · 1")).toBeTruthy()

    await act(async () => {
      fireEvent.press(getByTestId("inbox-filter-requests"))
    })

    expect(getByText("Spammer")).toBeTruthy()
    expect(queryByText(/free prize/)).toBeNull()
    expect(queryByText(/see you at the market/)).toBeNull()
    expect(uris()).not.toContain("https://example.com/spammer.png")

    fireEvent.press(getByText("Spammer"))
    expect(mockNavigate).toHaveBeenCalledWith("messages", { groupId: STRANGER_GROUP })
  })

  it("shows no Requests chip when there are none", () => {
    const { queryByTestId } = renderInbox([rumor("r1", FRIEND, "hi")])
    expect(queryByTestId("inbox-filter-requests")).toBeNull()
  })

  it("shows the start hint when there is nothing but Support", () => {
    const { getByTestId } = renderInbox([])
    expect(getByTestId("inbox-support")).toBeTruthy()
    expect(getByTestId("inbox-empty")).toBeTruthy()
  })

  it("search lists the user's contacts and opens a chat with one", async () => {
    const { getByTestId, queryByTestId } = renderInbox(BOTH)
    await act(async () => {
      fireEvent(getByTestId("inbox-search"), "focus")
    })
    expect(getByTestId(`inbox-contact-${FRIEND}`)).toBeTruthy()
    expect(getByTestId(`inbox-contact-${CONTACT}`)).toBeTruthy()

    await act(async () => {
      fireEvent.changeText(getByTestId("inbox-search"), "dana")
    })
    expect(queryByTestId(`inbox-contact-${FRIEND}`)).toBeNull()

    fireEvent.press(getByTestId(`inbox-contact-${CONTACT}`))
    expect(mockNavigate).toHaveBeenCalledWith("messages", {
      groupId: [ME, CONTACT].sort().join(","),
    })
  })

  it("lists people the account has paid under the contacts, and looks one up", async () => {
    mockPaidKeys = [
      "flash:ray",
      "lnurl:lnurl1opaque",
      "lnaddr:zoe@example.com",
      "flash:maya",
    ]
    const { getByTestId, queryByTestId, getByText } = renderInbox(BOTH)
    await act(async () => {
      fireEvent(getByTestId("inbox-search"), "focus")
    })
    expect(getByText("People you have paid")).toBeTruthy()
    expect(getByTestId("inbox-paid-maya")).toBeTruthy()
    // An outside address or a raw LNURL is not someone to look up on chat.
    expect(queryByTestId("inbox-paid-zoe@example.com")).toBeNull()
    expect(queryByTestId("inbox-paid-lnurl1opaque")).toBeNull()

    fireEvent.press(getByTestId("inbox-paid-ray"))
    expect(mockSearch).toHaveBeenCalledWith("ray")
    // Nothing opens until the lookup has an answer.
    expect(mockNavigate).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.changeText(getByTestId("inbox-search"), "may")
    })
    expect(queryByTestId("inbox-paid-ray")).toBeNull()
    expect(getByTestId("inbox-paid-maya")).toBeTruthy()
  })

  it("opens the chat in one tap once a paid-before person is found", async () => {
    mockPaidKeys = ["flash:ray"]
    const { getByTestId } = renderInbox(BOTH)
    await act(async () => {
      fireEvent(getByTestId("inbox-search"), "focus")
    })
    fireEvent.press(getByTestId("inbox-paid-ray"))
    await act(async () => {
      mockSearchBar.current.onTextChange?.("ray")
      mockSearchBar.current.onSearchStateChange?.("searching")
    })
    expect(mockNavigate).not.toHaveBeenCalled()
    await act(async () => {
      mockSearchBar.current.setSearchedUsers?.([
        { id: STRANGER, username: "ray", groupId: [ME, STRANGER].sort().join(",") },
      ])
      mockSearchBar.current.onSearchStateChange?.("found")
    })
    expect(mockNavigate).toHaveBeenCalledWith("messages", {
      groupId: [ME, STRANGER].sort().join(","),
    })
  })

  it("says a paid-before person is not on chat, and opens nothing", async () => {
    mockPaidKeys = ["flash:ray"]
    const { getByTestId, getByText } = renderInbox(BOTH)
    await act(async () => {
      fireEvent(getByTestId("inbox-search"), "focus")
    })
    fireEvent.press(getByTestId("inbox-paid-ray"))
    await act(async () => {
      mockSearchBar.current.onTextChange?.("ray")
      mockSearchBar.current.onSearchStateChange?.("none")
    })
    expect(getByText("ray is not on chat yet.")).toBeTruthy()
    // A later, typed search that finds someone must not open by itself.
    await act(async () => {
      mockSearchBar.current.setSearchedUsers?.([
        { id: STRANGER, username: "ray", groupId: [ME, STRANGER].sort().join(",") },
      ])
      mockSearchBar.current.onSearchStateChange?.("found")
    })
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("leaves room under the search list for the keyboard", async () => {
    const listeners: Record<string, (event: unknown) => void> = {}
    const spy = jest.spyOn(Keyboard, "addListener").mockImplementation(((
      name: string,
      handler: (event: unknown) => void,
    ) => {
      listeners[name] = handler
      return { remove: jest.fn() }
    }) as never)
    const { getByTestId } = renderInbox(BOTH)
    await act(async () => {
      fireEvent(getByTestId("inbox-search"), "focus")
    })
    await act(async () => {
      listeners.keyboardDidShow({ endCoordinates: { height: 310 } })
    })
    const padded = StyleSheet.flatten(
      getByTestId("inbox-search-list").props.contentContainerStyle,
    )
    expect(padded.paddingBottom).toBe(310)
    spy.mockRestore()
  })

  it("shows no paid-before heading when the account has paid nobody", async () => {
    mockPaidKeys = []
    const { getByTestId, queryByText } = renderInbox(BOTH)
    await act(async () => {
      fireEvent(getByTestId("inbox-search"), "focus")
    })
    expect(queryByText("People you have paid")).toBeNull()
  })

  it("asks for everyone's profile in one request and releases it", () => {
    const { unmount } = renderInbox(BOTH)
    expect(mockEnsure).toHaveBeenCalledTimes(1)
    const [key, filter] = mockEnsure.mock.calls[0]
    expect(filter.kinds).toEqual([0])
    expect(filter.authors.sort()).toEqual([FRIEND, STRANGER].sort())
    unmount()
    expect(mockRelease).toHaveBeenCalledWith(key)
  })

  it("opens the user's own profile from the header", () => {
    const { getByTestId } = renderInbox(BOTH)
    fireEvent.press(getByTestId("inbox-my-profile"))
    expect(mockNavigate).toHaveBeenCalledWith("contactDetails", { contactPubkey: ME })
  })
})
