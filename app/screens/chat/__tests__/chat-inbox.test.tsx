/**
 * The Chat tab's one list: Support pinned first, then direct messages. The
 * pinned row is the user's private conversation with Flash Support. A DM from
 * a stranger the user has not answered stays out of the main list and sits
 * behind the Requests chip; there it shows who and when, but not the sender's
 * picture or the message text. Search doubles as the contact list.
 *
 * The user's groups, the Groups chip and New group are there only while group
 * chat is available: Remote Config's groupChatEnabled is on and the build has
 * a group server address.
 */
/* eslint-disable camelcase -- nostr events' own field names, and the
   testing library's UNSAFE_ queries */
import React from "react"
import { Image, Keyboard, StyleSheet } from "react-native"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { act, fireEvent, render, within } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import { Event } from "nostr-tools"
import SupportPicture from "@app/assets/images/Flash-Mascot.png"
import { SUPPORT_CHAT_PUBKEY } from "@app/config"
import theme from "@app/rne-theme/theme"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { Rumor } from "@app/utils/nostr"

import { ChatInbox } from "../inbox/ChatInbox"

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const STRANGER = "c".repeat(64)
const CONTACT = "d".repeat(64)

const SUPPORT_GROUP = [ME, SUPPORT_CHAT_PUBKEY].sort().join(",")
const GROUP_RELAY = "wss://groups.example.com"

