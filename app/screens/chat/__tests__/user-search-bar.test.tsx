/**
 * The chat search field: it waits for a pause in typing before asking the
 * network, always ends its spinner, says when nobody was found, and drops the
 * answer to an older search.
 */
import React from "react"
import { act, fireEvent, render } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import theme from "@app/rne-theme/theme"
import { loadLocale } from "@app/i18n/i18n-util.sync"

import { UserSearchBar } from "../UserSearchBar"

const mockQueryProfile = jest.fn()
const mockFetchNostrUsers = jest.fn()

jest.mock("nostr-tools", () => {
  const actual = jest.requireActual("nostr-tools")
  return {
    ...actual,
    nip05: { queryProfile: (alias: string) => mockQueryProfile(alias) },
  }
})
jest.mock("@app/utils/nostr", () => ({
  fetchNostrUsers: (...args: unknown[]) => mockFetchNostrUsers(...args),
  getGroupId: (keys: string[]) => [...keys].sort().join(","),
}))
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "flashapp.me" } },
  }),
}))
jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})
jest.mock("../chatContext", () => ({
  useChatContext: () => ({
    userPublicKey: "a".repeat(64),
    profileMap: new Map(),
    addEventToProfiles: jest.fn(),
  }),
}))

loadLocale("en")

const FOUND = "b".repeat(64)

const setup = () => {
  const setSearchedUsers = jest.fn()
  const onState = jest.fn()
  const utils = render(
    <ThemeProvider theme={theme}>
      <UserSearchBar
        setSearchedUsers={setSearchedUsers}
        onSearchStateChange={onState}
        placeholder="Search"
      />
    </ThemeProvider>,
  )
  const type = (text: string) =>
    fireEvent.changeText(utils.getByPlaceholderText("Search"), text)
  return { ...utils, setSearchedUsers, onState, type }
}

const pause = async (ms = 400) => {
  await act(async () => {
    jest.advanceTimersByTime(ms)
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
  })
}

describe("UserSearchBar", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers()
  })
  afterEach(() => jest.useRealTimers())

  it("asks the network once, after typing pauses", async () => {
    mockQueryProfile.mockResolvedValue({ pubkey: FOUND })
    const { type, setSearchedUsers, onState } = setup()
    type("m")
    type("ma")
    type("marcia")
    expect(mockQueryProfile).not.toHaveBeenCalled()
    await pause()
    expect(mockQueryProfile).toHaveBeenCalledTimes(1)
    expect(mockQueryProfile).toHaveBeenCalledWith("marcia@flashapp.me")
    expect(setSearchedUsers).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: FOUND, username: "marcia@flashapp.me" }),
    ])
    expect(onState).toHaveBeenLastCalledWith("found")
  })

  it("reports nobody found and stops the spinner", async () => {
    mockQueryProfile.mockResolvedValue(null)
    const { type, onState } = setup()
    type("nobody")
    expect(onState).toHaveBeenLastCalledWith("searching")
    await pause()
    expect(onState).toHaveBeenLastCalledWith("none")
  })

  it("reports nobody found when the lookup fails or the npub is bad", async () => {
    mockQueryProfile.mockRejectedValue(new Error("offline"))
    const { type, onState } = setup()
    type("marcia")
    await pause()
    expect(onState).toHaveBeenLastCalledWith("none")
    type("npub1notakey")
    await pause()
    expect(onState).toHaveBeenLastCalledWith("none")
    expect(mockFetchNostrUsers).not.toHaveBeenCalled()
  })

  it("drops the answer to an older search", async () => {
    let answerFirst: (v: { pubkey: string } | null) => void = () => {}
    mockQueryProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerFirst = resolve
        }),
    )
    mockQueryProfile.mockResolvedValue(null)
    const { type, setSearchedUsers, onState } = setup()
    type("old")
    await pause()
    type("newer")
    await pause()
    await act(async () => {
      answerFirst({ pubkey: FOUND })
      for (let i = 0; i < 10; i += 1) await Promise.resolve()
    })
    expect(setSearchedUsers).not.toHaveBeenCalledWith([
      expect.objectContaining({ id: FOUND }),
    ])
    expect(onState).toHaveBeenLastCalledWith("none")
  })

  it("clearing the field goes back to idle without a lookup", async () => {
    const { type, onState } = setup()
    type("mar")
    type("")
    await pause()
    expect(mockQueryProfile).not.toHaveBeenCalled()
    expect(onState).toHaveBeenLastCalledWith("idle")
  })
})
