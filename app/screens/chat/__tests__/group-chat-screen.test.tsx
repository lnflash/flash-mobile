/**
 * The group chat room's screen, on an in-memory server. While Remote Config's
 * groupChatEnabled is off, or the instance has no group server, the route
 * shows nothing, connects to nothing and leaves at once. With it, everyone
 * reads, staff post, and a refusal says what the user can do.
 */
import React from "react"
import AsyncStorage from "@react-native-async-storage/async-storage"
import NetInfo, { NetInfoState } from "@react-native-community/netinfo"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import Clipboard from "@react-native-clipboard/clipboard"
import { AppState, AppStateStatus, Image } from "react-native"
import { nip19 } from "nostr-tools"

import { SUPPORT_CHAT_PUBKEY } from "@app/config"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import theme from "@app/rne-theme/theme"
import type { Rumor } from "@app/utils/nostr"

import type { GroupServer } from "../GroupChat/constants"
import { GroupChatScreen } from "../GroupChat/GroupChatScreen"
import {
  FakeGroupServer,
  Person,
  newPerson,
  seconds,
  signerOf,
} from "./fake-group-server"

let server: FakeGroupServer
let mockMe: Person
let mockUserPublicKey: string | null
let mockGroupChatEnabled = true
let mockInstance = "Main"
const mockServers: Record<string, GroupServer> = {}
const mockProfiles = new Map<string, unknown>()
const mockOpenSupport = jest.fn()
const mockNavigate = jest.fn()
const mockToast = jest.fn()
const mockSendPrivately = jest.fn()
let mockRumors: Rumor[] = []

jest.mock("@app/config/feature-flags-context", () => ({
  useFeatureFlags: () => ({ groupChatEnabled: mockGroupChatEnabled }),
}))
jest.mock("../GroupChat/constants", () => ({
  groupServerFor: (enabled: boolean, instance: string) =>
    enabled ? mockServers[instance] : undefined,
}))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: mockInstance } } }),
}))
jest.mock("@app/hooks/use-open-support-chat", () => ({
  useOpenSupportChat: () => mockOpenSupport,
}))
jest.mock("@app/hooks/use-keyboard-padding", () => {
  const { View } = jest.requireActual("react-native")
  return { Animated: { View }, useKeyboardPaddingStyle: () => ({}) }
})
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: {
    ensureSubscription: jest.fn(),
    releaseSubscription: jest.fn(),
    getEvent: () => undefined,
  },
}))
jest.mock("@app/nostr/signer", () => ({ getSigner: () => signerOf(mockMe)() }))
jest.mock("@app/utils/nostr", () => ({
  ...jest.requireActual("@app/utils/nostr"),
  sendNip17Message: (...args: unknown[]) => mockSendPrivately(...args),
}))
jest.mock("@app/utils/toast", () => ({
  toastShow: ({ message }: { message: string }) => mockToast(message),
}))
jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("@react-native-clipboard/clipboard", () => ({ setString: jest.fn() }))
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: mockNavigate }),
}))
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock("../chatContext", () => ({
  useChatContext: () => ({
    userPublicKey: mockUserPublicKey,
    profileMap: mockProfiles,
    addEventToProfiles: jest.fn(),
  }),
  useChatMessages: () => ({
    setRumors: (change: (all: Rumor[]) => Rumor[]) => {
      mockRumors = change(mockRumors)
    },
  }),
  useProfileArrivals: () => 0,
}))

loadLocale("en")

const navigation = { canGoBack: jest.fn(() => true), goBack: jest.fn(), reset: jest.fn() }
const props = {
  route: {},
  navigation,
} as unknown as React.ComponentProps<typeof GroupChatScreen>
const screen = () => (
  <ThemeProvider theme={theme}>
    <GroupChatScreen {...props} />
  </ThemeProvider>
)
const setServer = (change: Partial<FakeGroupServer>) => Object.assign(server, change)
const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms))
const open = async () => {
  const view = render(screen())
  await pass(300)
  return view
}
type View = ReturnType<typeof render>
const longPress = async (view: View, text: string) => {
  fireEvent(view.getByText(text), "longPress", { nativeEvent: { pageX: 0, pageY: 0 } })
  await pass(0)
}
const choose = async (view: View, key: string) => {
  fireEvent.press(view.getByTestId(`group-menu-${key}`))
  await pass(300)
}
const menu = (view: View) =>
  view.queryAllByTestId(/^group-menu-/).map(({ props: { testID } }) => testID.slice(11))

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date("2027-01-10T12:00:00Z") })
  jest.clearAllMocks()
  await AsyncStorage.clear()
  server = new FakeGroupServer()
  server.install()
  mockServers.Main = server.server
  mockMe = newPerson()
  mockUserPublicKey = mockMe.pubkey
  mockGroupChatEnabled = true
  mockInstance = "Main"
  mockProfiles.clear()
  mockRumors = []
  navigation.canGoBack.mockReturnValue(true)
})
afterEach(async () => {
  cleanup()
  await jest.advanceTimersByTimeAsync(60 * 1000)
  server.uninstall()
  jest.useRealTimers()
})

