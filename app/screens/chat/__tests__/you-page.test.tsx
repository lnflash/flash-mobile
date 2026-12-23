/**
 * The profile screen. Opened on the user's own key it is the "You" page:
 * New post, Edit profile and Chat settings in one place. Opened on anyone
 * else it is their profile, with Pay only when they have an address to pay.
 */
import React from "react"
import { fireEvent, render } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import ContactDetailsScreen from "../contactDetailsScreen"

const ME = "a".repeat(64)
const BOB = "b".repeat(64)
const CAROL = "c".repeat(64)

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  jest.requireActual("@app/i18n/i18n-util.sync").loadLocale("en")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
jest.mock("@app/graphql/generated", () => ({
  useBusinessMapMarkersQuery: () => ({ data: undefined }),
}))
jest.mock("../../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock("@app/components/nostr-feed/FeedItem", () => ({ FeedItem: () => null }))
jest.mock("@app/components/explainer-video", () => ({ ExplainerVideo: () => null }))
jest.mock("@app/assets/icons/chat.svg", () => "ChatIcon")
jest.mock("@app/assets/icons/arrow-up.svg", () => "ArrowUp")
jest.mock("@app/nostr/signer", () => ({ getSigner: jest.fn() }))
jest.mock("@app/utils/nostr", () => ({ removeFromContactList: jest.fn() }))
jest.mock("@app/utils/storage", () => ({ saveJson: jest.fn() }))
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: {
    getAllEvents: () => [],
    ensureSubscription: jest.fn(),
    releaseSubscription: jest.fn(),
  },
}))

const mockNavigate = jest.fn()
const mockSetOptions = jest.fn()
let mockViewed = ME
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    setOptions: mockSetOptions,
    goBack: jest.fn(),
    replace: jest.fn(),
    getState: () => ({ routes: [] }),
  }),
  useRoute: () => ({ params: { contactPubkey: mockViewed } }),
  useFocusEffect: () => undefined,
}))
jest.mock("../chatContext", () => ({
  useProfileArrivals: () => 0,
  useNostrAccountSync: jest.fn(),
  useChatContext: () => ({
    profileMap: new Map<string, object>([
      ["a".repeat(64), { name: "Maya" }],
      ["b".repeat(64), { name: "Bob", lud16: "bob@example.com" }],
      ["c".repeat(64), { lud16: "not an address" }],
    ]),
    contactsEvent: undefined,
    setContactsEvent: jest.fn(),
    userPublicKey: "a".repeat(64),
  }),
}))

const show = (pubkey: string) => {
  mockViewed = pubkey
  return render(
    <ThemeProvider theme={theme}>
      <ContactDetailsScreen />
    </ThemeProvider>,
  )
}

describe("profile screen", () => {
  beforeEach(() => jest.clearAllMocks())

  it("is the You page on the user's own key", () => {
    const screen = show(ME)
    expect(mockSetOptions).toHaveBeenCalledWith({ title: "You" })
    expect(screen.getByText("Maya")).toBeTruthy()

    fireEvent.press(screen.getByTestId("you-new-post"))
    expect(mockNavigate).toHaveBeenCalledWith("makeNostrPost")
    fireEvent.press(screen.getByTestId("you-edit-profile"))
    expect(mockNavigate).toHaveBeenCalledWith("EditNostrProfile")
    fireEvent.press(screen.getByTestId("you-chat-settings"))
    expect(mockNavigate).toHaveBeenCalledWith("NostrSettingsScreen")

    // Nothing to message or pay on your own page.
    expect(screen.queryByLabelText("Message")).toBeNull()
    expect(screen.queryByTestId("profile-pay")).toBeNull()
  })

  it("is a profile, with Pay, on someone who has a lightning address", () => {
    const screen = show(BOB)
    expect(mockSetOptions).toHaveBeenCalledWith({ title: "Profile" })
    expect(screen.queryByTestId("you-new-post")).toBeNull()

    fireEvent.press(screen.getByTestId("profile-pay"))
    expect(mockNavigate).toHaveBeenCalledWith("sendBitcoinDestination", {
      username: "bob@example.com",
    })
  })

  it("offers no Pay, and shows the key, for someone with no name or address", () => {
    const screen = show(CAROL)
    expect(screen.queryByTestId("profile-pay")).toBeNull()
    expect(screen.queryByText("Nostr User")).toBeNull()
    expect(screen.getByLabelText("Message")).toBeTruthy()
  })
})
