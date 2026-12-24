// Deleting an account wipes the Bitcoin recovery phrase and the chat key from
// the phone, so it says so first and offers the way to back them up.
import React from "react"
import { Alert } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, waitFor } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { Delete } from "@app/screens/settings-screen/account/settings/delete"

const mockNavigate = jest.fn()
const mockWallet = jest.fn()
const mockChatKey = jest.fn()
const mockDelete = jest.fn()

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}))
jest.mock("@app/hooks", () => ({ useBreez: () => ({ btcWallet: { balance: 0 } }) }))
jest.mock("@app/hooks/use-logout", () => ({
  __esModule: true,
  default: () => ({ cleanUp: jest.fn() }),
}))
jest.mock("@app/hooks/use-nostr-profile", () => ({
  __esModule: true,
  default: () => ({ deleteNostrData: jest.fn() }),
}))
jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({ formatMoneyAmount: () => "$0.00" }),
}))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useAccountDeleteMutation: () => [mockDelete],
  useSettingsScreenQuery: () => ({ data: undefined, loading: false }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: { backedUpBtcWallet: false } }),
}))
jest.mock("@app/utils/recovery-phrase", () => ({
  hasUnsavedRecoveryPhrase: () => mockWallet(),
  hasChatKey: () => mockChatKey(),
}))

loadLocale("en")
const en = i18nObject("en")

const pressDelete = () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
  alert.mockClear()
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <Delete />
    </ThemeProvider>,
  )
  fireEvent.press(screen.getByText(en.support.deleteAccount()))
  return { alert, screen }
}

beforeEach(() => jest.clearAllMocks())

it("names both keys and offers the wallet backup first", async () => {
  mockWallet.mockResolvedValue(true)
  mockChatKey.mockResolvedValue(true)
  const { alert } = pressDelete()
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1))
  const [, message, buttons] = alert.mock.calls[0]
  expect(message).toContain(en.support.deleteAccountWalletWarning())
  expect(message).toContain(en.support.deleteAccountChatKeyWarning())
  buttons?.find((b) => b.text === en.AccountScreen.logoutBackUpFirst())?.onPress?.()
  expect(mockNavigate).toHaveBeenCalledWith("BackupSeedPhrase")
  expect(mockDelete).not.toHaveBeenCalled()
})

it("offers the chat key's page when only that is at risk", async () => {
  mockWallet.mockResolvedValue(false)
  mockChatKey.mockResolvedValue(true)
  const { alert } = pressDelete()
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1))
  const [, message, buttons] = alert.mock.calls[0]
  expect(message).not.toContain(en.support.deleteAccountWalletWarning())
  buttons?.find((b) => b.text === en.AccountScreen.logoutBackUpFirst())?.onPress?.()
  expect(mockNavigate).toHaveBeenCalledWith("NostrSettingsScreen")
})

it("goes straight to the typed confirmation when nothing would be lost", async () => {
  mockWallet.mockResolvedValue(false)
  mockChatKey.mockResolvedValue(false)
  const { alert, screen } = pressDelete()
  await waitFor(() =>
    expect(screen.getByPlaceholderText(en.support.delete())).toBeTruthy(),
  )
  expect(alert).not.toHaveBeenCalled()
})
