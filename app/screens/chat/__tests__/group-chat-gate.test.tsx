/**
 * Group chat is available only while Remote Config's groupChatEnabled is on
 * and the build has a group server address. Otherwise the group route shows
 * nothing and leaves at once, and nothing subscribes to a group.
 */
import React from "react"
import { Text } from "react-native"
import { act, render } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"

import { NostrGroupChatProvider } from "../GroupChat/GroupChatProvider"
import { SupportGroupChatScreen } from "../GroupChat/SupportGroupChat"
import { useNip29GroupMetadata } from "../GroupChat/useNip29Groups"

const GROUP_RELAY = "wss://groups.example.com"

let mockGroupChatEnabled = false
let mockGroupRelayUrl: string | undefined
const mockEnsure = jest.fn()
const mockRelease = jest.fn()
const mockPublish = jest.fn()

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
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: {
    ensureSubscription: (...args: unknown[]) => mockEnsure(...args),
    releaseSubscription: (...args: unknown[]) => mockRelease(...args),
    getEventStore: () => ({
      getAllCanonical: () => [],
      getLatest: () => undefined,
      subscribe: () => () => undefined,
    }),
  },
}))
jest.mock("@app/utils/nostr/pool", () => ({
  pool: { publish: (...args: unknown[]) => mockPublish(...args) },
}))
jest.mock("@app/nostr/signer", () => ({ getSigner: jest.fn() }))
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  jest.requireActual("@app/i18n/i18n-util.sync").loadLocale("en")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: jest.fn() }),
}))
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
jest.mock("../chatContext", () => ({
  useChatContext: () => ({ userPublicKey: "a".repeat(64) }),
}))
jest.mock("@app/hooks/use-keyboard-padding", () => {
  const { View } = jest.requireActual("react-native")
  return { Animated: { View }, useKeyboardPaddingStyle: () => ({}) }
})
// The screen under the gate is stood in for by one line of text.
jest.mock("../../../components/screen", () => ({
  Screen: () => {
    const { Text: Line } = jest.requireActual("react-native")
    return <Line>group-chat-screen</Line>
  },
}))
jest.mock("../components/MessageBubble", () => ({ MessageBubble: () => null }))
jest.mock("../components/MessageInput", () => ({ MessageInput: () => null }))
jest.mock("../GroupChat/GroupInfoModal", () => ({ GroupInfoModal: () => null }))

const GROUP_KEYS = [
  "nip29:messages:team",
  "nip29:group_metadata:team",
  "nip29:membership:team",
  "nip29:admins:team",
  "nip29:deletions:team",
]

const navigation = { canGoBack: jest.fn(() => true), goBack: jest.fn(), reset: jest.fn() }
const props = {
  route: { params: { groupId: "team" } },
  navigation,
} as unknown as React.ComponentProps<typeof SupportGroupChatScreen>
const screen = () => (
  <ThemeProvider theme={theme}>
    <SupportGroupChatScreen {...props} />
  </ThemeProvider>
)

beforeEach(() => {
  jest.clearAllMocks()
  mockGroupChatEnabled = false
  mockGroupRelayUrl = undefined
  navigation.canGoBack.mockReturnValue(true)
})

describe("the group chat route", () => {
  const cases: [string, boolean, string | undefined][] = [
    ["the flag off and no group server", false, undefined],
    ["the flag on but no group server", true, undefined],
    ["a group server but the flag off", false, GROUP_RELAY],
  ]
  cases.forEach(([name, enabled, relayUrl]) => {
    it(`with ${name}, shows nothing, subscribes to nothing and goes back`, () => {
      mockGroupChatEnabled = enabled
      mockGroupRelayUrl = relayUrl

      const { toJSON } = render(screen())

      expect(toJSON()).toBeNull()
      expect(mockEnsure).not.toHaveBeenCalled()
      expect(mockPublish).not.toHaveBeenCalled()
      expect(navigation.goBack).toHaveBeenCalledTimes(1)
    })
  })

  it("goes to the main screen when there is nothing to go back to", () => {
    navigation.canGoBack.mockReturnValue(false)

    render(screen())

    expect(navigation.goBack).not.toHaveBeenCalled()
    expect(navigation.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Primary" }],
    })
  })

  it("opens the group on the build's group server while available", () => {
    mockGroupChatEnabled = true
    mockGroupRelayUrl = GROUP_RELAY

    const { getByText } = render(screen())

    expect(getByText("group-chat-screen")).toBeTruthy()
    expect(navigation.goBack).not.toHaveBeenCalled()
    expect(mockEnsure.mock.calls.map(([key]) => key)).toEqual(GROUP_KEYS)
    mockEnsure.mock.calls.forEach((call) => expect(call[4]).toEqual([GROUP_RELAY]))
  })

  it("closes, and gives its subscriptions back, when group chat goes away", async () => {
    mockGroupChatEnabled = true
    mockGroupRelayUrl = GROUP_RELAY
    const { toJSON, rerender } = render(screen())

    mockGroupChatEnabled = false
    await act(async () => {
      rerender(screen())
    })

    expect(toJSON()).toBeNull()
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
    expect(mockRelease.mock.calls.map(([key]) => key).sort()).toEqual(
      [...GROUP_KEYS].sort(),
    )
  })
})

describe("the group hooks, given no relays", () => {
  it("NostrGroupChatProvider subscribes to nothing", () => {
    const { getByText } = render(
      <NostrGroupChatProvider groupId="team" relayUrls={[]}>
        <Text>inside</Text>
      </NostrGroupChatProvider>,
    )

    expect(getByText("inside")).toBeTruthy()
    expect(mockEnsure).not.toHaveBeenCalled()
  })

  it("useNip29GroupMetadata subscribes to nothing, and to its relays when given some", () => {
    const Metadata = ({ relayUrls }: { relayUrls: string[] }) => {
      useNip29GroupMetadata("team", relayUrls)
      return null
    }

    const { rerender, unmount } = render(<Metadata relayUrls={[]} />)
    expect(mockEnsure).not.toHaveBeenCalled()

    rerender(<Metadata relayUrls={[GROUP_RELAY]} />)
    expect(mockEnsure).toHaveBeenCalledTimes(1)
    expect(mockEnsure.mock.calls[0][0]).toBe("nip29:list_meta:team")
    expect(mockEnsure.mock.calls[0][4]).toEqual([GROUP_RELAY])

    unmount()
    expect(mockRelease).toHaveBeenCalledWith("nip29:list_meta:team")
  })
})
