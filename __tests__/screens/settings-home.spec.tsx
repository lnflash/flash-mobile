import React from "react"
import { Alert, Linking, Text, View } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native"

import { AccountLevel, LevelContextProvider } from "@app/graphql/level-context"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { SettingsScreen } from "@app/screens/settings-screen/settings-screen"

loadLocale("en")
const en = i18nObject("en")

const mockNavigate = jest.fn()
const mockOpenFlashcard = jest.fn()
const mockRequestMode = jest.fn()
const mockBiometrics = jest.fn()
const mockPin = jest.fn()
const mockDeleteEmail = jest.fn()
const mockOpenSupport = jest.fn()
const mockAddressModal = jest.fn(() => null)
let mockAdvanced = false
let mockBitcoinAvailable = true
let mockBankPayout = false
let mockBridge = false
let mockUsername = ""

jest.mock("@app/hooks/use-whatsapp-support-available", () => ({
  useWhatsAppSupportAvailable: () => true,
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/graphql/generated", () => ({
  useSettingsScreenQuery: () => ({
    data: {
      me: {
        username: mockUsername,
        language: "en",
        phone: "+10000000000",
        email: { verified: true, address: "test@example.invalid" },
      },
    },
  }),
  useColorSchemeQuery: () => ({ data: { colorScheme: "dark" } }),
  useUserEmailDeleteMutation: () => [mockDeleteEmail, {}],
  useUserPhoneDeleteMutation: () => [jest.fn(), {}],
  useUserEmailRegistrationInitiateMutation: () => [jest.fn(), {}],
  useWalletCsvTransactionsLazyQuery: () => [jest.fn(), {}],
}))
jest.mock("@app/utils/storage/secureStorage", () => ({
  getIsBiometricsEnabled: () => mockBiometrics(),
  getIsPinEnabled: () => mockPin(),
}))
jest.mock("@app/config/feature-flags-context", () => ({
  useFeatureFlags: () => ({ bridgeTopupEnabled: mockBridge }),
}))
jest.mock("@app/hooks/use-account-status", () => ({
  useAccountStatus: () => ({
    statusHeadline: "VERIFIED",
    capabilities: { bankPayout: mockBankPayout },
  }),
}))
jest.mock("@app/hooks", () => ({
  useBreez: () => ({}),
  useOpenFlashcard: () => mockOpenFlashcard,
  // No card linked or read: the card row is named "eCash Card".
  useFlashcard: () => ({ lnurl: undefined, fedimintCard: undefined }),
  useAppConfig: () => ({
    appConfig: {
      galoyInstance: {
        name: "Flash",
        lnAddressHostname: "example.invalid",
        posUrl: "https://example.invalid/pos",
      },
    },
  }),
}))
jest.mock("@app/hooks/use-open-support-chat", () => ({
  useOpenSupportChat: () => mockOpenSupport,
}))
jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({ displayCurrency: "JMD" }),
}))
jest.mock("@app/hooks/use-bitcoin-wallet-mode", () => ({
  useBitcoinWalletMode: () => ({
    available: mockBitcoinAvailable,
    enabled: mockAdvanced,
    request: mockRequestMode,
  }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ persistentState: { isAdvanceMode: mockAdvanced } }),
}))
jest.mock("@app/components/advanced-mode-modal", () => ({
  AdvancedModeModal: () => null,
}))
jest.mock("@app/components/set-lightning-address-modal", () => ({
  SetLightningAddressModal: () => mockAddressModal(),
}))
jest.mock("@app/components/reports-modal/reports-modal", () => {
  return function MockReportModal({ isVisible }: { isVisible: boolean }) {
    return isVisible ? <Text>Report date picker</Text> : null
  }
})
jest.mock("@app/components/version", () => ({
  VersionComponent: () => <Text>Build</Text>,
}))
jest.mock("@app/components/screen", () => ({
  Screen: ({ children }: React.PropsWithChildren) => (
    <View testID="settings-scroll">{children}</View>
  ),
}))
jest.mock("react-native-device-info", () => ({ getReadableVersion: () => "1.0.0" }))
jest.mock("react-native-share", () => ({ open: jest.fn() }))
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
jest.mock("@app/utils/breez-sdk/log-buffer", () => ({ getLogFilePaths: jest.fn() }))

const home = (level: AccountLevel, mode: "light" | "dark" = "light") => (
  <ThemeProvider theme={createTheme({ mode })}>
    <LevelContextProvider
      value={{
        currentLevel: level,
        isAtLeastLevelZero: level !== AccountLevel.NonAuth,
        isAtLeastLevelOne:
          level === AccountLevel.One ||
          level === AccountLevel.Two ||
          level === AccountLevel.Three,
      }}
    >
      <SettingsScreen />
    </LevelContextProvider>
  </ThemeProvider>
)
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }))
const visible = (name: string) => screen.queryByText(name) !== null

beforeEach(() => {
  jest.clearAllMocks()
  mockAdvanced = false
  mockBitcoinAvailable = true
  mockBankPayout = false
  mockBridge = false
  mockUsername = ""
  mockBiometrics.mockResolvedValue(false)
  mockPin.mockResolvedValue(true)
})

