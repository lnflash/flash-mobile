// A username is looked up as typing stops, so Next finds the answer in hand.
import React from "react"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"

import SendBitcoinDestinationScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-destination-screen"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { ContextForScreen } from "../screens/helper"

loadLocale("en")

const mockNpub = ""
const mockWalletLookup = jest.fn(async () => ({
  data: { accountDefaultWallet: { id: "w", walletCurrency: "USD" } },
}))
const mockNpubLookup = jest.fn(async () => ({
  data: { npubByUsername: { npub: mockNpub } },
}))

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
  useAccountDefaultWalletLazyQuery: () => [mockWalletLookup],
  useLnUsdInvoiceAmountMutation: () => [jest.fn()],
  useNpubByUsernameLazyQuery: () => [mockNpubLookup],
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

const renderScreen = () =>
  render(
    <ContextForScreen>
      <SendBitcoinDestinationScreen
        route={{
          name: "sendBitcoinDestination",
          key: "sendBitcoinDestination",
          params: { payment: "", username: "" },
        }}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        navigation={{ navigate, replace: jest.fn(), addListener: () => () => {} } as any}
      />
    </ContextForScreen>,
  )

describe("looking the person up while typing", () => {
  beforeEach(() => {
    mockWalletLookup.mockClear()
    mockNpubLookup.mockClear()
  })

  it("asks for the typed username once typing has stopped, before Next is pressed", async () => {
    const screen = renderScreen()
    const field = await screen.findByPlaceholderText(/./)

    fireEvent.changeText(field, "marcia")
    expect(mockWalletLookup).not.toHaveBeenCalled()

    await waitFor(() =>
      expect(mockWalletLookup).toHaveBeenCalledWith({
        variables: { username: "marcia" },
      }),
    )
    await waitFor(() =>
      expect(mockNpubLookup).toHaveBeenCalledWith({ variables: { username: "marcia" } }),
    )
    expect(mockWalletLookup).toHaveBeenCalledTimes(1)
  })

  it("does not look up something that is not a username", async () => {
    const screen = renderScreen()
    const field = await screen.findByPlaceholderText(/./)

    fireEvent.changeText(field, "ab")
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 600)
      })
    })

    expect(mockWalletLookup).not.toHaveBeenCalled()
  })
})
