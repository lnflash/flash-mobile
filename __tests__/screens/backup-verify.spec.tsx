// The recovery phrase check asks for WORDS_TO_CHECK words by position; the last
// right one records the backup and returns to the options by itself.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, waitFor } from "@testing-library/react-native"

import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import BackupVerify from "@app/screens/backup-screen/BackupVerify"
import {
  isWordAt,
  pickPositions,
  shuffled,
  WORDS_TO_CHECK,
} from "@app/screens/backup-screen/verify-words"

const PHRASE = "one two three four five six seven eight nine ten eleven twelve"
const WORDS = PHRASE.split(" ")

const mockUpdate = jest.fn()
const mockToast = jest.fn()
jest.mock("react-native-keychain", () => ({
  getInternetCredentials: jest.fn(async () => ({ password: PHRASE })),
}))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({ updateState: mockUpdate }),
}))
jest.mock("@app/utils/toast", () => ({
  toastShow: (...args: unknown[]) => mockToast(...args),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

loadLocale("en")
const en = i18nObject("en")

describe("verify-words", () => {
  it("picks the asked number of different positions in rising order", () => {
    for (let i = 0; i < 50; i += 1) {
      const p = pickPositions(12)
      expect(p).toHaveLength(WORDS_TO_CHECK)
      expect(new Set(p).size).toBe(WORDS_TO_CHECK)
      expect(p).toEqual([...p].sort((a, b) => a - b))
      expect(p.every((n) => n >= 0 && n < 12)).toBe(true)
    }
  })
  it("asks for every word of a short phrase and none of an empty one", () => {
    expect(pickPositions(3)).toEqual([0, 1, 2])
    expect(pickPositions(0)).toEqual([])
  })
  it("matches a word by its place, either copy of a repeated word", () => {
    const phrase = ["a", "b", "a"]
    expect(isWordAt(phrase, 0, "a")).toBe(true)
    expect(isWordAt(phrase, 1, "a")).toBe(false)
    expect(isWordAt(phrase, 5, "a")).toBe(false)
  })
  it("shuffles into a new array holding the same words", () => {
    const input = [...WORDS]
    const out = shuffled(input)
    expect(input).toEqual(WORDS)
    expect([...out].sort()).toEqual([...WORDS].sort())
  })
})

const setup = () => {
  const navigation = { navigate: jest.fn(), replace: jest.fn(), goBack: jest.fn() }
  const screen = render(
    <ThemeProvider theme={createTheme({})}>
      <BackupVerify
        navigation={navigation as never}
        route={{ key: "k", name: "BackupVerify" } as never}
      />
    </ThemeProvider>,
  )
  return { navigation, screen }
}

/** The position the title asks for, 1-based. */
const asked = (screen: ReturnType<typeof render>) => {
  const text = String(screen.getByTestId("backup-verify-title").props.children)
  return Number(text.match(/\d+/)?.[0])
}

beforeEach(() => jest.clearAllMocks())

describe("BackupVerify", () => {
  it("records the backup after four right taps and returns to the options", async () => {
    const { navigation, screen } = setup()
    await waitFor(() => expect(screen.getByTestId("backup-verify-title")).toBeTruthy())
    expect(screen.getByTestId("backup-verify-progress").props.children).toBe(
      en.BackupVerify.progress({ done: 1, total: WORDS_TO_CHECK }),
    )
    for (let i = 0; i < WORDS_TO_CHECK; i += 1) {
      const word = WORDS[asked(screen) - 1]
      expect(mockUpdate).not.toHaveBeenCalled()
      fireEvent.press(screen.getByLabelText(word))
    }
    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith("BackupOptions"))
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    const next = mockUpdate.mock.calls[0][0]({ backedUpBtcWallet: false, other: 1 })
    expect(next).toEqual({ backedUpBtcWallet: true, other: 1 })
    expect(mockToast).toHaveBeenCalledTimes(1)
  })

  it("a wrong word says which word and offers a new try, recording nothing", async () => {
    const { navigation, screen } = setup()
    await waitFor(() => expect(screen.getByTestId("backup-verify-title")).toBeTruthy())
    const position = asked(screen)
    const wrong = WORDS.find((_, i) => i !== position - 1) as string
    fireEvent.press(screen.getByLabelText(wrong))
    expect(screen.getByTestId("backup-verify-title").props.children).toBe(
      en.BackupVerify.wrongWord({ position }),
    )
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(navigation.navigate).not.toHaveBeenCalled()
    fireEvent.press(screen.getByText(en.BackupVerify.tryAgain()))
    expect(screen.getByTestId("backup-verify-title").props.children).toMatch(
      /^Tap word number/,
    )
    expect(screen.queryByText(en.BackupVerify.tryAgain())).toBeNull()
  })
})

describe("BackupVerify without a phrase", () => {
  it("leaves the check when the keychain has none", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const keychain = require("react-native-keychain")
    keychain.getInternetCredentials.mockResolvedValueOnce(false)
    const { navigation } = setup()
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1))
  })
})
