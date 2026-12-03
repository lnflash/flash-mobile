// The name screen: the address forming as typed, Save off under three
// characters, each of the six errors by symbol and sentence, and the X.
import React from "react"
import { AccessibilityInfo, StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import {
  fireEvent,
  isHiddenFromAccessibility,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native"

import { i18nObject } from "../../../app/i18n/i18n-util"
import { loadLocale } from "../../../app/i18n/i18n-util.sync"
import { obsidian } from "../../../app/rne-theme/style-guide"
import { UsernameSet } from "../../../app/screens/authentication-screen/username-set"

loadLocale("en")
const LL = i18nObject("en")
const E = LL.SetAddressModal.Errors

const mockUpdate = jest.fn()
const mockLogout = jest.fn()
const mockDispatch = jest.fn()
const mockSaveKey = jest.fn(() => Promise.resolve())

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "test.host", name: "Flash" } },
  }),
}))
jest.mock("@app/hooks/use-logout", () => ({
  __esModule: true,
  default: () => ({ logout: mockLogout }),
}))
jest.mock("@app/hooks/use-nostr-profile", () => ({
  __esModule: true,
  default: () => ({ saveNewNostrKey: mockSaveKey }),
}))
jest.mock("@app/store/redux", () => ({ useAppDispatch: () => mockDispatch }))
jest.mock("@app/store/redux/slices/userSlice", () => ({
  updateUserData: (data: object) => ({ type: "user/update", payload: data }),
}))
jest.mock("@app/graphql/generated", () => ({
  MyUserIdDocument: {},
  useUserUpdateUsernameMutation: () => [mockUpdate, { loading: false }],
}))
jest.mock("@app/components/screen", () => {
  const { createElement } = jest.requireActual("react")
  const { View } = jest.requireActual("react-native")
  return {
    Screen: ({ children }: { children: unknown }) => createElement(View, null, children),
  }
})

const nav = { reset: jest.fn(), popToTop: jest.fn() }

const show = (insideApp = false, mode: "light" | "dark" = "light") =>
  render(
    <ThemeProvider theme={createTheme({ mode })}>
      <UsernameSet
        navigation={nav as never}
        route={{ key: "k", name: "UsernameSet", params: { insideApp } } as never}
      />
    </ThemeProvider>,
  )

const type = (text: string) =>
  fireEvent.changeText(screen.getByTestId("name-input"), text)
const saveOff = () => screen.getByTestId("name-save").props.accessibilityState.disabled
const answer = (errors: { code: string }[]) =>
  mockUpdate.mockResolvedValue({
    data: { userUpdateUsername: { errors, user: errors.length ? null : { id: "u1" } } },
  })

beforeEach(() => jest.clearAllMocks())

