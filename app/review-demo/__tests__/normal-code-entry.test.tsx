import React from "react"
import { fireEvent, render, waitFor } from "@testing-library/react-native"
import { PhoneLoginValidationScreen } from "../../screens/phone-auth-screen/phone-login-validation"
import { DEMO_PHONE } from "../book"
import { openReviewWallet } from "../session"

const mockLogin = jest.fn(),
  mockUpgrade = jest.fn(),
  mockSave = jest.fn()
jest.mock("../session", () => ({ openReviewWallet: jest.fn() }))
jest.mock("@app/graphql/generated", () => ({
  PhoneCodeChannelType: { Sms: "SMS", Whatsapp: "WHATSAPP" },
  useUserLoginMutation: () => [mockLogin],
  useUserLoginUpgradeMutation: () => [mockUpgrade],
}))
jest.mock("../../screens/phone-auth-screen/request-phone-code-login", () => ({
  PhoneCodeChannelToFriendlyName: { SMS: "SMS", WHATSAPP: "WhatsApp" },
}))
jest.mock("@app/graphql/level-context", () => ({
  AccountLevel: { Zero: 0 },
  useLevel: () => ({ currentLevel: undefined }),
}))
jest.mock("@app/hooks", () => ({ useAppConfig: () => ({ saveToken: mockSave }) }))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ updateState: jest.fn() }),
}))
jest.mock("@app/utils/analytics", () => ({ logValidateAuthCodeFailure: jest.fn() }))
jest.mock("@app/utils/breez-sdk", () => ({ KEYCHAIN_MNEMONIC_KEY: "mock" }))
jest.mock("@app/components/import-nsec/utils", () => ({
  KEYCHAIN_NOSTRCREDS_KEY: "mock",
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({
    LL: {
      PhoneLoginValidationScreen: {
        header: () => "Verification code",
        sendAgain: () => "Send again",
        errorLoggingIn: () => "Invalid code",
        sendViaOtherChannel: () => "Other channel",
      },
    },
  }),
}))
jest.mock("@rneui/themed", () => {
  const n = jest.requireActual("react-native")
  return {
    Text: n.Text,
    Input: n.TextInput,
    makeStyles: () => () => ({}),
    useTheme: () => ({ theme: { colors: {} } }),
  }
})
jest.mock("@app/components/screen", () => ({
  Screen: jest.requireActual("react-native").View,
}))
jest.mock("@app/components/atomic/galoy-info", () => ({
  GaloyInfo: jest.requireActual("react-native").Text,
}))
jest.mock("@app/components/atomic/galoy-error-box", () => ({
  GaloyErrorBox: ({ errorMessage }: { errorMessage: string }) =>
    jest
      .requireActual("react")
      .createElement(jest.requireActual("react-native").Text, {}, errorMessage),
}))
jest.mock("@app/components/atomic/galoy-secondary-button", () => ({
  GaloySecondaryButton: () => null,
}))
const mockedOpen = jest.mocked(openReviewWallet)
beforeEach(() => jest.clearAllMocks())
function form(phone: string) {
  const props = {
    route: { params: { phone, channel: "SMS" } },
    navigation: {},
  } as unknown as React.ComponentProps<typeof PhoneLoginValidationScreen>
  return render(<PhoneLoginValidationScreen {...props} />)
}
it("checks the reserved pair locally in the ordinary code field, including after a bad attempt", async () => {
  mockedOpen.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const screen = form(DEMO_PHONE)
  fireEvent.changeText(screen.getByTestId("phone-login-code"), "111111")
  await screen.findByText("Invalid code")
  fireEvent.changeText(screen.getByTestId("phone-login-code"), "000000")
  await waitFor(() => expect(mockedOpen).toHaveBeenLastCalledWith(DEMO_PHONE, "000000"))
  expect(mockLogin).not.toHaveBeenCalled()
  expect(mockUpgrade).not.toHaveBeenCalled()
  expect(mockSave).not.toHaveBeenCalled()
})
it("sends 000000 through normal verification for a different phone and never opens the demo", async () => {
  mockLogin.mockResolvedValue({
    data: { userLogin: { errors: [{ code: "PHONE_CODE_ERROR" }] } },
  })
  const phone = "+14155550119",
    screen = form(phone)
  fireEvent.changeText(screen.getByTestId("phone-login-code"), "000000")
  await screen.findByText("Invalid code")
  expect(mockLogin).toHaveBeenCalledWith({
    variables: { input: { phone, code: "000000" } },
  })
  expect(mockedOpen).not.toHaveBeenCalled()
  expect(mockSave).not.toHaveBeenCalled()
})
