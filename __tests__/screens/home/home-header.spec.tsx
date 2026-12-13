// The home screen's top row: profile and settings, the logo, hide balance,
// and the username as a quiet caption under the logo (ENG-933, design U1).
import React from "react"
import { StyleProp, StyleSheet, ViewStyle } from "react-native"
import Clipboard from "@react-native-clipboard/clipboard"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { obsidian, porcelain } from "../../../app/rne-theme/style-guide"
import { HomeHeader } from "../../../app/screens/home-screen/home-header"
import { toastShow } from "../../../app/utils/toast"

loadLocale("en")
const LL = i18nObject("en")

const mockNavigate = jest.fn()
const mockSaveHideBalance = jest.fn()
const mockHomeAuthedQuery = jest.fn()
let mockHidden = false

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
  useIsFocused: () => false,
}))
jest.mock("@apollo/client", () => ({
  ...jest.requireActual("@apollo/client"),
  useApolloClient: () => ({}),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useHideBalanceQuery: () => ({ data: { hideBalance: mockHidden } }),
  useHomeAuthedQuery: (...args: unknown[]) => mockHomeAuthedQuery(...args),
}))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "test.flashapp.me" } },
  }),
}))
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))
jest.mock("@app/graphql/client-only-query", () => ({
  saveHideBalance: (_client: unknown, value: boolean) => mockSaveHideBalance(value),
}))
jest.mock("@app/utils/notifications", () => ({
  addDeviceToken: jest.fn(),
  requestNotificationPermission: jest.fn(),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const show = (mode: "light" | "dark", username?: string | null) =>
  render(
    <ThemeProvider theme={createTheme({ mode })}>
      <HomeHeader username={username} />
    </ThemeProvider>,
  )

const LONG = "a".repeat(50)
const flat = (style: unknown): Record<string, unknown> =>
  (StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {}) as Record<string, unknown>

beforeEach(() => {
  jest.clearAllMocks()
  mockHidden = false
})

describe("the home screen's top row", () => {
  it("opens settings from the profile button", () => {
    show("light")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.profile() }))
    expect(mockNavigate).toHaveBeenCalledWith("settings")
  })

  it("hides balances, and shows them again", () => {
    show("light")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.hideBalance() }))
    expect(mockSaveHideBalance).toHaveBeenCalledWith(true)
    screen.unmount()
    mockHidden = true
    show("dark")
    fireEvent.press(screen.getByRole("button", { name: LL.HomeScreen.showBalance() }))
    expect(mockSaveHideBalance).toHaveBeenCalledWith(false)
    expect(screen.getByTestId("sg-icon-eyeOff")).toBeTruthy()
  })

  it("shows the Bevel logo on Porcelain and the Lit logo on Obsidian", () => {
    show("light")
    expect(screen.getByTestId("flash-logo-bevel")).toBeTruthy()
    screen.unmount()
    show("dark")
    expect(screen.getByTestId("flash-logo-lit")).toBeTruthy()
  })
})

