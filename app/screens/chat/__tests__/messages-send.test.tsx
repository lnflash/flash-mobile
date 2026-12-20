/**
 * The conversation screen: a message shows the moment it is written, marked
 * as sending; one that no relay took stays, marked failed, with a retry; the
 * header opens the person's profile and offers Pay through the normal send
 * flow.
 */
import React from "react"
import { Text, TouchableOpacity } from "react-native"
import { act, fireEvent, render } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import { Rumor, sendNip17Message } from "@app/utils/nostr"
import { MessagesScreen } from "../messages"

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  jest.requireActual("@app/i18n/i18n-util.sync").loadLocale("en")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("@app/utils/nostr/zap", () => ({ sendZap: jest.fn() }))
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
// The Breez wallet is behind sendZap's payInvoice, which sendZap's mock never
// calls.
jest.mock("@app/utils/breez-sdk/spark", () => ({
  breezSDKInitialized: true,
  payLightningBreez: jest.fn(),
}))
jest.mock("@app/graphql/generated", () => ({
  HomeAuthedDocument: {},
  useHomeAuthedQuery: () => ({ data: undefined }),
  useLnInvoicePaymentSendMutation: () => [jest.fn()],
}))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "flashapp.me" } },
  }),
}))
const mockNavigate = jest.fn()
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: mockNavigate }),
}))
jest.mock("react-native-safe-area-context", () => {
  const actual = jest.requireActual("react-native-safe-area-context")
  return {
    ...actual,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  }
})
let mockRumors: Rumor[] = []
const mockSetRumors = jest.fn((update: (prev: Rumor[]) => Rumor[]) => {
  mockRumors = update(mockRumors)
})
jest.mock("../chatContext", () => ({
  useChatContext: () => ({
    rumors: mockRumors,
    setRumors: mockSetRumors,
    reactions: new Map(),
    addOptimisticReaction: jest.fn(),
  }),
}))
// The recipient's profile, with the lightning address a zap pays.
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: {
    getEventStore: () => ({
      getLatest: (key: string) =>
        key === `0:${"b".repeat(64)}`
          ? { content: JSON.stringify({ name: "Bob", lud16: "bob@example.com" }) }
          : undefined,
      subscribe: () => () => undefined,
    }),
    ensureSubscription: jest.fn(),
  },
}))
jest.mock("@app/nostr/signer", () => ({ getSigner: jest.fn() }))
jest.mock("@app/utils/nostr", () => ({
  getGroupId: (pubkeys: string[]) => [...pubkeys].sort().join(","),
  sendNip17Message: jest.fn(),
  sendReaction: jest.fn(),
  withSendState: (rumor: object, state?: string) => {
    const { metadata: _dropped, ...bare } = rumor as { metadata?: unknown }
    if (!state) return bare
    return {
      ...bare,
      metadata: state === "failed" ? { errors: true } : { pending: true },
    }
  },
}))
jest.mock("../utils", () => ({ updateLastSeen: jest.fn() }))
jest.mock("@app/hooks/use-keyboard-padding", () => {
  const { View } = jest.requireActual("react-native")
  return { Animated: { View }, useKeyboardPaddingStyle: () => ({}) }
})
const mockBubbleProps: { onRetry?: () => void }[] = []
jest.mock("../components/MessageBubble", () => ({
  MessageBubble: (props: { onRetry?: () => void }) => {
    mockBubbleProps.push(props)
    return null
  },
}))
// The composer and the list are stood in for by two buttons: one sends
// "hello", one retries the first failed message the screen holds.
jest.mock("../components/MessageInput", () => ({
  MessageInput: ({ onSend }: { onSend: (text: string) => void }) => (
    <TouchableOpacity testID="send" onPress={() => onSend("hello")}>
      <Text>send</Text>
    </TouchableOpacity>
  ),
}))
jest.mock("@app/components/zaps/quick-zap-modal", () => ({ QuickZapModal: () => null }))

