/**
 * Reset of an eCash Card with a PIN and no owner, by its PIN (spec/APDU.md
 * RESET_CARD, "the reset by the PIN", D196): only an empty card, and only
 * with no top-up of it left to finish; one that holds money is refused with
 * a plain reason before any tap.
 */
import * as React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { configureStore } from "@reduxjs/toolkit"
import { Provider } from "react-redux"

import type { CardOperationOptions, CashuCardState } from "../../app/contexts/Flashcard"
import appTheme from "../../app/rne-theme/theme"
import { porcelain } from "../../app/rne-theme/style-guide"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { FlashcardV2ResetScreen } from "../../app/screens/card-screen/flashcard-v2-reset"
import rootReducer from "../../app/store/redux/reducers"
import { cardSetupSaved } from "../../app/store/redux/slices/flashcardV2Slice"
import {
  CardError,
  CardTap,
  Transceiver,
  WrongCardError,
} from "../../app/utils/cashu-card"
import {
  freezeSetupIntent,
  newSetupProgress,
  setupRecord,
} from "../../app/utils/cashu-card-owner-store"
import {
  PinOnlyResetRefused,
  PinOnlyResetUnknown,
} from "../../app/utils/cashu-card-pin-only"
import { cardRecord, cashuCardState } from "../helpers/cashu-card-state"

loadLocale("en")
const LL = i18nObject("en")

const PUBKEY = "02" + "ab".repeat(32)
const mockGoBack = jest.fn()
const mockToast = jest.fn()
const mockForget = jest.fn()
const mockReset = jest.fn()
const mockSettle = jest.fn()
const mockOwed = jest.fn()
const mockRun = jest.fn()
let mockCard: CashuCardState | undefined
let capturedOptions: CardOperationOptions | undefined
let mockRunError: unknown

jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../app/i18n/i18n-util").i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ goBack: mockGoBack, navigate: jest.fn() }),
}))
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("../helpers/safe-area-context-mock").build(),
)
jest.mock("@app/utils/toast", () => ({
  toastShow: (...args: unknown[]) => mockToast(...args),
}))
jest.mock("@app/utils/cashu-card-pin-only", () => ({
  ...jest.requireActual("@app/utils/cashu-card-pin-only"),
  resetPinOnlyCard: (...args: unknown[]) => mockReset(...args),
  settleLostReset: (...args: unknown[]) => mockSettle(...args),
}))
jest.mock("@app/utils/cashu-card-topup/engine", () => ({
  unfinishedHolder3xTopUps: (...args: unknown[]) => mockOwed(...args),
}))
jest.mock("@app/utils/cashu-card-topup/connected", () => ({ topUpStore: {} }))
jest.mock("@app/hooks", () => ({
  useFlashcard: () => ({
    cashuCard: mockCard,
    forgetCashuCard: () => mockForget(),
    runCardOperation: async (
      op: (t: Transceiver, report: (s: string) => void, tap: CardTap) => Promise<unknown>,
      pubkey: string,
      options?: CardOperationOptions,
    ) => {
      capturedOptions = options
      mockRun()
      if (mockRunError) throw mockRunError
      return op(jest.fn(), jest.fn(), { pubkey, version: [3, 2] })
    },
  }),
}))

let testStore = configureStore({ reducer: rootReducer })

const renderScreen = () =>
  render(
    <Provider store={testStore}>
      <ThemeProvider
        theme={createTheme({
          mode: "light",
          lightColors: appTheme.lightColors,
          darkColors: appTheme.darkColors,
        })}
      >
        <FlashcardV2ResetScreen />
      </ThemeProvider>
    </Provider>,
  )

const type = (digits: string) => {
  for (const d of digits) fireEvent.press(screen.getByTestId(`pin-${d}`))
}
const submit = () => act(async () => fireEvent.press(screen.getByTestId("reset-submit")))

/** A 3.2 card set up with its PIN alone, empty unless a test says. */
const pinOnly = (over: Partial<CashuCardState> = {}) =>
  cashuCardState({
    pubkey: PUBKEY,
    major: 3,
    minor: 2,
    version: "3.2",
    hasOwner: false,
    ownerKeySource: undefined,
    pinState: "set",
    unspent: 0,
    balance: 0,
    keysets: [],
    record: cardRecord({ mint: "https://forge.flashapp.me", design: "FL2" }),
    ...over,
  })

beforeEach(() => {
  jest.clearAllMocks()
  testStore = configureStore({ reducer: rootReducer })
  mockCard = pinOnly()
  mockRunError = undefined
  capturedOptions = undefined
  mockOwed.mockResolvedValue([])
  mockReset.mockResolvedValue({ keyKept: true })
})

