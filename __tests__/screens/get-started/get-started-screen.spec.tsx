/**
 * The first-open screen (part D, "C Tall pane"): everything it did before the
 * redesign still works, and the coin switch is the only working control above
 * the sheet. Cash reads $0.00; Bitcoin reads the Bitcoin sign with 0.
 */
import * as React from "react"
import { StyleSheet } from "react-native"
import { act, fireEvent, render, screen, within } from "@testing-library/react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { porcelain } from "../../../app/rne-theme/style-guide"
import appTheme from "../../../app/rne-theme/theme"
import { GetStartedScreen } from "../../../app/screens/get-started-screen/get-started-screen"

loadLocale("en")
const LL = i18nObject("en")

type FailModalProps = {
  isVisible: boolean
  closeModal: () => void
  navigateToHomeScreen: () => void
}

const mockToggleActivityIndicator = jest.fn()
const mockSaveToken = jest.fn()
const mockTapFlashcard = jest.fn()
const mockLogGetStartedAction = jest.fn()
const mockCreateDeviceAccountAndLogin = jest.fn(
  async (): Promise<string | undefined> => undefined,
)
let mockAppcheckTokenLoading = false
let mockFailModalProps: FailModalProps | undefined

jest.mock("@app/hooks", () => ({
  useActivityIndicator: () => ({ toggleActivityIndicator: mockToggleActivityIndicator }),
  useAppConfig: () => ({ saveToken: mockSaveToken }),
  useTapFlashcard: () => mockTapFlashcard,
}))
jest.mock("@app/hooks/useCreateAccount", () => ({
  useCreateAccount: () => ({
    createDeviceAccountAndLogin: mockCreateDeviceAccountAndLogin,
    appcheckTokenLoading: mockAppcheckTokenLoading,
  }),
}))
jest.mock("@app/utils/analytics", () => ({
  logGetStartedAction: (event: unknown) => mockLogGetStartedAction(event),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../../app/i18n/i18n-util").i18nObject("en") }),
}))
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("../../helpers/safe-area-context-mock").build(),
)
jest.mock("../../../app/screens/get-started-screen/device-account-fail-modal", () => ({
  DeviceAccountFailModal: (props: FailModalProps) => {
    mockFailModalProps = props
    return null
  },
}))

const navigation = { navigate: jest.fn(), reset: jest.fn(), replace: jest.fn() }

const renderScreen = (mode: "light" | "dark" = "light") => {
  const props = {
    navigation,
    route: { key: "getStarted", name: "getStarted" },
  } as unknown as React.ComponentProps<typeof GetStartedScreen>
  return render(
    <ThemeProvider theme={createTheme({ ...appTheme, mode })}>
      <GetStartedScreen {...props} />
    </ThemeProvider>,
  )
}

const selected = (testID: string): boolean =>
  Boolean(screen.getByTestId(testID).props.accessibilityState?.selected)

beforeEach(() => {
  jest.clearAllMocks()
  mockAppcheckTokenLoading = false
  mockFailModalProps = undefined
})

describe("GetStartedScreen: the coin switch", () => {
  const modes: ReadonlyArray<"light" | "dark"> = ["light", "dark"]
  modes.forEach((mode) =>
    it(`reads $0.00 with Cash and the Bitcoin sign with 0 with Bitcoin (${mode})`, () => {
      renderScreen(mode)

      expect(selected("get-started-cash")).toBe(true)
      expect(screen.getByText("$0.00")).toBeTruthy()

      fireEvent.press(screen.getByTestId("get-started-bitcoin"))
      expect(selected("get-started-bitcoin")).toBe(true)
      expect(selected("get-started-cash")).toBe(false)
      expect(screen.getByText("₿0")).toBeTruthy()
      expect(screen.queryByText("$0.00")).toBeNull()

      fireEvent.press(screen.getByTestId("get-started-cash"))
      expect(selected("get-started-cash")).toBe(true)
      expect(screen.getByText("$0.00")).toBeTruthy()
      expect(screen.queryByText("₿0")).toBeNull()
    }),
  )

  it("names the switch and its two coins for a screen reader", () => {
    renderScreen()

    expect(screen.getByLabelText(LL.HomeScreen.wallet())).toBeTruthy()
    expect(screen.getByTestId("get-started-cash").props.accessibilityLabel).toBe(
      LL.HomeScreen.cash(),
    )
    expect(screen.getByTestId("get-started-bitcoin").props.accessibilityLabel).toBe(
      LL.HomeScreen.bitcoin(),
    )
  })

  it("has no other working control above the sheet", () => {
    renderScreen()
    const top = within(screen.getByTestId("get-started-backdrop"))

    expect(top.getAllByRole("tab")).toHaveLength(2)
    expect(top.queryAllByRole("button")).toHaveLength(0)
    expect(screen.getByTestId("get-started-backdrop-header").props.pointerEvents).toBe(
      "none",
    )

    fireEvent.press(screen.getByText("$0.00"))
    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(mockTapFlashcard).not.toHaveBeenCalled()
  })
})