describe("UsernameSet", () => {
  it("before typing shows a quiet placeholder with the host from config", () => {
    show()
    expect(screen.getByText(LL.common.username().toLocaleLowerCase())).toBeTruthy()
    expect(screen.getByText("@test.host")).toBeTruthy()
    expect(screen.queryByTestId("name-badge-valid")).toBeNull()
    expect(saveOff()).toBe(true)
  })

  it("forms the address as the name is typed; a valid name shows the check", () => {
    show()
    type("marcia")
    expect(screen.getByLabelText("marcia@test.host")).toBeTruthy()
    expect(screen.getByTestId("name-status-valid")).toBeTruthy()
    expect(screen.getByTestId("name-badge-valid")).toBeTruthy()
    expect(saveOff()).toBe(false)
  })

  it("keeps Save off under three characters and says why", () => {
    show()
    type("ma")
    expect(saveOff()).toBe(true)
    fireEvent.press(screen.getByTestId("name-save"))
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(screen.getByTestId("name-input").props.accessibilityHint).toBe(E.tooShort())
    expect(screen.queryByTestId("name-status-error")).toBeNull()
  })

  const formatCases: [string, string, string][] = [
    ["over 50", "a".repeat(51), E.tooLong()],
    ["wrong characters", "ma-rc", E.invalidCharacter()],
    ["starts with a number", "1marcia", E.startsWithNumber()],
  ]
  for (const [name, typed, sentence] of formatCases) {
    it(`shows ${name} by symbol and reads the sentence`, () => {
      show()
      type(typed)
      const status = screen.getByLabelText(sentence)
      expect(within(status).getByTestId("sg-icon-alert")).toBeTruthy()
      expect(screen.getByTestId("name-badge-error")).toBeTruthy()
      expect(
        StyleSheet.flatten(screen.getByTestId("address-name").props.style)
          .textDecorationLine,
      ).toBe("line-through")
    })
  }

  it("shows a taken name by symbol, struck through, and reads the sentence", async () => {
    answer([{ code: "USERNAME_ERROR" }])
    show()
    type("marcia")
    fireEvent.press(screen.getByTestId("name-save"))
    const status = await screen.findByLabelText(E.addressUnavailable())
    expect(within(status).getByTestId("sg-icon-personOff")).toBeTruthy()
    expect(screen.getByTestId("name-badge-error")).toBeTruthy()
    expect(mockUpdate).toHaveBeenCalledWith({
      variables: { input: { username: "marcia" } },
    })
    type("marcia2")
    expect(screen.queryByTestId("name-status-error")).toBeNull()
  })

  it("shows an unknown error by symbol and reads the sentence", async () => {
    answer([{ code: "OTHER" }])
    show()
    type("marcia")
    fireEvent.press(screen.getByTestId("name-save"))
    const status = await screen.findByLabelText(E.unknownError())
    expect(within(status).getByTestId("sg-icon-alert")).toBeTruthy()
  })

  it("saves the name and goes on to Welcome", async () => {
    answer([])
    show()
    type("marcia")
    fireEvent.press(screen.getByTestId("name-save"))
    await waitFor(() =>
      expect(nav.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: "Welcome" }] }),
    )
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "user/update",
      payload: { username: "marcia" },
    })
    expect(mockSaveKey).toHaveBeenCalledWith(undefined, undefined, { username: "marcia" })
  })

  it("the X goes back when opened from inside the app", () => {
    show(true)
    fireEvent.press(screen.getByTestId("name-cancel"))
    expect(nav.popToTop).toHaveBeenCalled()
    expect(mockLogout).not.toHaveBeenCalled()
  })

  it("the X otherwise signs out to the first screen", () => {
    show(false)
    fireEvent.press(screen.getByTestId("name-cancel"))
    expect(mockLogout).toHaveBeenCalled()
    expect(nav.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: "getStarted" }] })
  })

  it("reads each new error sentence out once, as it appears", () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility")
    show()
    type("ma-rc")
    type("ma-rcd")
    type("1marcia")
    expect(announce.mock.calls).toEqual([[E.invalidCharacter()], [E.startsWithNumber()]])
    announce.mockRestore()
  })

  it("keeps the round letter away from a screen reader", () => {
    show()
    type("marcia")
    expect(isHiddenFromAccessibility(screen.getByTestId("name-letter"))).toBe(true)
  })

  it("a request that fails outright shows the unknown error", async () => {
    mockUpdate.mockRejectedValueOnce(new Error("offline"))
    show()
    type("marcia")
    fireEvent.press(screen.getByTestId("name-save"))
    expect(await screen.findByLabelText(E.unknownError())).toBeTruthy()
    expect(screen.getByTestId("name-save").props.accessibilityState.busy).toBe(false)
    expect(screen.getByTestId("name-input").props.editable).toBe(true)
    expect(nav.reset).not.toHaveBeenCalled()
  })

  it("draws in Obsidian", () => {
    show(false, "dark")
    type("marcia")
    expect(StyleSheet.flatten(screen.getByTestId("address-name").props.style).color).toBe(
      obsidian.nameCard.address.name,
    )
  })
})