describe("FlashcardV2ResetScreen", () => {
  it("resets an empty card by its PIN in one held tap, and drops its setup record", async () => {
    const intent = freezeSetupIntent({
      cardPubkey: PUBKEY,
      mint: "https://forge.flashapp.me",
      pin: "2614",
      pinOnly: true,
    })
    testStore.dispatch(
      cardSetupSaved(setupRecord(intent, newSetupProgress(), { status: "set-up" })),
    )
    renderScreen()
    expect(screen.getByTestId("reset-body").props.children).toBe(
      LL.FlashcardV2.pinOnlyResetShort(),
    )
    type("2614")
    await submit()
    expect(mockReset).toHaveBeenCalledWith(expect.anything(), {
      tap: { pubkey: PUBKEY, version: [3, 2] },
      pin: "2614",
      onWait: expect.any(Function),
    })
    expect(capturedOptions).toMatchObject({ holder3x: true })
    expect(testStore.getState().flashcardV2.setups?.[PUBKEY]).toBeUndefined()
    expect(mockForget).not.toHaveBeenCalled()
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.FlashcardV2.pinOnlyResetDone() }),
    )
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
  })

  it("a lost answer says the result is not known; the next hold reads the card and finishes", async () => {
    const intent = freezeSetupIntent({
      cardPubkey: PUBKEY,
      mint: "https://forge.flashapp.me",
      pin: "2614",
      pinOnly: true,
    })
    testStore.dispatch(
      cardSetupSaved(setupRecord(intent, newSetupProgress(), { status: "set-up" })),
    )
    mockReset.mockRejectedValueOnce(new PinOnlyResetUnknown(new Error("tag was lost")))
    renderScreen()
    type("2614")
    await submit()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.pinOnlyResetUnknown(),
    )
    expect(screen.queryByText(LL.FlashcardV2.pinOnlyResetFailed())).toBeNull()
    // Not cleared on a guess.
    expect(testStore.getState().flashcardV2.setups?.[PUBKEY]).toBeDefined()
    // One more hold: the card is read first, and the reset finished either way.
    mockSettle.mockResolvedValueOnce({ keyKept: true, resetNow: false })
    await submit()
    expect(mockReset).toHaveBeenCalledTimes(1)
    expect(mockSettle).toHaveBeenCalledWith(expect.anything(), {
      tap: { pubkey: PUBKEY, version: [3, 2] },
      pin: "2614",
      onWait: expect.any(Function),
    })
    expect(testStore.getState().flashcardV2.setups?.[PUBKEY]).toBeUndefined()
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.FlashcardV2.pinOnlyResetDone() }),
    )
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
  })

  it("a lost answer stays unknown through a wrong PIN on the next hold", async () => {
    mockReset.mockRejectedValueOnce(new PinOnlyResetUnknown(new Error("tag was lost")))
    renderScreen()
    type("2614")
    await submit()
    mockSettle.mockRejectedValueOnce(new CardError(0x63c1, "VERIFY_PIN"))
    await submit()
    type("2614")
    mockSettle.mockResolvedValueOnce({ keyKept: true, resetNow: true })
    await submit()
    expect(mockSettle).toHaveBeenCalledTimes(2)
    expect(mockReset).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
  })

  const OTHER = "03" + "cd".repeat(32)
  const saveSetup = () => {
    const intent = freezeSetupIntent({
      cardPubkey: PUBKEY,
      mint: "https://forge.flashapp.me",
      pin: "2614",
      pinOnly: true,
    })
    testStore.dispatch(
      cardSetupSaved(setupRecord(intent, newSetupProgress(), { status: "set-up" })),
    )
  }

  it("a lost answer, then a card with a new number that reads cleared: the record is cleared and the card forgotten", async () => {
    saveSetup()
    mockReset.mockRejectedValueOnce(new PinOnlyResetUnknown(new Error("tag was lost")))
    renderScreen()
    type("2614")
    await submit()
    expect(mockForget).not.toHaveBeenCalled()
    mockRunError = new WrongCardError(OTHER, { blank: true })
    await submit()
    expect(testStore.getState().flashcardV2.setups?.[PUBKEY]).toBeUndefined()
    expect(mockForget).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.pinOnlyResetNewNumber(),
    )
    expect(mockRun).toHaveBeenCalledTimes(2)
    // Finished: no hold is offered again.
    expect(screen.queryByTestId("reset-submit")).toBeNull()
    expect(mockRun).toHaveBeenCalledTimes(2)
    expect(mockGoBack).not.toHaveBeenCalled()
  })

  it("a lost answer, then a different card with a PIN: refused as a different card, the record kept", async () => {
    saveSetup()
    mockReset.mockRejectedValueOnce(new PinOnlyResetUnknown(new Error("tag was lost")))
    renderScreen()
    type("2614")
    await submit()
    mockRunError = new WrongCardError(OTHER, { blank: false })
    await submit()
    expect(testStore.getState().flashcardV2.setups?.[PUBKEY]).toBeDefined()
    expect(mockForget).not.toHaveBeenCalled()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.wrongCard(),
    )
    expect(screen.getByTestId("reset-submit")).toBeTruthy()
  })

  it("not unsure: a different card that reads cleared is still only a different card", async () => {
    saveSetup()
    mockRunError = new WrongCardError(OTHER, { blank: true })
    renderScreen()
    type("2614")
    await submit()
    expect(testStore.getState().flashcardV2.setups?.[PUBKEY]).toBeDefined()
    expect(mockForget).not.toHaveBeenCalled()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.wrongCard(),
    )
  })

  it("a card that came back under a new key is forgotten: it is a new card", async () => {
    mockReset.mockResolvedValue({ keyKept: false })
    renderScreen()
    type("2614")
    await submit()
    expect(mockForget).toHaveBeenCalledTimes(1)
  })

  it("a reset that kept the card's key shows the card cleared when the read after it is lost", async () => {
    renderScreen()
    type("2614")
    await submit()
    expect(capturedOptions?.assume).toEqual(expect.any(Function))
    const assume = capturedOptions?.assume as unknown as (result: {
      keyKept: boolean
    }) => Record<string, unknown>
    expect(assume({ keyKept: true })).toEqual({
      pinState: "unset",
      hasOwner: false,
      recordSet: false,
    })
    expect(assume({ keyKept: false })).toEqual({})
    expect(mockForget).not.toHaveBeenCalled()
  })

  it("warns before the tap that a top-up from another phone, not yet loaded, is lost", () => {
    renderScreen()
    // On the PIN step, before anything is typed or held.
    expect(screen.getByTestId("pin-entry")).toBeTruthy()
    expect(screen.getByTestId("reset-other-phone-warning").props.children).toBe(
      LL.FlashcardV2.pinOnlyResetOtherPhone(),
    )
    expect(mockRun).not.toHaveBeenCalled()
    expect(mockReset).not.toHaveBeenCalled()
  })

  it("draws the card picture and the PIN row", () => {
    renderScreen()
    expect(screen.getByTestId("reset-stage")).toBeTruthy()
    expect(screen.getByTestId("pin-entry")).toBeTruthy()
  })

  it("while the card is read, the hold line replaces the keypad", async () => {
    mockReset.mockReturnValueOnce(new Promise<never>(() => {}))
    renderScreen()
    type("2614")
    await act(async () => {
      fireEvent.press(screen.getByTestId("reset-submit"))
    })
    await waitFor(() =>
      expect(screen.getByTestId("reset-hold-line").props.children).toBe(
        LL.FlashcardV2.cardKeepHolding(),
      ),
    )
    expect(screen.queryByTestId("pin-1")).toBeNull()
  })

  it("the reset button is not the green one", () => {
    renderScreen()
    const paints = screen
      .getByTestId("reset-submit")
      .findAll((n) => Array.isArray(n.props.colors))
      .map((n) => n.props.colors)
    expect(paints).toContainEqual(porcelain.secondaryButton.surface.gradient?.colors)
    expect(paints).not.toContainEqual(porcelain.primaryButton.surface.gradient?.colors)
  })

  it("refuses a card that holds money with a plain reason, before any tap", () => {
    mockCard = pinOnly({ balance: 1500, unspent: 2 })
    renderScreen()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      "This eCash Card still holds money. Spend it before you reset the card.",
    )
    expect(screen.queryByTestId("reset-submit")).toBeNull()
    expect(mockReset).not.toHaveBeenCalled()
  })

  it("refuses when the card says it holds money, and nothing is reset", async () => {
    mockReset.mockRejectedValue(new PinOnlyResetRefused("funded"))
    renderScreen()
    type("2614")
    await submit()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.pinOnlyResetFunded(),
    )
    expect(screen.getByTestId("reset-close")).toBeTruthy()
    expect(mockGoBack).not.toHaveBeenCalled()
  })

  it("a refusal draws the card with no tick", async () => {
    mockReset.mockRejectedValue(new PinOnlyResetRefused("funded"))
    renderScreen()
    type("2614")
    await submit()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.pinOnlyResetFunded(),
    )
    expect(screen.getByTestId("reset-stage")).toBeTruthy()
    expect(screen.queryByTestId("reset-stage-done")).toBeNull()
  })

  it("refuses while a top-up of the card is not finished: the reset would strand it", async () => {
    mockOwed.mockResolvedValue([{ id: "t1" }])
    renderScreen()
    type("2614")
    await submit()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.finishTopUpFirst(),
    )
    expect(mockReset).not.toHaveBeenCalled()
  })

  it("a wrong PIN is typed again, with no tries count", async () => {
    mockReset.mockRejectedValueOnce(new CardError(0x63c1, "VERIFY_PIN"))
    renderScreen()
    type("9753")
    await submit()
    expect(screen.getByTestId("reset-error").props.children).toBe(
      LL.FlashcardV2.pinOnlyWrongPin(),
    )
    type("2614")
    await submit()
    expect(mockReset).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
  })

  it("an owned card is not reset here", () => {
    mockCard = pinOnly({ hasOwner: true })
    renderScreen()
    expect(screen.queryByTestId("reset-submit")).toBeNull()
  })
})
