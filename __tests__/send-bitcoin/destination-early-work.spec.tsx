// What the destination screen asks for before it is needed, and what it no
// longer waits for.
import React from "react"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"

import SendBitcoinDestinationScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-destination-screen"
import {
  recipientKey,
  rememberRecipient,
} from "@app/screens/send-bitcoin-screen/known-recipients"
import baseTranslation from "@app/i18n/en"
import type { Translation } from "@app/i18n/i18n-types"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { ContextForScreen } from "../screens/helper"

loadLocale("en")
const en = baseTranslation as Translation

const mockQuote = jest.fn(async () => ({
  data: { lnUsdInvoiceFeeProbe: { errors: [], invoiceAmount: 1701, amount: 1 } },
}))
const mockWalletLookup = jest.fn(async () => ({
  data: { accountDefaultWallet: { id: "w", walletCurrency: "BTC" } },
}))
const mockNpubLookup = jest.fn()
const mockPayParams = jest.fn(async (_: unknown) => ({ min: 1, max: 100000 }))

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
  useSendBitcoinConfirmationScreenQuery: () => ({
    data: {
      me: {
        defaultAccount: {
          wallets: [{ id: "cash", walletCurrency: "USD", balance: 5000 }],
        },
      },
    },
  }),
  useRealtimePriceQuery: () => ({}),
  useAccountDefaultWalletLazyQuery: () => [mockWalletLookup],
  useLnUsdInvoiceAmountMutation: () => [mockQuote],
  useNpubByUsernameLazyQuery: () => [mockNpubLookup],
}))
jest.mock("@app/screens/chat/chatContext", () => ({
  useNostrAccountSync: jest.fn(),
  useChatContext: () => ({ getContactPubkeys: () => [] }),
}))
jest.mock("lnurl-pay", () => ({
  ...jest.requireActual("lnurl-pay"),
  requestPayServiceParams: (args: unknown) => mockPayParams(args),
}))
jest.mock("@app/screens/send-bitcoin-screen/payment-destination", () => ({
  parseDestination: async ({ rawInput }: { rawInput: string }) => ({
    valid: true,
    destinationDirection: "Send",
    validDestination: rawInput.startsWith("lnbc")
      ? { paymentType: "lightning", paymentRequest: rawInput, amount: 36850 }
      : { paymentType: "intraledger", handle: rawInput },
  }),
}))

const navigate = jest.fn()

const renderScreen = (params: { payment: string; username: string }) =>
  render(
    <ContextForScreen>
      <SendBitcoinDestinationScreen
        route={{ name: "sendBitcoinDestination", key: "sendBitcoinDestination", params }}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        navigation={{ navigate, replace: navigate, addListener: () => () => {} } as any}
      />
    </ContextForScreen>,
  )

beforeEach(() => {
  jest.clearAllMocks()
  mockNpubLookup.mockResolvedValue({ data: { npubByUsername: null } })
})

describe("Send starts its work early", () => {
  it("asks for the invoice's quote while the warning is up, and does not ask again on going on", async () => {
    const screen = renderScreen({ payment: "", username: "" })
    fireEvent.changeText(await screen.findByPlaceholderText(/./), "lnbc1x")
    fireEvent.press(screen.getByText("Next"))

    await screen.findByText(/never sent money/i)
    await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(1))
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.press(
      screen.getByText(en.SendBitcoinDestinationScreen.confirmModal.confirmButton),
    )
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        "sendBitcoinDetails",
        expect.objectContaining({
          invoiceAmount: expect.objectContaining({ amount: 1701 }),
        }),
      ),
    )
    expect(mockQuote).toHaveBeenCalledTimes(1)
  })

  it("asks a Bitcoin Account user's pay service while the name is typed, once", async () => {
    const screen = renderScreen({ payment: "", username: "" })
    fireEvent.changeText(await screen.findByPlaceholderText(/./), "marcia")

    await waitFor(() =>
      expect(mockPayParams).toHaveBeenCalledWith({
        lnUrlOrAddress: expect.stringMatching(/^marcia@/),
      }),
    )
    fireEvent.press(screen.getByText("Next"))
    await screen.findByText(/never sent money/i)
    expect(mockPayParams).toHaveBeenCalledTimes(1)
  })

  it("does not wait for the Nostr key of someone already paid", async () => {
    mockWalletLookup.mockResolvedValue({
      data: { accountDefaultWallet: { id: "w", walletCurrency: "USD" } },
    })
    mockNpubLookup.mockReturnValue(
      new Promise(() => {
        // never answers
      }),
    )
    await rememberRecipient(
      "account-1",
      recipientKey({ paymentType: "intraledger", destination: "tanya" }, "flashapp.me"),
    )
    renderScreen({ payment: "", username: "tanya" })
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith("sendBitcoinDetails", expect.anything()),
    )
    await act(async () => {})
  })
})