describe("without group chat", () => {
  const cases: [string, () => void][] = [
    ["the flag off", () => (mockGroupChatEnabled = false)],
    ["an instance that has no group server", () => (mockInstance = "Staging")],
    ["no chat key", () => (mockUserPublicKey = null)],
  ]
  cases.forEach(([name, set]) => {
    it(`with ${name}, shows nothing, connects to nothing and goes back`, async () => {
      set()
      const { toJSON } = await open()

      expect(toJSON()).toBeNull()
      expect(server.sockets).toEqual([])
      expect(navigation.goBack).toHaveBeenCalledTimes(1)
    })
  })

  it("goes to the main screen when there is nothing to go back to", async () => {
    mockGroupChatEnabled = false
    navigation.canGoBack.mockReturnValue(false)
    await open()

    expect(navigation.goBack).not.toHaveBeenCalled()
    expect(navigation.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Primary" }],
    })
  })

  it("closes and hangs up when group chat goes away", async () => {
    const view = await open()
    expect(server.socket.readyState).toBe(1)

    mockGroupChatEnabled = false
    view.rerender(screen())
    await pass(0)

    expect(view.toJSON()).toBeNull()
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
    expect(server.socket.readyState).toBe(3)
  })
})

describe("for a customer", () => {
  it("shows the messages, and a way to Support in place of the message box", async () => {
    server.message(server.admin, "We are open on Monday")
    const view = await open()

    expect(view.getByText("Flash Community")).toBeTruthy()
    expect(view.getByText("We are open on Monday")).toBeTruthy()
    expect(view.queryByPlaceholderText("Message")).toBeNull()
    expect(
      within(view.getByTestId("group-read-only")).getByText(
        "Only the Flash team can post here.",
      ),
    ).toBeTruthy()
    fireEvent.press(view.getByTestId("group-message-support"))
    expect(mockOpenSupport).toHaveBeenCalledTimes(1)
  })

  it("marks the Flash team, and fetches no pictures of anyone else", async () => {
    const stranger = newPerson()
    mockProfiles.set(server.admin.pubkey, {
      name: "Dana",
      picture: "https://example.com/dana.png",
    })
    mockProfiles.set(stranger.pubkey, {
      name: "Flash team",
      picture: "https://example.com/tracker.png",
    })
    server.message(server.admin, "From us", seconds() - 5)
    server.message(stranger, "Not from us")
    const view = await open()

    // The badge once, beside Dana; the stranger's look-alike name has none.
    expect(view.getAllByText("Flash team")).toHaveLength(2)
    // eslint-disable-next-line camelcase
    const pictures = view
      .UNSAFE_queryAllByType(Image)
      .map(({ props: { source } }) => source)
    expect(pictures).toContainEqual({ uri: "https://example.com/dana.png" })
    expect(pictures).not.toContainEqual({ uri: "https://example.com/tracker.png" })
  })

  it("survives a profile whose name is not text", async () => {
    mockProfiles.set(server.admin.pubkey, { name: { first: "D" }, picture: 5 })
    server.message(server.admin, "Still here")
    const view = await open()

    expect(view.getByText("Still here")).toBeTruthy()
    expect(
      view.getByText(nip19.npubEncode(server.admin.pubkey).slice(0, 10)),
    ).toBeTruthy()
  })

  it("offers to copy, report and hide, and nothing of the staff's", async () => {
    server.message(server.admin, "Hello")
    const view = await open()
    await longPress(view, "Hello")
    expect(menu(view)).toEqual(["copy", "report", "hide", "cancel"])

    await choose(view, "copy")
    expect(Clipboard.setString).toHaveBeenCalledWith("Hello")
    expect(menu(view)).toEqual([])
  })

  it("hides a message, or a person, on this phone until asked to show them", async () => {
    const stranger = newPerson()
    server.message(server.admin, "Hello", seconds() - 5)
    server.message(stranger, "Buy my coin", seconds() - 4)
    server.message(stranger, "Buy it now", seconds() - 3)
    const view = await open()

    await longPress(view, "Hello")
    await choose(view, "hide")
    await longPress(view, "Buy my coin")
    await choose(view, "hide-person")
    server.message(stranger, "And again")
    await pass(300)
    expect(view.queryByText("Hello")).toBeNull()
    expect(view.queryByText(/Buy|again/)).toBeNull()
    expect(server.socket.sent("EVENT")).toEqual([])
    expect(
      JSON.parse(
        (await AsyncStorage.getItem(`groupChatHidden:${mockMe.pubkey}`)) ?? "null",
      ),
    ).toMatchObject({ messages: [expect.any(String)], people: [stranger.pubkey] })

    fireEvent.press(view.getByTestId("group-info-open"))
    fireEvent.press(view.getByTestId("group-show-hidden"))
    await pass(300)
    expect(view.getByText("Hello")).toBeTruthy()
    expect(view.getByText("And again")).toBeTruthy()
  })

  it("reaches past pages of hidden messages to older ones", async () => {
    const stranger = newPerson()
    server.message(server.admin, "The first news", seconds() - 1000)
    for (let n = 1; n <= 70; n += 1) {
      server.message(stranger, `spam ${n}`, seconds() - 500 + n)
    }
    await AsyncStorage.setItem(
      `groupChatHidden:${mockMe.pubkey}`,
      JSON.stringify({ messages: [], people: [stranger.pubkey] }),
    )
    const view = await open()
    await pass(1000)

    expect(view.getByText("The first news")).toBeTruthy()
    expect(view.queryByText(/spam/)).toBeNull()
    // Once there is nothing older, it stops asking.
    const asked = server.socket.sent("REQ").length
    await pass(1000)
    expect(server.socket.sent("REQ")).toHaveLength(asked)
  })

  it("reports a message to Flash Support in private, then hides it", async () => {
    const stranger = newPerson()
    const spam = server.message(stranger, "Send me your PIN")
    mockSendPrivately.mockResolvedValue({
      outputs: [{ acceptedRelays: ["wss://a"] }, { acceptedRelays: ["wss://a"] }],
    })
    const view = await open()
    await longPress(view, "Send me your PIN")
    await choose(view, "report")
    // Asked first: it leaves this phone.
    expect(view.getByText(/sent to Flash Support/)).toBeTruthy()
    expect(mockSendPrivately).not.toHaveBeenCalled()
    await choose(view, "confirm")

    const [recipients, text] = mockSendPrivately.mock.calls[0]
    expect(recipients).toEqual([mockMe.pubkey, SUPPORT_CHAT_PUBKEY])
    expect(text).toContain("Send me your PIN")
    expect(text).toContain(nip19.npubEncode(stranger.pubkey))
    expect(text).toContain(spam.id)
    expect(view.queryByText("Send me your PIN")).toBeNull()
    expect(mockToast).toHaveBeenCalledWith("Thank you. Flash Support has your report.")
    expect(server.socket.sent("EVENT")).toEqual([])
  })

  it("keeps the message in view when the report did not reach Support", async () => {
    server.message(newPerson(), "Send me your PIN")
    mockSendPrivately.mockImplementation(async (...args) => {
      const onCreated = args[6] as (rumor: Rumor) => void
      onCreated({
        id: "report",
        kind: 14,
        pubkey: mockMe.pubkey,
        // eslint-disable-next-line camelcase
        created_at: 1,
        content: "",
        tags: [],
      })
      return { outputs: [{ acceptedRelays: ["wss://a"] }, { acceptedRelays: [] }] }
    })
    const view = await open()
    await longPress(view, "Send me your PIN")
    await choose(view, "report")
    await choose(view, "confirm")

    expect(view.getByText("Send me your PIN")).toBeTruthy()
    expect(mockToast).toHaveBeenCalledWith("The report was not sent. Try again.")
    // The private chat shows it as not sent, with its own way to try again.
    expect(mockRumors).toHaveLength(1)
    expect(mockRumors[0]).toMatchObject({ id: "report" })
  })

  const refusals: [string, RegExp, string[]][] = [
    ["restricted: not-linked: x", /not linked/, ["settings", "retry"]],
    ["restricted: account-not-active: x", /not available/, ["support", "retry"]],
    ["blocked: banned: x", /You were removed/, ["support", "retry"]],
    ["restricted: too-many-sessions: x", /too many of your devices/, ["retry"]],
  ]
  refusals.forEach(([reason, text, actions]) => {
    it(`says why after "${reason}", and what to do`, async () => {
      setServer({ requestRefusal: reason })
      const view = await open()

      const notice = view.getByTestId("group-notice")
      expect(within(notice).getByText(text)).toBeTruthy()
      expect(
        within(notice)
          .queryAllByTestId(/^group-notice-/)
          .map(({ props: { testID } }) => testID.replace("group-notice-", "")),
      ).toEqual(actions)

      setServer({ requestRefusal: undefined })
      fireEvent.press(view.getByTestId("group-notice-retry"))
      await pass(300)
      expect(view.queryByTestId("group-notice")).toBeNull()
    })
  })

  it("says it cannot reach the room only after a second try", async () => {
    setServer({ down: true })
    const view = await open()
    expect(view.queryByTestId("group-notice")).toBeNull()
    expect(view.getByText("Connecting...")).toBeTruthy()

    await pass(5000)
    expect(view.getByText("Can't reach group chat. Trying again...")).toBeTruthy()
  })

  it("may post once the server says so", async () => {
    server.setRoom({ posting: "open", at: seconds() + 1 })
    const view = await open()
    expect(view.queryByTestId("group-read-only")).toBeNull()

    setServer({ publishRefusal: "restricted: new-account: this account cannot post yet" })
    fireEvent.changeText(view.getByPlaceholderText("Message"), "Hi all")
    fireEvent.press(view.getByLabelText("Send"))
    await pass(300)
    expect(mockToast).toHaveBeenCalledWith(
      "New accounts can read now and post after a few days.",
    )

    setServer({ publishRefusal: undefined })
    fireEvent.press(view.getByTestId("message-retry"))
    await pass(300)
    expect(view.queryByTestId("message-retry")).toBeNull()
    expect(view.getByText("Hi all")).toBeTruthy()
  })
})