describe("GetStartedScreen: the signed-out actions", () => {
  it("opens ordinary login and has no separate demo button", () => {
    renderScreen()
    expect(screen.queryByTestId("get-started-demo")).toBeNull()
    expect(screen.queryByText(/try demo/i)).toBeNull()
    fireEvent.press(screen.getByTestId("get-started-login"))
    expect(navigation.navigate).toHaveBeenCalledWith("ImportWalletOptions")
  })

  it("reserves the full drawn height for both Start and Login", () => {
    renderScreen()
    ;["get-started-start", "get-started-login"].forEach((testID) => {
      const style = StyleSheet.flatten(screen.getByTestId(testID).props.style)
      expect({ testID, height: style.height }).toEqual({
        testID,
        height: porcelain.size.actionHeight,
      })
      expect({ testID, flex: style.flex }).toEqual({ testID, flex: 0 })
    })
  })
})

describe("GetStartedScreen: what it did before", () => {
  it("opens the developer screen on the third tap of the logo", () => {
    renderScreen()
    const logo = screen.getByTestId("get-started-logo")

    fireEvent.press(logo)
    fireEvent.press(logo)
    expect(navigation.navigate).not.toHaveBeenCalled()

    fireEvent.press(logo)
    expect(navigation.navigate).toHaveBeenCalledWith("developerScreen")
  })

  it("asks for a card tap from the card read row", () => {
    renderScreen()
    const readCard = screen.getByTestId("get-started-read-card")

    expect(readCard.props.accessibilityRole).toBe("button")
    expect(readCard.props.accessibilityLabel).toBe(LL.CardScreen.readNfcCard())

    fireEvent.press(readCard)
    expect(mockTapFlashcard).toHaveBeenCalledTimes(1)
  })

  it("Start makes a device account, saves its token and checks authentication", async () => {
    mockCreateDeviceAccountAndLogin.mockResolvedValueOnce("device-token")
    renderScreen()

    expect(screen.getByText(LL.GetStartedScreen.quickStart())).toBeTruthy()
    await act(async () => {
      fireEvent.press(screen.getByTestId("get-started-start"))
    })

    expect(mockLogGetStartedAction).toHaveBeenCalledWith({
      action: "create_device_account",
      createDeviceAccountEnabled: true,
    })
    expect(mockSaveToken).toHaveBeenCalledWith("device-token")
    expect(navigation.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "authenticationCheck" }],
    })
    expect(navigation.navigate).not.toHaveBeenCalled()
  })

  it("Start goes to the phone flow when the device account fails", async () => {
    mockCreateDeviceAccountAndLogin.mockResolvedValueOnce(undefined)
    renderScreen()

    await act(async () => {
      fireEvent.press(screen.getByTestId("get-started-start"))
    })

    expect(mockSaveToken).not.toHaveBeenCalled()
    expect(navigation.reset).not.toHaveBeenCalled()
    expect(navigation.navigate).toHaveBeenCalledWith("phoneFlow")
  })

  it("Login opens the restore options", () => {
    renderScreen()

    expect(screen.getByText(LL.GetStartedScreen.restoreWallet())).toBeTruthy()
    fireEvent.press(screen.getByTestId("get-started-login"))

    expect(navigation.navigate).toHaveBeenCalledWith("ImportWalletOptions")
  })

  it("shows the loading indicator while the device account is made", async () => {
    let finish: (token: string | undefined) => void = () => undefined
    mockCreateDeviceAccountAndLogin.mockImplementationOnce(
      () =>
        new Promise<string | undefined>((resolve) => {
          finish = resolve
        }),
    )
    renderScreen()
    expect(mockToggleActivityIndicator).toHaveBeenLastCalledWith(false)

    await act(async () => {
      fireEvent.press(screen.getByTestId("get-started-start"))
    })
    expect(mockToggleActivityIndicator).toHaveBeenLastCalledWith(true)

    await act(async () => {
      finish(undefined)
    })
    expect(mockToggleActivityIndicator).toHaveBeenLastCalledWith(false)
  })

  it("shows the loading indicator while the app check token loads", () => {
    mockAppcheckTokenLoading = true
    renderScreen()

    expect(mockToggleActivityIndicator).toHaveBeenLastCalledWith(true)
  })

  it("keeps the fail popup, closed, wired to close and to go home", () => {
    renderScreen()

    expect(mockFailModalProps?.isVisible).toBe(false)
    act(() => {
      mockFailModalProps?.closeModal()
    })
    expect(mockFailModalProps?.isVisible).toBe(false)

    act(() => {
      mockFailModalProps?.navigateToHomeScreen()
    })
    expect(navigation.replace).toHaveBeenCalledWith("Primary")
  })
})