for (const mode of ["light", "dark"] as const) {
  it(`opens everyday settings directly in ${mode} with current choices`, async () => {
    render(home(AccountLevel.One, mode))
    expect(screen.getByRole("header", { name: en.HomeScreen.wallet() })).toBeTruthy()
    expect(screen.getByRole("header", { name: en.common.preferences() })).toBeTruthy()
    expect(
      screen.getByRole("button", { name: en.common.currency() }).props.accessibilityValue,
    ).toEqual({ text: "JMD" })
    expect(screen.getByText(en.ThemeScreen.dark())).toBeTruthy()
    expect(mockAddressModal).not.toHaveBeenCalled()
    expect(mockPin).not.toHaveBeenCalled()
    const routes = [
      [en.common.account(), "accountScreen"],
      [en.HomeScreen.promptBackUp(), "BackupOptions"],
      [en.common.currency(), "currency"],
      [en.SettingsScreen.theme(), "theme"],
      [en.common.language(), "language"],
      [en.common.notifications(), "notificationSettingsScreen"],
      [en.SettingsScreen.showNostrSecret(), "NostrSettingsScreen"],
      [en.common.transactionLimits(), "transactionLimitsScreen"],
    ]
    for (const [name, route] of routes) {
      press(name)
      expect(mockNavigate).toHaveBeenLastCalledWith(route)
    }
    press(en.FlashcardV2.title())
    expect(mockOpenFlashcard).toHaveBeenCalledTimes(1)
    press(en.common.onDeviceSecurity())
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenLastCalledWith("security", {
        mIsBiometricsEnabled: false,
        mIsPinEnabled: true,
      }),
    )
    press(en.SettingsScreen.setYourLightningAddress())
    expect(mockAddressModal).toHaveBeenCalledTimes(1)
  })
}

it("retains payment and login eligibility when the account changes without remounting", () => {
  const { rerender } = render(home(AccountLevel.Zero))
  expect(visible(en.BankAccountsScreen.title())).toBe(false)
  expect(visible(en.reports.title())).toBe(false)
  expect(visible(en.AccountScreen.loginMethods())).toBe(false)
  expect(visible(en.SettingsScreen.staticQr())).toBe(false)
  expect(visible(en.SettingsScreen.pos())).toBe(false)
  mockBankPayout = true
  mockUsername = "tester"
  rerender(home(AccountLevel.One))
  expect(visible(en.reports.title())).toBe(false)
  expect(visible(en.AccountScreen.loginMethods())).toBe(true)
  expect(visible(en.SettingsScreen.pos())).toBe(true)
  expect(visible(en.SettingsScreen.staticQr())).toBe(true)
  expect(screen.queryByText("test@example.invalid")).toBeNull()
  press(en.BankAccountsScreen.title())
  expect(mockNavigate).toHaveBeenCalledWith("BankAccounts")
  mockBankPayout = false
  mockBridge = true
  for (const level of [AccountLevel.Two, AccountLevel.Three]) {
    rerender(home(level))
    expect(visible(en.BankAccountsScreen.title())).toBe(true)
    expect(visible(en.reports.title())).toBe(true)
  }
  press(en.reports.title())
  expect(visible("Report date picker")).toBe(true)
  expect(
    within(screen.getByTestId("settings-scroll")).queryByText("Report date picker"),
  ).toBeNull()
  rerender(home(AccountLevel.Zero))
  expect(visible("Report date picker")).toBe(false)
  rerender(home(AccountLevel.Two))
  expect(visible("Report date picker")).toBe(false)
})

it("reveals advanced actions on request and keeps both Bitcoin gates in place", () => {
  const { rerender } = render(home(AccountLevel.One))
  expect(visible(en.SettingsScreen.showBtcAccount())).toBe(false)
  press(en.common.advanced())
  press(en.SettingsScreen.showBtcAccount())
  expect(mockRequestMode).toHaveBeenCalledWith(true)
  expect(visible(en.SettingsScreen.defaultWallet())).toBe(false)
  expect(visible(en.SettingsScreen.importWallet())).toBe(false)
  expect(visible(en.common.csvExport())).toBe(true)
  expect(visible(en.common.exportSparkLogs())).toBe(true)
  mockAdvanced = true
  rerender(home(AccountLevel.One))
  press(en.SettingsScreen.defaultWallet())
  expect(mockNavigate).toHaveBeenLastCalledWith("defaultWallet")
  press(en.SettingsScreen.importWallet())
  expect(mockNavigate).toHaveBeenLastCalledWith("ImportWalletOptions", {
    insideApp: true,
  })
  mockBitcoinAvailable = false
  rerender(home(AccountLevel.One))
  expect(visible(en.SettingsScreen.hideBtcAccount())).toBe(false)
})

it("keeps login details concealed until opened and requests confirmation for deletion", () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {})
  try {
    render(home(AccountLevel.One))
    expect(visible("test@example.invalid")).toBe(false)
    press(en.AccountScreen.loginMethods())
    expect(visible("test@example.invalid")).toBe(true)
    expect(visible("+10000000000")).toBe(true)
    fireEvent.press(screen.getByLabelText(en.AccountScreen.deleteEmailPromptTitle()))
    expect(alert).toHaveBeenCalledWith(
      en.AccountScreen.deleteEmailPromptTitle(),
      expect.any(String),
      expect.any(Array),
    )
    expect(mockDeleteEmail).not.toHaveBeenCalled()
    press(en.AccountScreen.loginMethods())
    expect(visible("test@example.invalid")).toBe(false)
  } finally {
    alert.mockRestore()
  }
})

it("opens the existing support and community destinations from one group", () => {
  const link = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
  try {
    render(home(AccountLevel.One))
    press(en.SettingsScreen.helpAndCommunity())
    press(en.support.appChat())
    expect(mockOpenSupport).toHaveBeenCalledTimes(1)
    press(en.support.discord())
    expect(link).toHaveBeenCalledWith("https://discord.gg/8jCg8eCRhF")
    press(en.support.email())
    expect(link).toHaveBeenLastCalledWith(expect.stringMatching(/^mailto:/))
    press(en.SettingsScreen.inviteFriend())
    expect(mockNavigate).toHaveBeenCalledWith("InviteFriend")
  } finally {
    link.mockRestore()
  }
})
