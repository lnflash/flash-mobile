// A destination that is chosen, not typed, goes straight on to the amount
// screen: a paid-before contact, the keyboard's own Next key, or a Pay button
// elsewhere in the app. The first-payment warning still stops a stranger.
import React from "react"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"
import { nip19 } from "nostr-tools"

import SendBitcoinDestinationScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-destination-screen"
import {
  recipientKey,
  rememberRecipient,
} from "@app/screens/send-bitcoin-screen/known-recipients"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { ContextForScreen } from "../screens/helper"

loadLocale("en")

const ACCOUNT_ID = "account-1"
const STRANGER_NPUB = nip19.npubEncode("a".repeat(64))
let mockNpub = ""

jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useSendBitcoinDestinationQuery: () => ({
    data: {
      me: {
        id: "account-1",
        contacts: [],
        defaultAccount: { wallets: [{ id: "wallet-1" }] },
      },
      globals: { network: "mainnet" },
    },
  }),
  useRealtimePriceQuery: () => ({}),
  useAccountDefaultWalletLazyQuery: () => [jest.fn()],
  useLnUsdInvoiceAmountMutation: () => [jest.fn()],
  useNpubByUsernameLazyQuery: () => [
    async () => ({ data: { npubByUsername: { npub: mockNpub } } }),
  ],
}))
jest.mock("@app/screens/chat/chatContext", () => ({
  useNostrAccountSync: jest.fn(),
  useChatContext: () => ({ getContactPubkeys: () => [] }),
}))
jest.mock(
  "@app/screens/send-bitcoin-screen/payment-destination/resolve-username-to-lnurl",
  () => ({ maybeResolveManualUsernameToLnurl: async () => null }),
)
jest.mock("@app/screens/send-bitcoin-screen/payment-destination", () => ({
  parseDestination: async ({ rawInput }: { rawInput: string }) =>
    rawInput === "nobody"
      ? { valid: false, invalidReason: "UnknownDestination" }
      : {
          valid: true,
          destinationDirection: "Send",
          validDestination: { paymentType: "intraledger", handle: rawInput },
        },
}))

const navigate = jest.fn()
const replace = jest.fn()

const renderScreen = (username = "") =>
  render(
    <ContextForScreen>
      <SendBitcoinDestinationScreen
        route={{
          name: "sendBitcoinDestination",
          key: "sendBitcoinDestination",
          params: { payment: "", username },
        }}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        navigation={{ navigate, replace, addListener: () => () => {} } as any}
      />
    </ContextForScreen>,
  )

const wentToDetailsFor = (handle: string) =>
  expect(navigate).toHaveBeenCalledWith(
    "sendBitcoinDetails",
    expect.objectContaining({
      paymentDestination: expect.objectContaining({
        validDestination: expect.objectContaining({ handle }),
      }),
    }),
  )

beforeEach(async () => {
  navigate.mockClear()
  replace.mockClear()
  mockNpub = ""
  await rememberRecipient(
    ACCOUNT_ID,
    recipientKey({ paymentType: "intraledger", destination: "tanya" }, "flashapp.me"),
  )
})

describe("the Send screen goes on without a second press", () => {
  it("goes to the amount screen when a paid-before contact is tapped", async () => {
    const screen = renderScreen()

    fireEvent.press(await screen.findByTestId("paid-before-tanya"))

    await waitFor(() => wentToDetailsFor("tanya"))
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it("goes on from the keyboard's own key after a name is typed", async () => {
    const screen = renderScreen()
    const field = await screen.findByPlaceholderText(/./)

    fireEvent.changeText(field, "marcia")
    fireEvent(field, "submitEditing")

    await waitFor(() => wentToDetailsFor("marcia"))
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it("goes on from one press of Next after a name is typed", async () => {
    const screen = renderScreen()
    const field = await screen.findByPlaceholderText(/./)

    fireEvent.changeText(field, "marcia")
    fireEvent.press(screen.getByText("Next"))

    await waitFor(() => wentToDetailsFor("marcia"))
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it("swaps itself for the amount screen when another screen opens Send for someone by name, so Back returns there", async () => {
    renderScreen("tanya")

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    expect(replace).toHaveBeenCalledWith(
      "sendBitcoinDetails",
      expect.objectContaining({
        paymentDestination: expect.objectContaining({
          validDestination: expect.objectContaining({ handle: "tanya" }),
        }),
      }),
    )
    expect(navigate).not.toHaveBeenCalled()
  })

  it("still stops at the first-payment warning for someone never paid", async () => {
    mockNpub = STRANGER_NPUB
    const screen = renderScreen("stranger")

    await screen.findByText(/never sent money/i)
    expect(navigate).not.toHaveBeenCalled()
  })

  it("stays put when the name does not exist", async () => {
    const screen = renderScreen("nobody")

    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 50)
      })
    })
    expect(navigate).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue("nobody")).toBeTruthy()
  })

  it("is disarmed by the warning's Back, so a later valid entry waits for Next", async () => {
    mockNpub = STRANGER_NPUB
    const screen = renderScreen("stranger")
    await screen.findByText(/never sent money/i)

    fireEvent.press(screen.getByText("Back"))
    mockNpub = ""
    const field = await screen.findByPlaceholderText(/./)
    // What the paste button does: a fresh destination, then a check of it.
    fireEvent.changeText(field, "tanya")
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 50)
      })
    })
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.press(screen.getByText("Next"))
    await waitFor(() => wentToDetailsFor("tanya"))
  })

  it("does nothing on the keyboard's key while the field is empty", async () => {
    const screen = renderScreen()
    const field = await screen.findByPlaceholderText(/./)

    fireEvent(field, "submitEditing")
    await act(async () => {})

    expect(navigate).not.toHaveBeenCalled()
  })
})
