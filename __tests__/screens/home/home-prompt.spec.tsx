// The home screen's one prompt, as rendered: where each opens, the upgrade's
// three states, sign-in for a signed-out user, and hiding a prompt.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen } from "@testing-library/react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { HomePrompt } from "../../../app/screens/home-screen/home-prompt"

loadLocale("en")
const LL = i18nObject("en")

const mockNavigate = jest.fn()
const mockUpdateState = jest.fn()
let mockAuthed = true
let mockUpgradeStatus: string | undefined
let mockReasonMessage: string | undefined
let mockPersistent: Record<string, unknown> = {}
let mockMe: Record<string, unknown> | undefined

jest.mock("@app/store/redux", () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({
      accountUpgrade: { status: mockUpgradeStatus, reasonMessage: mockReasonMessage },
    }),
}))
jest.mock("@app/hooks", () => ({
  useAccountUpgrade: jest.fn(),
  useReferralRewardFlag: () => ({ referralRewardEnabled: false, loading: false }),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: mockPersistent,
    updateState: mockUpdateState,
  }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => mockAuthed }))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useHomeAuthedQuery: () => ({
    data: mockMe ? { me: mockMe } : undefined,
    loading: false,
  }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}))
jest.mock("react-native-keychain", () => ({
  getInternetCredentials: jest.fn(() => Promise.resolve(false)),
}))
jest.mock("../../../app/components/advanced-mode-modal", () => ({
  AdvancedModeModal: () => null,
}))

/** A level-one user with a username and an email, who changed currency. */
const me = (level = "ONE") => ({
  username: "tanya",
  email: { address: "t@example.com" },
  defaultAccount: { level },
})

const show = async () => {
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <HomePrompt />
    </ThemeProvider>,
  )
  await act(async () => {})
}

beforeEach(() => {
  jest.clearAllMocks()
  mockAuthed = true
  mockUpgradeStatus = undefined
  mockReasonMessage = undefined
  mockPersistent = { currencyChanged: true, isAdvanceMode: true, backedUpBtcWallet: true }
  mockMe = me()
})

describe("the home prompt", () => {
  it("asks a signed-out user to log in, and opens Get Started", async () => {
    mockAuthed = false
    mockMe = undefined
    await show()
    fireEvent.press(screen.getByTestId("home-prompt-login"))
    expect(mockNavigate).toHaveBeenCalledWith("getStarted")
    expect(screen.queryByTestId("home-prompt-login-dismiss")).toBeNull()
  })

  it("asks to back up first in advanced mode, and opens the backup options", async () => {
    mockPersistent = { ...mockPersistent, backedUpBtcWallet: false }
    await show()
    expect(screen.getByText(LL.HomeScreen.promptBackUp())).toBeTruthy()
    fireEvent.press(screen.getByTestId("home-prompt-backup"))
    expect(mockNavigate).toHaveBeenCalledWith("BackupOptions")
  })

  it("navigates to the capability hub when no upgrade request is pending", async () => {
    await show()
    expect(screen.getByText(LL.HomeScreen.promptUpgrade())).toBeTruthy()
    fireEvent.press(screen.getByTestId("home-prompt-upgrade"))
    expect(mockNavigate).toHaveBeenCalledWith("AccountType")
  })

  it("still navigates to the hub while a request is pending, which cannot be hidden", async () => {
    mockUpgradeStatus = "SUBMITTED"
    await show()
    expect(screen.getByText(LL.HomeScreen.promptUpgradePending())).toBeTruthy()
    expect(screen.queryByTestId("home-prompt-upgrade-dismiss")).toBeNull()
    fireEvent.press(screen.getByTestId("home-prompt-upgrade"))
    expect(mockNavigate).toHaveBeenCalledWith("AccountType")
  })

  it("carries the reviewer's message when more info is needed", async () => {
    mockUpgradeStatus = "MORE_INFO_NEEDED"
    mockReasonMessage = "The photo is blurred."
    await show()
    expect(screen.getByText(LL.HomeScreen.promptMoreInfo())).toBeTruthy()
    expect(
      screen.getByRole("button", {
        name: `${LL.AccountUpgrade.statusMoreInfoNeeded()}: The photo is blurred.`,
      }),
    ).toBeTruthy()
  })

  it("asks for a username before the rest once the account has loaded", async () => {
    mockMe = { ...me("THREE"), username: null }
    await show()
    fireEvent.press(screen.getByTestId("home-prompt-username"))
    expect(mockNavigate).toHaveBeenCalledWith("UsernameSet", { insideApp: true })
  })

  it("records a hidden prompt as the carousel did", async () => {
    await show()
    fireEvent.press(screen.getByTestId("home-prompt-upgrade-dismiss"))
    const update = mockUpdateState.mock.calls[0][0]
    expect(update({ closedQuickStartTypes: ["invite"] })).toEqual({
      closedQuickStartTypes: ["invite", "upgrade"],
    })
    expect(update({})).toEqual({ closedQuickStartTypes: ["upgrade"] })
  })

  it("shows nothing when nothing applies", async () => {
    mockMe = me("THREE")
    await show()
    expect(screen.queryByTestId(/^home-prompt-/)).toBeNull()
  })
})