describe("for staff", () => {
  beforeEach(() => {
    mockMe = server.moderator
    mockUserPublicKey = mockMe.pubkey
  })

  it("can post, answer, delete and remove people, after a question", async () => {
    const stranger = newPerson()
    server.message(stranger, "Buy my coin")
    const view = await open()
    expect(view.getByPlaceholderText("Message")).toBeTruthy()

    await longPress(view, "Buy my coin")
    expect(menu(view)).toEqual([
      "reply",
      "copy",
      "remove",
      "ban",
      "report",
      "hide",
      "hide-person",
      "cancel",
    ])
    await choose(view, "ban")
    expect(server.socket.sent("EVENT")).toEqual([])
    await choose(view, "confirm")
    expect(server.socket.sent("EVENT")[0][1]).toMatchObject({ kind: 9001 })
    expect(mockToast).toHaveBeenCalledWith("This person was removed from the group.")

    await longPress(view, "Buy my coin")
    await choose(view, "remove")
    await choose(view, "cancel")
    expect(view.getByText("Buy my coin")).toBeTruthy()
    await longPress(view, "Buy my coin")
    await choose(view, "remove")
    await choose(view, "confirm")
    expect(view.queryByText("Buy my coin")).toBeNull()
  })

  it("cannot delete an admin's message or remove staff", async () => {
    server.message(server.admin, "Rules of the room")
    const view = await open()
    await longPress(view, "Rules of the room")

    expect(menu(view)).toEqual(["reply", "copy", "report", "hide", "cancel"])
  })
})

