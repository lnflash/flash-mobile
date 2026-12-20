/**
 * Settings › Nostr › Advanced › Import nsec — what the form tells the user.
 *
 * Contract under test:
 *  - accepted → "Key imported" alert, the signed-in account is stamped as the
 *    owner; with chat off the alert offers to turn it on and changes nothing
 *    until that is tapped.
 *  - refused (NPUB_NOT_AVAILABLE) → never the Success alert; the error shows
 *    in the form, no owner stamp, `onSubmit` reports failure. Shared phone: B
 *    imports A's nsec, A holds it on the backend.
 */
import React from "react"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { Alert } from "react-native"
import * as Keychain from "react-native-keychain"
import { fireEvent, render, waitFor } from "@testing-library/react-native"
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools"
import { getNostrKeyOwner, setNostrKeyOwner } from "@app/nostr/key-owner"
import {
  KEYCHAIN_NOSTRCREDS_KEY,
  NSEC_REGISTERED_ELSEWHERE_ERROR,
} from "@app/components/import-nsec/utils"

const mockUserUpdateNpub = jest.fn()

jest.mock("@rneui/themed", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const RN = require("react-native")
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const ReactLib = require("react")
  const Input = ({
    value,
    onChangeText,
    placeholder,
    errorMessage,
  }: {
    value: string
    onChangeText: (t: string) => void
    placeholder: string
    errorMessage: string
  }) =>
    ReactLib.createElement(
      RN.View,
      null,
      ReactLib.createElement(RN.TextInput, { value, onChangeText, placeholder }),
      errorMessage ? ReactLib.createElement(RN.Text, null, errorMessage) : null,
    )
  return {
    Text: RN.Text,
    Input,
    useTheme: () => ({ theme: { colors: {} } }),
    makeStyles: () => () => ({}),
  }
})

jest.mock("@app/graphql/generated", () => ({
  useUserUpdateNpubMutation: () => [mockUserUpdateNpub],
  useHomeAuthedQuery: () => ({ data: { me: { id: "account-b", npub: null } } }),
}))

let mockChatEnabled = true
const mockUpdateState = jest.fn()
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { chatEnabled: mockChatEnabled },
    updateState: mockUpdateState,
  }),
}))

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject } = jest.requireActual("@app/i18n/i18n-util")
  jest.requireActual("@app/i18n/i18n-util.sync").loadLocale("en")
  return { useI18nContext: () => ({ LL: i18nObject("en"), locale: "en" }) }
})

jest.mock("@app/graphql/is-authed-context", () => ({
  useIsAuthed: () => true,
}))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { NsecInputForm } = require("@app/components/import-nsec/import-nsec-form")

const newKey = () => {
  const sk = generateSecretKey()
  return { nsec: nip19.nsecEncode(sk), npub: nip19.npubEncode(getPublicKey(sk)) }
}

// The first render transforms nostr-tools and the RN form stack; under
// `--runInBand` after other suites that can exceed the default 5s.
jest.setTimeout(30000)

describe("NsecInputForm", () => {
  let alertSpy: jest.SpyInstance
  let onSubmit: jest.Mock

  const submit = (nsec: string) => {
    const screen = render(<NsecInputForm onSubmit={onSubmit} />)
    fireEvent.changeText(screen.getByPlaceholderText("nsec1..."), nsec)
    fireEvent.press(screen.getByText("Submit"))
    return screen
  }

  beforeEach(async () => {
    await AsyncStorage.clear()
    await Keychain.resetInternetCredentials({ server: KEYCHAIN_NOSTRCREDS_KEY })
    jest.clearAllMocks()
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {})
    jest.spyOn(console, "warn").mockImplementation(() => {})
    jest.spyOn(console, "error").mockImplementation(() => {})
    onSubmit = jest.fn()
    mockChatEnabled = true
  })

  it("shows success and stamps the signed-in account as owner when accepted", async () => {
    const { nsec, npub } = newKey()
    mockUserUpdateNpub.mockResolvedValue({ data: { userUpdateNpub: { errors: [] } } })
    submit(nsec)
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(nsec, true))
    expect(mockUserUpdateNpub).toHaveBeenCalledWith({
      variables: { input: { npub } },
    })
    expect(alertSpy).toHaveBeenCalledWith("Key imported")
    // The owner stamp must flow through the rendered form's wiring
    // (`accountId: dataAuthed?.me?.id`), not only through the util.
    expect(await getNostrKeyOwner(npub)).toBe("account-b")
  })

  it("with chat off, says so and turns chat on only when asked", async () => {
    mockChatEnabled = false
    const { nsec } = newKey()
    mockUserUpdateNpub.mockResolvedValue({ data: { userUpdateNpub: { errors: [] } } })
    submit(nsec)
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(nsec, true))
    expect(mockUpdateState).not.toHaveBeenCalled()

    const [title, body, buttons] = alertSpy.mock.calls[0]
    expect(title).toBe("Key imported")
    expect(body).toContain("Chat is off")
    expect(buttons.map((button: { text: string }) => button.text)).toEqual([
      "Not now",
      "Turn on chat",
    ])
    buttons[1].onPress()
    const update = mockUpdateState.mock.calls[0][0]
    expect(update({ chatEnabled: false })).toEqual({ chatEnabled: true })
  })

  it("never shows success when the backend refuses the key", async () => {
    // Shared phone: B (signed in) imports A's nsec. B's own key must survive
    // the refusal — it is the only copy that decrypts DMs to B's npub.
    const previous = newKey()
    await Keychain.setInternetCredentials(
      KEYCHAIN_NOSTRCREDS_KEY,
      KEYCHAIN_NOSTRCREDS_KEY,
      previous.nsec,
    )
    await setNostrKeyOwner(previous.npub, "account-b")
    const { nsec, npub } = newKey()
    mockUserUpdateNpub.mockResolvedValue({
      data: { userUpdateNpub: { errors: [{ code: "NPUB_NOT_AVAILABLE" }] } },
    })
    const screen = submit(nsec)
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(nsec, false))
    expect(alertSpy).not.toHaveBeenCalled()
    expect(screen.getByText(NSEC_REGISTERED_ELSEWHERE_ERROR)).toBeTruthy()
    expect(await getNostrKeyOwner(npub)).toBeNull()
    const stored = await Keychain.getInternetCredentials(KEYCHAIN_NOSTRCREDS_KEY)
    expect(stored && stored.password).toBe(previous.nsec)
    expect(await getNostrKeyOwner(previous.npub)).toBe("account-b")
  })
})