describe("the username under the logo", () => {
  it("shows @username under the logo, named for screen readers with what a tap does", () => {
    show("light", "cayman")
    expect(screen.getByText("@cayman")).toBeTruthy()
    const caption = screen.getByRole("button", {
      name: `${LL.GaloyAddressScreen.yourLightningAddress()}, cayman@test.flashapp.me`,
    })
    expect(caption.props.testID).toBe("home-username")
    expect(caption.props.accessibilityHint).toBe(LL.ReceiveScreen.copyAddress())
    expect(screen.getByTestId("flash-logo-bevel")).toBeTruthy()
  })

  it("copies the full Lightning address on a tap and says so", () => {
    show("light", "cayman")
    fireEvent.press(screen.getByTestId("home-username"))
    expect(Clipboard.setString).toHaveBeenCalledTimes(1)
    expect(Clipboard.setString).toHaveBeenCalledWith("cayman@test.flashapp.me")
    const toast = (toastShow as jest.Mock).mock.calls[0][0]
    expect(toast.type).toBe("success")
    expect(toast.message(LL)).toBe(
      LL.GaloyAddressScreen.copiedLightningAddressToClipboard(),
    )
  })

  const noName: Array<[string, string | null | undefined]> = [
    ["no username", undefined],
    ["a null username", null],
    ["an empty username", ""],
    ["a blank username", "   "],
  ]
  noName.forEach(([label, username]) => {
    it(`draws nothing and reserves no space with ${label}`, () => {
      show("light", username)
      expect(screen.queryByTestId("home-username")).toBeNull()
      expect(screen.queryByText(/@/)).toBeNull()
      expect(screen.queryByText(/undefined/)).toBeNull()
      expect(Clipboard.setString).not.toHaveBeenCalled()
      // The row is the same as before the caption existed: the logo is its own
      // child and the row is not lifted above the page.
      expect(screen.getByTestId("flash-logo-bevel")).toBeTruthy()
      expect(screen.queryByTestId("home-logo-box")).toBeNull()
      const row = flat(screen.getByTestId("home-header").props.style)
      expect(row.zIndex).toBeUndefined()
      expect(row.height).toBe(porcelain.size.headerHeight)
    })
  })

  it("keeps a 50-character username on one line, cut with an ellipsis, inside the space between the buttons", () => {
    show("light", LONG)
    const line = screen.getByText(`@${LONG}`)
    expect(line.props.numberOfLines).toBe(1)
    expect(line.props.ellipsizeMode).toBe("tail")
    const caption = screen.getByTestId("home-username")
    expect(flat(caption.props.style).maxWidth).toBe(porcelain.size.handle.maxWidth)
    // The whole address is still what a tap copies and what a screen reader says.
    fireEvent.press(caption)
    expect(Clipboard.setString).toHaveBeenCalledWith(`${LONG}@test.flashapp.me`)
    // On a 360-point phone the gap between the two header buttons is wider
    // than the caption can ever grow, so it never reaches them.
    const { page } = porcelain.space
    const between = 360 - 2 * page - 2 * porcelain.size.headerButton
    expect(porcelain.size.handle.maxWidth).toBeLessThanOrEqual(between)
  })

  it("sits just under the logo without moving it, with a 48-point touch target inside the header row", () => {
    show("light", "cayman")
    const { logo, handle, headerHeight } = porcelain.size
    const { sm } = porcelain.space
    // The logo keeps its own size, so the row lays out as before.
    expect(flat(screen.getByTestId("home-logo-box").props.style)).toMatchObject({
      width: logo.width,
      height: logo.height,
    })
    // The row the geometry below is measured in: its height, top padding, and
    // the logo centred in what is left.
    const row = flat(screen.getByTestId("home-header").props.style)
    expect(row).toMatchObject({
      height: headerHeight,
      paddingTop: sm,
      alignItems: "center",
    })
    const logoTop = sm + (headerHeight - sm - logo.height) / 2
    const caption = screen.getByTestId("home-username")
    const box = flat(screen.getByTestId("home-username-box").props.style)
    expect(box.position).toBe("absolute")
    const style = flat(caption.props.style)
    // The line sits just under the logo.
    expect((box.top as number) + (style.paddingTop as number)).toBe(
      logo.height + handle.gap,
    )
    // The target, in the row's own points: 48 tall, ending at the row's foot,
    // grown up over the logo, and never over the page below.
    const touchTop = logoTop + (box.top as number)
    const touchBottom = touchTop + (style.height as number)
    expect(style.height).toBeGreaterThanOrEqual(48)
    expect(touchTop).toBeGreaterThanOrEqual(0)
    expect(touchBottom).toBeLessThanOrEqual(headerHeight)
    expect([touchTop, touchBottom]).toEqual([16, 64])
    expect(style.minWidth).toBeGreaterThanOrEqual(48)
    // The few points of the line below the row take no touches.
    expect(screen.getByTestId("home-username-line").props.pointerEvents).toBe("none")
    expect(row.zIndex).toBe(1)
  })

  it("uses the guide's quiet caption colour in light and dark", () => {
    show("light", "cayman")
    const light = flat(screen.getByText("@cayman").props.style)
    expect(light).toMatchObject({
      color: porcelain.color.handle,
      fontSize: porcelain.type.handle.size,
      lineHeight: porcelain.type.handle.lineHeight,
      fontFamily: porcelain.font.medium,
    })
    screen.unmount()
    show("dark", "cayman")
    expect(flat(screen.getByText("@cayman").props.style).color).toBe(
      obsidian.color.handle,
    )
    expect(screen.getByTestId("flash-logo-lit")).toBeTruthy()
  })

  it("takes the username from Home and asks the server for nothing new", () => {
    show("light", "cayman")
    expect(mockHomeAuthedQuery).not.toHaveBeenCalled()
  })
})
