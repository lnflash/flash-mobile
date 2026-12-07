/**
 * The chat tab's direct messages: a DM from a stranger the user has not
 * answered stays out of the main list and sits behind a collapsed "Message
 * requests" row with its count. Expanded, a request shows who and when, but
 * not the sender's picture or the message text.
 */
/* eslint-disable camelcase -- nostr events' own field names, and the
   testing library's UNSAFE_ queries */
import React from "react"
import { Image, Text } from "react-native"
import { act, fireEvent, render, within } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { convertRumorsToGroups, Rumor } from "@app/utils/nostr"

import { MessagesSection } from "../messagesSection"

const ME = "a".repeat(64)
const FRIEND = "b".repeat(64)
const STRANGER = "c".repeat(64)

const mockNavigate = jest.fn()
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: jest.fn(),
}))
jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: { ensureSubscription: jest.fn() },
}))
jest.mock("../chatContext", () => ({
  useChatContext: () => ({
    userPublicKey: "a".repeat(64),
    contactsEvent: {
      id: "contacts",
      kind: 3,
      pubkey: "a".repeat(64),
      created_at: 1,
      content: "",
      sig: "",
      tags: [["p", "b".repeat(64)]],
    },
    profileMap: new Map([
      ["b".repeat(64), { name: "Friend", picture: "https://example.com/friend.png" }],
      ["c".repeat(64), { name: "Spammer", picture: "https://example.com/spammer.png" }],
    ]),
    addEventToProfiles: jest.fn(),
  }),
}))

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

const FRIEND_GROUP = [ME, FRIEND].sort().join(",")
const STRANGER_GROUP = [ME, STRANGER].sort().join(",")

const BOTH = [
  rumor("r1", FRIEND, "see you at the market"),
  rumor("r2", STRANGER, "claim your free prize here"),
]

const renderSection = (rumors: Rumor[] = BOTH) => {
  const groups = convertRumorsToGroups(rumors)
  return render(
    <ThemeProvider theme={theme}>
      <MessagesSection
        groups={groups}
        groupIds={[STRANGER_GROUP, FRIEND_GROUP].filter((id) => groups.has(id))}
        emptyComponent={<Text>empty</Text>}
      />
    </ThemeProvider>,
  )
}

describe("MessagesSection", () => {
  beforeEach(() => jest.clearAllMocks())

  it("shows a Messages heading and only conversations in the main list", () => {
    const { getByText, getByTestId, queryByTestId, queryByText } = renderSection()

    expect(getByText("Messages")).toBeTruthy()
    expect(getByTestId(`conversation-${FRIEND_GROUP}`)).toBeTruthy()
    expect(getByText(/see you at the market/)).toBeTruthy()

    expect(queryByTestId(`conversation-${STRANGER_GROUP}`)).toBeNull()
    expect(queryByTestId(`message-request-${STRANGER_GROUP}`)).toBeNull()
    expect(queryByText("Spammer")).toBeNull()
    expect(queryByText(/free prize/)).toBeNull()
  })

  it("shows a collapsed Message requests row with the count", () => {
    const { getByTestId, queryByTestId } = renderSection()

    const toggle = getByTestId("message-requests-toggle")
    expect(within(toggle).getByText("Message requests")).toBeTruthy()
    expect(within(toggle).getByTestId("message-requests-count").props.children).toBe(1)
    expect(toggle.props.accessibilityState).toEqual({ expanded: false })
    // Collapsed: the request row itself is not rendered.
    expect(queryByTestId(`message-request-${STRANGER_GROUP}`)).toBeNull()
  })

  it("expands to show a request without its picture or message text", async () => {
    const { getByTestId, queryByText, UNSAFE_queryAllByType } = renderSection()

    await act(async () => {
      fireEvent.press(getByTestId("message-requests-toggle"))
    })

    const row = getByTestId(`message-request-${STRANGER_GROUP}`)
    expect(within(row).getByText("Spammer")).toBeTruthy()
    expect(within(row).getByText("2m ago")).toBeTruthy()
    expect(within(row).getByTestId("message-request-avatar")).toBeTruthy()
    expect(queryByText(/free prize/)).toBeNull()
    // The conversation row does load its sender's picture; the request row
    // does not.
    const imageUris = UNSAFE_queryAllByType(Image).map(
      (image) => (image.props.source as { uri?: string })?.uri,
    )
    expect(imageUris).toContain("https://example.com/friend.png")
    expect(imageUris).not.toContain("https://example.com/spammer.png")

    // Opening a request goes to the same messages screen as a conversation.
    fireEvent.press(row)
    expect(mockNavigate).toHaveBeenCalledWith("messages", { groupId: STRANGER_GROUP })

    // A second tap folds the requests away again.
    await act(async () => {
      fireEvent.press(getByTestId("message-requests-toggle"))
    })
    expect(queryByText("Spammer")).toBeNull()
  })

  it("shows the empty state only when there is neither a conversation nor a request", () => {
    const onlyRequest = renderSection([
      rumor("r2", STRANGER, "claim your free prize here"),
    ])
    expect(onlyRequest.queryByText("empty")).toBeNull()
    expect(onlyRequest.getByTestId("message-requests-toggle")).toBeTruthy()
    onlyRequest.unmount()

    const nothing = renderSection([])
    expect(nothing.getByText("empty")).toBeTruthy()
    expect(nothing.queryByTestId("message-requests-toggle")).toBeNull()
  })
})