jest.setTimeout(30000)

const ME = "a".repeat(64)
const BOB = "b".repeat(64)
const GROUP = `${ME},${BOB}`

const mockSend = sendNip17Message as jest.MockedFunction<typeof sendNip17Message>

const rumor = (id: string): Rumor => ({
  id,
  kind: 14,
  pubkey: ME,
  // Nostr wire format.
  // eslint-disable-next-line camelcase
  created_at: 1000,
  content: "hello",
  tags: [["p", BOB]],
})

type SendResult = Awaited<ReturnType<typeof sendNip17Message>>
const sendResult = (id: string, accepted: boolean): SendResult => ({
  rumor: rumor(id),
  outputs: [{ acceptedRelays: accepted ? ["wss://r"] : [], rejectedRelays: [] }],
  relayDetails: [],
})

const renderChat = () =>
  render(
    <ThemeProvider theme={theme}>
      <MessagesScreen userPubkey={ME} groupId={GROUP} />
    </ThemeProvider>,
  )

beforeEach(() => {
  jest.clearAllMocks()
  mockRumors = []
})

describe("MessagesScreen sending", () => {
  it("shows the message as soon as it exists, before any relay answers", async () => {
    let finish: (result: SendResult) => void = () => {}
    mockSend.mockImplementation((...args) => {
      const onCreated = args[6]
      onCreated?.(rumor("m1"))
      return new Promise((resolve) => {
        finish = resolve
      })
    })
    const { getByTestId } = renderChat()
    await act(async () => {
      fireEvent.press(getByTestId("send"))
    })
    expect(mockRumors).toEqual([{ ...rumor("m1"), metadata: { pending: true } }])
    await act(async () => finish(sendResult("m1", true)))
    expect(mockRumors).toEqual([rumor("m1")])
  })

  it("keeps a message no relay took, once, marked failed", async () => {
    mockSend.mockImplementation(async (...args) => {
      args[6]?.(rumor("m1"))
      return sendResult("m1", false)
    })
    const { getByTestId } = renderChat()
    await act(async () => {
      fireEvent.press(getByTestId("send"))
    })
    expect(mockRumors).toHaveLength(1)
    expect((mockRumors[0] as Rumor & { metadata?: unknown }).metadata).toEqual({
      errors: true,
    })
  })
})

describe("MessagesScreen header", () => {
  it("opens the person's profile and offers Pay through the send flow", () => {
    const { getByTestId } = renderChat()
    fireEvent.press(getByTestId("chat-header-profile"))
    expect(mockNavigate).toHaveBeenCalledWith("contactDetails", { contactPubkey: BOB })
    fireEvent.press(getByTestId("chat-pay-button"))
    expect(mockNavigate).toHaveBeenCalledWith("sendBitcoinDestination", {
      username: "bob@example.com",
    })
  })

  it("retries a failed message under its own id, once per tap burst", async () => {
    mockSend.mockImplementation(async (...args) => {
      args[6]?.(rumor("m1"))
      return sendResult("m1", true)
    })
    const failed = { ...rumor("m1"), metadata: { errors: true } } as Rumor
    mockRumors = [failed]
    mockBubbleProps.length = 0
    renderChat()
    const onRetry = mockBubbleProps.at(-1)?.onRetry
    await act(async () => {
      onRetry?.()
      onRetry?.()
    })
    expect(mockSend).toHaveBeenCalledTimes(1)
    expect(mockSend.mock.calls[0][7]).toEqual(failed)
    expect(mockRumors).toEqual([rumor("m1")])
  })

  it("offers no Pay in a group conversation", () => {
    const { queryByTestId } = render(
      <ThemeProvider theme={theme}>
        <MessagesScreen userPubkey={ME} groupId={`${ME},${BOB},${"c".repeat(64)}`} />
      </ThemeProvider>,
    )
    expect(queryByTestId("chat-pay-button")).toBeNull()
  })
})
