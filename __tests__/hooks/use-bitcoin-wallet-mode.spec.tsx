import { act, renderHook } from "@testing-library/react-native"
import { Alert } from "react-native"
import { useBitcoinWalletMode } from "../../app/hooks/use-bitcoin-wallet-mode"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"

loadLocale("en")
const mockCredentials = jest.fn()
const mockUpdate = jest.fn()
const mockReset = jest.fn()
let mockEnabled = false
let mockSats = 0

jest.mock("@app/hooks/bitcoin-wallet-availability", () => ({
  bitcoinWalletAvailable: () => true,
}))
jest.mock("react-native-keychain", () => ({
  getInternetCredentials: (...args: unknown[]) => mockCredentials(...args),
}))
jest.mock("@app/utils/breez-sdk", () => ({ KEYCHAIN_MNEMONIC_KEY: "test" }))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ reset: mockReset }),
}))
jest.mock("@app/graphql/level-context", () => ({
  useLevel: () => ({ isAtLeastLevelZero: true }),
}))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useSettingsScreenQuery: () => ({ data: undefined }),
}))
jest.mock("@app/hooks", () => ({
  useBreez: () => ({ btcWallet: { balance: mockSats } }),
}))
jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({ moneyAmountToDisplayCurrencyString: () => "10 sats" }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { isAdvanceMode: mockEnabled },
    updateState: mockUpdate,
  }),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockEnabled = false
  mockSats = 0
  mockCredentials.mockResolvedValue(false)
})

it("opens setup on first use and leaves Bitcoin hidden if setup is dismissed", async () => {
  const { result } = renderHook(useBitcoinWalletMode)
  expect(mockCredentials).not.toHaveBeenCalled()
  await act(async () => {
    await result.current.request(true)
  })
  expect(result.current.setupVisible).toBe(true)
  act(() => result.current.setSetupVisible(false))
  expect(result.current.enabled).toBe(false)
  expect(mockUpdate).not.toHaveBeenCalled()
})

it("shows an existing wallet without reopening setup", async () => {
  mockCredentials.mockResolvedValue({ username: "test", password: "fixture" })
  const { result } = renderHook(useBitcoinWalletMode)
  await act(async () => {
    await result.current.request(true)
  })
  expect(result.current.setupVisible).toBe(false)
  expect(mockUpdate).toHaveBeenCalledTimes(1)
  expect(mockUpdate.mock.calls[0][0]({ isAdvanceMode: false }).isAdvanceMode).toBe(true)
})

it("waits for confirmation before hiding a funded Bitcoin wallet", async () => {
  mockEnabled = true
  mockSats = 10
  const prompt = jest.spyOn(Alert, "alert").mockImplementation(() => {})
  try {
    const { result } = renderHook(useBitcoinWalletMode)
    await act(async () => {
      await result.current.request(false)
    })
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(mockUpdate).not.toHaveBeenCalled()
    const choices = prompt.mock.calls[0][2] ?? []
    expect(choices[0].style).toBe("cancel")
    act(() => choices[1].onPress?.())
    expect(mockUpdate.mock.calls[0][0]({ isAdvanceMode: true }).isAdvanceMode).toBe(false)
  } finally {
    prompt.mockRestore()
  }
})
