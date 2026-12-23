/**
 * The Chat tab's one list: Support pinned first, the user's groups, then
 * direct messages. A DM from a stranger the user has not answered stays out
 * of the main list and sits behind the Requests chip; there it shows who and
 * when, but not the sender's picture or the message text. Search doubles as
 * the contact list.
 */
/* eslint-disable camelcase -- nostr events' own field names, and the
   testing library's UNSAFE_ queries */
import React from "react"
import { Image, Keyboard, StyleSheet } from "react-native"
import { act, fireEvent, render, within } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { Rumor } from "@app/utils/nostr"

import { ChatInbox } from "../inbox/ChatInbox"

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const STRANGER = "c".repeat(64)
const CONTACT = "d".repeat(64)

const mockNavigate = jest.fn()
const mockEnsure = jest.fn()
const mockRelease = jest.fn()
let mockRumors: Rumor[] = []

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: jest.fn(),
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
  },
}))
jest.mock("../GroupChat/useNip29Groups", () => ({
  useNip29GroupMetadata: () => ({ name: "Flash Support", about: "Ask us anything" }),
  useNip29Groups: () => [{ groupId: "team", name: "Market crew", isAdmin: true }],
}))
jest.mock("../GroupChat/CreateGroupModal", () => ({
  CreateGroupModal: ({ visible }: { visible: boolean }) => {
    const { Text } = jest.requireActual("react-native")
    return visible ? <Text>create-group-modal</Text> : null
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

const renderInbox = (rumors: Rumor[]) => {
  mockRumors = rumors
  return render(
    <ThemeProvider theme={theme}>
      <ChatInbox />
    </ThemeProvider>,
  )
}

const BOTH = [
  rumor("r1", FRIEND, "see you at the market"),
  rumor("r2", STRANGER, "claim your free prize here"),
]

describe("ChatInbox", () => {
  beforeEach(() => jest.clearAllMocks())

  it("shows Support, groups and conversations in one list, without requests", () => {
    const { getByTestId, getByText, queryByText } = renderInbox(BOTH)

    expect(within(getByTestId("inbox-support")).getByText("Flash Support")).toBeTruthy()
    expect(within(getByTestId("inbox-group-team")).getByText("Market crew")).toBeTruthy()
    expect(getByText(/see you at the market/)).toBeTruthy()
    expect(queryByText("Spammer")).toBeNull()
    expect(queryByText(/free prize/)).toBeNull()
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

  it("narrows to groups and offers New group there", async () => {
    const { getByTestId, getByText, queryByText } = renderInbox(BOTH)
    await act(async () => {
      fireEvent.press(getByTestId("inbox-filter-groups"))
    })
    expect(getByTestId("inbox-support")).toBeTruthy()
    expect(getByTestId("inbox-group-team")).toBeTruthy()
    expect(queryByText(/see you at the market/)).toBeNull()

    await act(async () => {
      fireEvent.press(getByText("New group"))
    })
    expect(getByText("create-group-modal")).toBeTruthy()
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
