/**
 * The make-a-post screen keeps Post in the screen's pinned footer, outside
 * the scrolling content, so it is on screen however long the page is and
 * stays above the keyboard while typing.
 */
import React from "react"
import { Alert } from "react-native"
import { fireEvent, render, within } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import MakeNostrPost from "../post"

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  jest.requireActual("@app/i18n/i18n-util.sync").loadLocale("en")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ goBack: jest.fn(), isFocused: () => true }),
  useIsFocused: () => true,
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { hasPostedToNostr: true },
    updateState: jest.fn(),
  }),
}))
jest.mock("@app/components/explainer-video", () => ({ ExplainerVideo: () => null }))
jest.mock("react-native-image-picker", () => ({
  launchImageLibrary: jest.fn(),
  launchCamera: jest.fn(),
}))
jest.mock("@app/nostr/signer", () => ({ getSigner: jest.fn() }))
jest.mock("@app/utils/nostr/pool", () => ({ pool: {} }))
jest.mock("@app/utils/nostr/publish-helpers", () => ({
  publishEventToRelays: jest.fn(),
  getPublishingRelays: () => [],
}))
jest.mock("@app/nostr/runtime/NostrRuntime", () => ({
  nostrRuntime: { addEvent: jest.fn() },
}))
jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))

describe("make a post", () => {
  it("keeps Post in the pinned footer, not at the end of the scrolling page", () => {
    const screen = render(
      <ThemeProvider theme={theme}>
        <MakeNostrPost />
      </ThemeProvider>,
    )
    const footer = screen.getByTestId("screen-footer")
    expect(within(footer).getByTestId("post-submit")).toBeTruthy()
  })

  it("still refuses an empty post", () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined)
    const screen = render(
      <ThemeProvider theme={theme}>
        <MakeNostrPost />
      </ThemeProvider>,
    )
    fireEvent.press(screen.getByTestId("post-submit"))
    expect(alert).toHaveBeenCalled()
  })
})