const mockNavigate = jest.fn()
const mockEnsure = jest.fn()
const mockRelease = jest.fn()
let mockRumors: Rumor[] = []
// Group chat is available when both of these say so.
let mockGroupChatEnabled = false
let mockGroupRelayUrl: string | undefined
// What the group relay has sent: the snapshots that list the user's groups.
let mockGroupEvents: Event[] = []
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
jest.mock("../GroupChat/constants", () =>
  Object.defineProperty(
    { ...jest.requireActual("../GroupChat/constants") },
    "GROUP_RELAY_URL",
    { get: () => mockGroupRelayUrl },
  ),
)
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
      getAllCanonical: () => mockGroupEvents,
      subscribe: () => () => undefined,
    }),
  },
}))
const mockCreateGroupModal = jest.fn()
jest.mock("../GroupChat/CreateGroupModal", () => ({
  CreateGroupModal: (props: { visible: boolean; relayUrls: string[] }) => {
    const { Text } = jest.requireActual("react-native")
    mockCreateGroupModal(props)
    return props.visible ? <Text>create-group-modal</Text> : null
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

// What a group relay sends for a user who is in one group, "Market crew".
const relaySnapshot = (kind: number, tags: string[][]): Event => ({
  id: `snapshot-${kind}`,
  kind,
  pubkey: "f".repeat(64),
  created_at: NOW,
  content: "",
  sig: "",
  tags: [["d", "team"], ...tags],
})
const MY_GROUP = [
  relaySnapshot(39001, [["p", ME, "king"]]),
  relaySnapshot(39002, [["p", ME]]),
  relaySnapshot(39000, [["name", "Market crew"]]),
]

const groupKeys = () =>
  mockEnsure.mock.calls
    .map(([key]) => String(key))
    .filter((key) => key.startsWith("nip29:"))

describe("ChatInbox", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    mockGroupChatEnabled = false
    mockGroupRelayUrl = undefined
    mockGroupEvents = []
    mockFocused = false
    await AsyncStorage.clear()
  })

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

  describe("while group chat is unavailable", () => {
    const cases: [string, boolean, string | undefined][] = [
      ["the flag off and no group server", false, undefined],
      ["the flag on but no group server", true, undefined],
      ["a group server but the flag off", false, GROUP_RELAY],
      [
        "the flag on but an address that is not wss://",
        true,
        "https://groups.example.com",
      ],
    ]
    cases.forEach(([name, enabled, relayUrl]) => {
      it(`with ${name}, shows and asks for nothing of groups`, () => {
        mockGroupChatEnabled = enabled
        mockGroupRelayUrl = relayUrl
        mockGroupEvents = MY_GROUP

        const { queryByTestId, queryByText } = renderInbox(BOTH)

        expect(queryByTestId("inbox-group-team")).toBeNull()
        expect(queryByTestId("inbox-filter-groups")).toBeNull()
        expect(queryByText("New group")).toBeNull()
        expect(mockCreateGroupModal).not.toHaveBeenCalled()
        expect(groupKeys()).toEqual([])
      })
    })

    it("leaves the chips out when All would be the only one", () => {
      const { queryByTestId } = renderInbox([rumor("r1", FRIEND, "hi")])

      expect(queryByTestId("inbox-filters")).toBeNull()
      expect(queryByTestId("inbox-filter-all")).toBeNull()
    })

    it("shows All and Requests when there is a request", () => {
      const { getByTestId, queryByTestId } = renderInbox(BOTH)

      expect(getByTestId("inbox-filter-all")).toBeTruthy()
      expect(getByTestId("inbox-filter-requests")).toBeTruthy()
      expect(queryByTestId("inbox-filter-groups")).toBeNull()
    })
  })

  describe("while group chat is available", () => {
    beforeEach(() => {
      mockGroupChatEnabled = true
      mockGroupRelayUrl = GROUP_RELAY
      mockGroupEvents = MY_GROUP
    })

    it("lists the user's groups after Support, from the build's group server", () => {
      const { getByTestId } = renderInbox(BOTH)

      expect(getByTestId("inbox-support")).toBeTruthy()
      expect(
        within(getByTestId("inbox-group-team")).getByText("Market crew"),
      ).toBeTruthy()
      expect(groupKeys()).toEqual([
        "nip29:my_admin_groups:" + ME,
        "nip29:my_member_groups:" + ME,
        "nip29:list_meta:team",
      ])
      mockEnsure.mock.calls
        .filter(([key]) => String(key).startsWith("nip29:"))
        .forEach((call) => expect(call[4]).toEqual([GROUP_RELAY]))

      fireEvent.press(getByTestId("inbox-group-team"))
      expect(mockNavigate).toHaveBeenCalledWith("Nip29GroupChat", { groupId: "team" })
    })

    it("narrows to groups and offers New group there", async () => {
      const { getByTestId, getByText, queryByText, queryByTestId } = renderInbox(BOTH)
      await act(async () => {
        fireEvent.press(getByTestId("inbox-filter-groups"))
      })
      expect(getByTestId("inbox-group-team")).toBeTruthy()
      expect(queryByTestId("inbox-support")).toBeNull()
      expect(queryByText(/see you at the market/)).toBeNull()

      await act(async () => {
        fireEvent.press(getByText("New group"))
      })
      expect(getByText("create-group-modal")).toBeTruthy()
      expect(mockCreateGroupModal).toHaveBeenLastCalledWith(
        expect.objectContaining({ relayUrls: [GROUP_RELAY] }),
      )
    })

    it("falls back to All, and stops asking, when group chat goes away", async () => {
      const { getByTestId, getByText, queryByTestId, queryByText, rerender } =
        renderInbox(BOTH)
      await act(async () => {
        fireEvent.press(getByTestId("inbox-filter-groups"))
      })
      expect(queryByText(/see you at the market/)).toBeNull()

      mockGroupChatEnabled = false
      await act(async () => {
        rerender(inbox())
      })

      expect(getByTestId("inbox-support")).toBeTruthy()
      expect(getByText(/see you at the market/)).toBeTruthy()
      expect(queryByTestId("inbox-group-team")).toBeNull()
      expect(queryByTestId("inbox-filter-groups")).toBeNull()
      expect(queryByText("New group")).toBeNull()
      expect(getByTestId("inbox-filter-all").props.accessibilityState).toEqual({
        selected: true,
      })
      // Every group subscription that was made has been given back.
      expect(mockRelease.mock.calls.map(([key]) => key)).toEqual(
        expect.arrayContaining(groupKeys()),
      )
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