describe("the phone", () => {
  it("comes back at once when the phone is on a network again", async () => {
    let tell: (state: NetInfoState) => void = () => undefined
    ;(NetInfo.addEventListener as jest.Mock).mockImplementationOnce((listener) => {
      tell = listener
      return jest.fn()
    })
    await open()
    setServer({ down: true })
    act(() => {
      tell({ type: "wifi", isConnected: true } as NetInfoState)
      tell({ type: "none", isConnected: false } as NetInfoState)
      server.socket.drop()
    })
    await pass(40 * 1000)
    const tries = server.sockets.length

    setServer({ down: false })
    act(() => tell({ type: "wifi", isConnected: true } as NetInfoState))
    await pass(300)
    expect(server.sockets).toHaveLength(tries + 1)
    expect(server.socket.readyState).toBe(1)
  })

  it("hangs up in the background and comes back in front", async () => {
    let tell: (state: AppStateStatus) => void = () => undefined
    jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
      tell = listener as typeof tell
      return { remove: jest.fn() } as unknown as ReturnType<
        typeof AppState.addEventListener
      >
    })
    await open()
    // A glance at the notifications on an iPhone.
    act(() => tell("inactive"))
    expect(server.socket.readyState).toBe(1)

    act(() => tell("background"))
    expect(server.socket.readyState).toBe(3)
    act(() => tell("active"))
    await pass(300)
    expect(server.sockets).toHaveLength(2)
    expect(server.socket.readyState).toBe(1)
  })
})
