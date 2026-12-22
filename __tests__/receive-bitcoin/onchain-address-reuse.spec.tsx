// One on-chain address per wallet serves a visit to the Receive screen.
import { act, renderHook, waitFor } from "@testing-library/react-native"

import { useReceiveBitcoin } from "@app/screens/receive-bitcoin-screen/use-receive-bitcoin"
import { DisplayCurrency } from "@app/types/amounts"

const mockAddress = jest.fn()
const mockInvoice = jest.fn(async () => ({
  data: {
    lnUsdInvoiceCreate: { errors: [], invoice: { paymentRequest: "", paymentHash: "h" } },
  },
}))
const mockConvert = (moneyAmount: { amount: number }, currency: string) => ({
  amount: moneyAmount.amount,
  currency,
  currencyCode: currency,
})
const mockData = {
  globals: { network: "mainnet" },
  me: {
    username: "tanya",
    defaultAccount: { wallets: [{ id: "cash", walletCurrency: "USD", balance: 1 }] },
  },
}
const mockWallet = { id: "cash", walletCurrency: "USD" }

jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useLnNoAmountInvoiceCreateMutation: () => [jest.fn()],
  useLnInvoiceCreateMutation: () => [jest.fn()],
  useLnUsdInvoiceCreateMutation: () => [mockInvoice],
  useOnChainAddressCurrentMutation: () => [mockAddress],
  usePaymentRequestQuery: () => ({ data: mockData }),
  useRealtimePriceQuery: () => ({}),
}))
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({
    appConfig: {
      galoyInstance: { posUrl: "https://pay.example", lnAddressHostname: "flashapp.me" },
    },
  }),
  useBreez: () => ({ btcWallet: undefined }),
  usePriceConversion: () => ({ convertMoneyAmount: mockConvert }),
}))
jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  jest.requireActual("@app/i18n/i18n-util.sync").loadLocale("en")
  const LL = i18nObject("en")
  return { useI18nContext: () => ({ LL }) }
})
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: { defaultWallet: mockWallet } }),
}))

const answer = (address: string | null, errors: { message: string }[] = []) => ({
  data: { onChainAddressCurrent: { address, errors } },
})
const amount = (value: number) => ({
  amount: value,
  currency: DisplayCurrency,
  currencyCode: "USD",
})

beforeEach(() => mockAddress.mockReset())

const openOnChain = async () => {
  const { result } = renderHook(() => useReceiveBitcoin())
  await waitFor(() => expect(result.current?.state).toBe("Created"))
  await act(async () => result.current?.setType("OnChain"))
  await waitFor(() => expect(mockAddress).toHaveBeenCalled())
  return result
}

describe("on-chain address on Receive", () => {
  it("keeps the address and updates the amount in the QR when the amount changes", async () => {
    mockAddress.mockResolvedValueOnce(answer("bc1first"))
    mockAddress.mockResolvedValue(answer("bc1second"))
    const result = await openOnChain()
    await waitFor(() => expect(result.current?.state).toBe("Created"))

    await act(async () => result.current?.setAmount(amount(500)))
    await waitFor(() =>
      expect(result.current?.info?.data).toEqual(
        expect.objectContaining({
          address: "bc1first",
          amount: expect.objectContaining({ amount: 500 }),
        }),
      ),
    )
    expect(mockAddress).toHaveBeenCalledTimes(1)
  })

  it("asks again after a failed request", async () => {
    mockAddress.mockResolvedValueOnce(answer(null, [{ message: "IBEX is down" }]))
    mockAddress.mockResolvedValue(answer("bc1second"))
    const result = await openOnChain()
    await waitFor(() => expect(result.current?.state).toBe("Error"))

    await act(async () => result.current?.setAmount(amount(500)))
    await waitFor(() => expect(result.current?.state).toBe("Created"))
    expect(mockAddress).toHaveBeenCalledTimes(2)
  })
})
