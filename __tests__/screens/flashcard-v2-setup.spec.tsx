/**
 * ENG-675: setting up a Cashu card (card protocol 2.0; architect's decisions
 * 14 and 15). Before the tap, off the card: the owner key (the seed's, or a
 * random one that lives only on this phone, which the screen says) and the tip
 * header for the clock's anchor. Then one tap, owner last: the PIN when one is
 * chosen, the record, the key saved, SET_OWNER. A setup cut short is finished
 * by the next tap with the key already saved.
 */
import * as React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { configureStore } from "@reduxjs/toolkit"
import { Provider } from "react-redux"
import { NfcError } from "react-native-nfc-manager"

import type { CardOperationOptions, CashuCardState } from "../../app/contexts/Flashcard"
import appTheme from "../../app/rne-theme/theme"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import {
  FlashcardV2SetupScreen,
  setUpFailure,
} from "../../app/screens/card-screen/flashcard-v2-setup"
import {
  CardError,
  CardNeedsUpdateError,
  CardProtocolError,
  CardTap,
  Transceiver,
  WrongCardError,
  verifyCardPin,
} from "../../app/utils/cashu-card"
import { RelayUnsettledError } from "../../app/utils/cashu-card-relay"
import {
  NO_LIMITS,
  ownerPublicKey,
  ownerSigner,
  setLimits,
} from "../../app/utils/cashu-card-owner"
import { FAKE_OWNER_KEY, FakeCard, createFakeCard } from "../helpers/fake-cashu"
import { cardRecord, cashuCardState } from "../helpers/cashu-card-state"
import { isolatedMintName } from "../../app/utils/cashu-card-format"
import { HEADER_VECTORS, headerBytes } from "../helpers/block-headers"
import rootReducer from "../../app/store/redux/reducers"
import type { FlashcardV2Slice } from "../../app/store/redux/slices/flashcardV2Slice"
import { CASHU_MINT_URL } from "../../app/config/appinfo"
import type { CardSetup as CardSetupRecord } from "../../app/utils/cashu-card-owner-store"
import {
  PIN_ONLY_LIMITS,
  PinOnlyCardClearedError,
} from "../../app/utils/cashu-card-pin-only"

loadLocale("en")
const LL = i18nObject("en")

const mockGoBack = jest.fn()
const mockToast = jest.fn()
const mockNewOwnerKey = jest.fn()
const mockOwnerKeyFor = jest.fn()
const mockSaveOwnerKey = jest.fn()
const mockRefreshTipHeader = jest.fn()
const mockFetchKeysetUnits = jest.fn()
/** The real freezeSetupIntent and setUpCard, watched: a retry must not freeze again. */
const mockFreezeSetupIntent = jest.fn()
const mockSetUpCard = jest.fn()
const mockHolder31Key = jest.fn()
const mockSetUpHolder31 = jest.fn()
const mockRunKeys = jest.fn()
let mockSignedIn = true
/** flushPersisted, as the screen awaits it before each card write (ENG-826). */
const mockFlushPersisted = jest.fn()
let mockCard: CashuCardState | undefined
let capturedOptions: CardOperationOptions | undefined
type Op = (
  t: Transceiver,
  report: (text: string) => void,
  tap: CardTap,
) => Promise<unknown>
let mockRunResult: (op: Op) => Promise<unknown>

jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => mockSignedIn }))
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
jest.mock("@app/utils/cashu-card-bridge", () => ({
  ...jest.requireActual("@app/utils/cashu-card-bridge"),
  cardMintUrl: () => "https://mint.test",
}))
jest.mock("@app/utils/cashu-mint", () => ({
  ...jest.requireActual("@app/utils/cashu-mint"),
  fetchKeysetUnits: (...args: unknown[]) => mockFetchKeysetUnits(...args),
}))
jest.mock("@app/utils/cashu-card-headers", () => ({
  ...jest.requireActual("@app/utils/cashu-card-headers"),
  refreshTipHeader: (...args: unknown[]) => mockRefreshTipHeader(...args),
}))
jest.mock("@app/utils/cashu-card-owner-store", () => ({
  ...jest.requireActual("@app/utils/cashu-card-owner-store"),
  holder31OwnerKey: (...args: unknown[]) => mockHolder31Key(...args),
  setUpHolder31: (...args: unknown[]) => mockSetUpHolder31(...args),
  newOwnerKey: (...args: unknown[]) => mockNewOwnerKey(...args),
  ownerKeyFor: (...args: unknown[]) => mockOwnerKeyFor(...args),
  saveOwnerKey: (...args: unknown[]) => mockSaveOwnerKey(...args),
  freezeSetupIntent: (...args: unknown[]) => mockFreezeSetupIntent(...args),
  setUpCard: (...args: unknown[]) => mockSetUpCard(...args),
}))
const actualOwnerStore = jest.requireActual("@app/utils/cashu-card-owner-store")
mockFreezeSetupIntent.mockImplementation(actualOwnerStore.freezeSetupIntent)
mockSetUpCard.mockImplementation(actualOwnerStore.setUpCard)
/** Whether the phone holds a recovery phrase: yes, unless a PIN-only test says no. */
const mockHasPhrase = jest.fn(async () => true)
const mockSetUpPinOnly = jest.fn()
const mockForget = jest.fn()
jest.mock("@app/utils/cashu-card-pin-only", () => ({
  ...jest.requireActual("@app/utils/cashu-card-pin-only"),
  hasRecoveryPhrase: () => mockHasPhrase(),
  setUpPinOnly: (...args: unknown[]) => mockSetUpPinOnly(...args),
}))
jest.mock("@app/store/redux", () => ({
  ...jest.requireActual("@app/store/redux"),
  flushPersisted: (...args: unknown[]) => mockFlushPersisted(...args),
}))
jest.mock("@app/hooks", () => ({
  useFlashcard: () => ({
    cashuCard: mockCard,
    forgetCashuCard: () => mockForget(),
    runCardOperation: async (op: Op, pubkey: string, options?: CardOperationOptions) => {
      mockRunKeys(pubkey)
      capturedOptions = options
      return mockRunResult(op)
    },
  }),
}))

/** A store as the app's, unpersisted: `flashcardV2` as a restart rehydrates it. */
const newStore = (flashcardV2?: FlashcardV2Slice) =>
  configureStore({
    reducer: rootReducer,
    ...(flashcardV2
      ? { preloadedState: { flashcardV2 } as Parameters<typeof rootReducer>[0] }
      : {}),
  })
let testStore = newStore()
/** What `flushPersisted` put on disk last: the slice a restart rehydrates. */
let disk: FlashcardV2Slice | undefined
const flushToDisk = async () => {
  disk = JSON.parse(JSON.stringify(testStore.getState().flashcardV2))
}
beforeEach(() => {
  testStore = newStore()
  mockSignedIn = true
  disk = undefined
  mockFlushPersisted.mockImplementation(flushToDisk)
})

const SEED_KEY = { privateKey: FAKE_OWNER_KEY, source: "seed", saved: false }
/**
 * ENG-827: what follows SET_OWNER in the same tap, as INS hex: GET_NONCE and
 * SET_LIMIT, GET_NONCE and ALLOW_LOAD, then GET_INFO and GET_CARD.
 */
/**
 * After SET_OWNER with no limits wanted (ENG-827): ALLOW_LOAD and the
 * verifying read, and no SET_LIMIT (spec/APDU.md Personalisation: "if the
 * holder wants limits").
 */
const VERIFY_TAIL = ["44", "45", "1", "16"]
/** After SET_OWNER with limits: the owner's SET_LIMIT, ALLOW_LOAD and the read. */
const LIMITS_TAIL = ["44", "34", "44", "45", "1", "16"]
/** A sealed-PIN setup's reads and writes up to SET_OWNER, as INS hex (ENG-825, ENG-826). */
/** The toast of a setup the card confirmed (ENG-827). */
const VERIFIED = LL.FlashcardV2.setUpVerified()
const SEALED_PIN_SETUP = ["1", "16", "44", "41", "44", "40", "32", "16", "saved", "43"]
/** The applet version setup writes to (ENG-825). */
const V22: [number, number] = [2, 2]
/** runCardOperation as the provider runs it: `op` on `card`, with the tap's SELECT and GET_PUBKEY. */
const runOn =
  (card: FakeCard, version: number[] = V22, pubkey = card.pubkey) =>
  (op: Op) =>
    op(card.transceive, () => undefined, { version, pubkey })
const hex = (bytes: number[]) =>
  bytes.map((b) => b.toString(16).padStart(2, "0")).join("")

/** Renders with no wait for the intro: a card refused before it never shows one. */
const renderPlain = () =>
  render(
    <Provider store={testStore}>
      <ThemeProvider
        theme={createTheme({
          mode: "light",
          lightColors: appTheme.lightColors,
          darkColors: appTheme.darkColors,
        })}
      >
        <FlashcardV2SetupScreen />
      </ThemeProvider>
    </Provider>,
  )

const renderScreen = async () => {
  const rendered = renderPlain()
  await waitFor(() => expect(screen.getByTestId("setup-intro")).toBeTruthy())
  return rendered
}

const type = (digits: string) => {
  for (const d of digits) fireEvent.press(screen.getByTestId(`pin-${d}`))
}
const errorText = () => screen.getByTestId("setup-error").props.children

/** Chooses `pin` (new and confirm) and taps. */
const chooseAndTap = async (pin: string, confirm = pin) => {
  fireEvent.press(screen.getByTestId("setup-choose-pin"))
  type(pin)
  fireEvent.press(screen.getByTestId("pin-next"))
  type(confirm)
  fireEvent.press(screen.getByTestId("pin-next"))
  await act(async () => {
    fireEvent.press(screen.getByTestId("setup-tap"))
  })
}

/** A fresh fake card and the screen's mocks, as the first set-up opens it. */
const freshSetup = () => {
  jest.clearAllMocks()
  capturedOptions = undefined
  const order: string[] = []
  const card = createFakeCard(128, { owner: null, sealed: true, version: V22 })
  const answer = card.transceive.getMockImplementation()!
  card.transceive.mockImplementation(async (apdu) => {
    order.push(apdu[1].toString(16))
    return answer(apdu)
  })
  mockCard = cashuCardState({
    pubkey: card.pubkey,
    major: 2,
    minor: 2,
    version: "2.2",
    record: cardRecord({ recordSet: false, mint: "", design: null }),
    hasOwner: false,
    recordSet: false,
    pinState: "unset",
    unspent: 0,
    balance: 0,
    ownerKeySource: undefined,
  })
  mockRunResult = runOn(card)
  mockOwnerKeyFor.mockResolvedValue(undefined)
  mockNewOwnerKey.mockResolvedValue(SEED_KEY)
  mockSaveOwnerKey.mockImplementation(async () => {
    order.push("saved")
  })
  mockRefreshTipHeader.mockResolvedValue({
    bytes: headerBytes(HEADER_VECTORS[2]),
    time: HEADER_VECTORS[2].time,
  })
  return { card, order }
}

describe("FlashcardV2SetupScreen", () => {
  let card: FakeCard
  let order: string[]
  /** `c`'s own answers, each INS noted in `order`. */
  const trace = (c: FakeCard) => {
    const answer = c.transceive.getMockImplementation()!
    return async (apdu: number[]) => {
      order.push(apdu[1].toString(16))
      return answer(apdu)
    }
  }

  beforeEach(() => {
    const fresh = freshSetup()
    card = fresh.card
    order = fresh.order
  })
  it("says setup makes this phone the owner, that an empty card belongs to the first phone that sets it up, and that the key comes from the recovery phrase", async () => {
    await renderScreen()
    expect(screen.getByText(LL.FlashcardV2.setUpIntro())).toBeTruthy()
    expect(screen.getByText(LL.FlashcardV2.setUpFirstPhone())).toBeTruthy()
    expect(screen.getByTestId("setup-key-seed").props.children).toBe(
      LL.FlashcardV2.setUpKeySeed(),
    )
    expect(mockNewOwnerKey).toHaveBeenCalledWith(card.pubkey)
  })

  it("says the owner key lives only on this phone when the phone has no recovery phrase", async () => {
    mockNewOwnerKey.mockResolvedValue({
      privateKey: "11".repeat(32),
      source: "device",
      saved: false,
    })
    await renderScreen()
    expect(screen.getByTestId("setup-key-device").props.children).toBe(
      "This card's owner key lives only on this phone. If you lose the phone, nobody can change the card's PIN or limits again.",
    )
  })

  it("with a PIN: SET_PIN and VERIFY_PIN (sealed), SET_CARD, the key saved, then SET_OWNER with the tip as its anchor, in one tap", async () => {
    await renderScreen()

    await chooseAndTap("2468")

    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    // The two sealed PIN commands each ask the card for its PIN key first.
    // GET_CARD is read with GET_INFO before anything is written (ENG-825).
    // ENG-826: SET_CARD is read back (GET_CARD) before the key is saved.
    expect(order).toEqual([...SEALED_PIN_SETUP, ...VERIFY_TAIL])
    expect(mockSaveOwnerKey).toHaveBeenCalledWith(card.pubkey, SEED_KEY)
    expect(card.owner()).toBe(hex(ownerPublicKey(FAKE_OWNER_KEY)))
    expect(card.pin()).toBe("2468")
    expect(card.record()).toEqual({ set: true, mint: "https://mint.test" })
    expect(disk?.setups?.[card.pubkey]?.intent.design).toBe("FL2")
    expect(disk?.setups?.[card.pubkey]?.verification?.held.design).toBe("FL2")
    expect(card.now()).toBe(HEADER_VECTORS[2].time)
    expect(capturedOptions).toEqual({
      changesSlots: true,
      assume: expect.any(Function),
      learned: expect.any(Function),
    })
    const learned = capturedOptions?.learned as (outcome: string) => unknown
    expect(learned("verified")).toEqual({ ownerKeySource: "seed", ownerPaymentLimit: 0 })
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: "success", message: VERIFIED }),
    )
    expect(JSON.stringify(mockToast.mock.calls)).not.toContain("2468")
  })

  it("without a PIN: SET_CARD, the key saved, SET_OWNER; and it says what a card with no PIN is", async () => {
    await renderScreen()
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    expect(screen.getByTestId("setup-tap-note").props.children).toBe(
      LL.FlashcardV2.setUpNoPinNote(),
    )
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(order).toEqual(["1", "16", "32", "16", "saved", "43", ...VERIFY_TAIL])
    expect(card.pin()).toBeUndefined()
    // No limits assumed: a verified tap re-reads them, an already-mine one
    // wrote none.
    const assume = capturedOptions?.assume
    expect(typeof assume === "function" && assume("already-mine")).toEqual({
      hasOwner: true,
      recordSet: true,
      record: { recordSet: true },
    })
  })

  it("sends no anchor when the phone has no tip header: SET_OWNER carries the key alone", async () => {
    mockRefreshTipHeader.mockResolvedValue(undefined)
    await renderScreen()
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled())
    const setOwner = card.transceive.mock.calls
      .map(([apdu]) => apdu)
      .find((a) => a[1] === 0x43)
    expect(setOwner?.[4]).toBe(65)
    expect(card.now()).toBe(0)
  })

  it("an open card that has a PIN from before is refused at the intro, before a PIN is typed: nothing is tapped", async () => {
    mockCard = { ...(mockCard as CashuCardState), pinState: "set" }
    renderPlain()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpPinSet()))
    expect(screen.getByTestId("setup-close")).toBeTruthy()
    expect(screen.queryByTestId("setup-choose-pin")).toBeNull()
    expect(screen.queryByTestId("setup-no-pin")).toBeNull()
    expect(order).toEqual([])
  })

  const refusedAtIntro = async (overrides: Partial<CashuCardState>, message: string) => {
    mockCard = { ...(mockCard as CashuCardState), ...overrides }
    renderPlain()
    await waitFor(() => expect(errorText()).toBe(message))
    expect(screen.getByTestId("setup-close")).toBeTruthy()
    expect(order).toEqual([])
  }
  for (const [name, overrides, message] of [
    ["owned", { hasOwner: true }, () => LL.FlashcardV2.setUpAlreadyOwned()],
    ["funded", { unspent: 2, balance: 10 }, () => LL.FlashcardV2.setUpInUse()],
  ] as [string, Partial<CashuCardState>, () => string][]) {
    it(`a card already read as ${name} is refused at the intro`, () =>
      refusedAtIntro(overrides, message()))
  }

  it("a mismatched confirmation goes back to the new PIN and taps nothing", async () => {
    await renderScreen()
    fireEvent.press(screen.getByTestId("setup-choose-pin"))
    type("2468")
    fireEvent.press(screen.getByTestId("pin-next"))
    type("2469")
    fireEvent.press(screen.getByTestId("pin-next"))
    expect(errorText()).toBe(LL.FlashcardV2.pinMismatch())
    expect(screen.getByTestId("pin-step-title").props.children).toBe(
      LL.FlashcardV2.newPin(),
    )
    expect(order).toEqual([])
  })

  it("a tap lost once SET_OWNER went out says to tap again, and the next tap finds this phone the owner with the key it saved", async () => {
    const answer = card.transceive.getMockImplementation()!
    card.transceive.mockImplementation(async (apdu) => {
      const response = await answer(apdu)
      if (apdu[1] === 0x43) throw new Error("Tag was lost")
      return response
    })
    await renderScreen()
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    // The key was saved before SET_OWNER, which landed.
    expect(mockSaveOwnerKey).toHaveBeenCalledTimes(1)
    expect(card.owner()).toBe(hex(ownerPublicKey(FAKE_OWNER_KEY)))

    // Tap again: the card has an owner, and takes this phone's proof.
    card.transceive.mockImplementation(answer)
    card.transceive.mockClear()
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    // ENG-826: SET_OWNER had gone out, so the record is read back and the
    // wallet's record finished. ENG-827: the verifying read under the grant;
    // the card's limits are already the intent's (none), so no SET_LIMIT.
    expect(card.ins()).toEqual([0x01, 0x44, 0x45, 0x01, 0x16])
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.FlashcardV2.setUpVerified() }),
    )
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "set-up",
      heldByCard: { mint: "https://mint.test", unit: 0, refundKey: null, design: "FL2" },
      verification: { held: { owner: true, day: 0, rollBudget: 7 } },
    })
  })

  it("resumes with the key saved for the card, not a new one", async () => {
    const saved = { privateKey: "33".repeat(32), source: "device", saved: true }
    mockOwnerKeyFor.mockResolvedValue(saved)
    await renderScreen()
    expect(mockNewOwnerKey).not.toHaveBeenCalled()
    expect(screen.getByTestId("setup-key-device")).toBeTruthy()
  })

  it("a card another phone already owns says so and ends the setup: nothing is written", async () => {
    card = createFakeCard(128, { owner: "11".repeat(32), version: V22 })
    mockRunResult = runOn(card)
    await renderScreen()
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpAlreadyOwned()))
    expect(screen.getByTestId("setup-close")).toBeTruthy()
    expect(card.ins()).toEqual([0x01, 0x44, 0x45])
  })

  it("a card holding funds cannot be set up", async () => {
    card.slots[0] = [1, ...new Array(81).fill(1)]
    await renderScreen()
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpInUse()))
    expect(order).toEqual(["1", "16"])
  })

  // ENG-825: the guard before any write, as the holder sees it.
  describe("the guard before any write (ENG-825)", () => {
    const tapNoPin = async () => {
      fireEvent.press(screen.getByTestId("setup-no-pin"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
    }
    /** Every INS sent was a read. */
    const onlyReads = () =>
      expect(order.filter((ins) => !["1", "10", "16", "a4"].includes(ins))).toEqual([])

    for (const [label, arrange, message] of [
      [
        "a used card",
        () => {
          card.slots[5] = [2, ...new Array(81).fill(1)]
        },
        () => LL.FlashcardV2.setUpUsed(),
      ],
      [
        "a locked card",
        () => {
          card = createFakeCard(128, { owner: null, version: V22, locked: true })
          card.transceive.mockImplementation(trace(card))
          mockRunResult = runOn(card)
        },
        () => LL.FlashcardV2.setUpLocked(),
      ],
      [
        "a card with limits",
        () => {
          card = createFakeCard(128, { owner: null, version: V22, limits: { day: 5000 } })
          card.transceive.mockImplementation(trace(card))
          mockRunResult = runOn(card)
        },
        () => LL.FlashcardV2.setUpLimitsSet(),
      ],
      [
        "an applet older than 2.2",
        () => {
          card = createFakeCard(128, { owner: null, version: [2, 1] })
          card.transceive.mockImplementation(trace(card))
          mockRunResult = runOn(card, [2, 1])
        },
        () => LL.FlashcardV2.setUpNeedsApplet(),
      ],
    ] as [string, () => void, () => string][]) {
      it(`${label} is refused inline, for good: Close, and nothing written`, async () => {
        arrange()
        await renderScreen()
        await tapNoPin()
        await waitFor(() => expect(errorText()).toBe(message()))
        expect(screen.getByTestId("setup-close")).toBeTruthy()
        expect(screen.queryByTestId("setup-tap")).toBeNull()
        onlyReads()
        expect(mockSaveOwnerKey).not.toHaveBeenCalled()
      })
    }

    it("a newer 2.x applet asks for a Flash update, and sends nothing at all", async () => {
      mockRunResult = runOn(card, [2, 3])
      await renderScreen()
      await tapNoPin()
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpNeedsAppUpdate()))
      expect(screen.getByTestId("setup-close")).toBeTruthy()
      expect(screen.queryByTestId("setup-tap")).toBeNull()
      expect(order).toEqual([])
    })

    it("a newer applet major, refused at SELECT, asks for a Flash update for good", async () => {
      // runCardOperation's SELECT throws this for a 3.x applet (checkVersion).
      mockRunResult = () => Promise.reject(new CardNeedsUpdateError("newer"))
      await renderScreen()
      await tapNoPin()
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpNeedsAppUpdate()))
      expect(screen.getByTestId("setup-close")).toBeTruthy()
      expect(screen.queryByTestId("setup-tap")).toBeNull()
      expect(mockSaveOwnerKey).not.toHaveBeenCalled()
    })

    it("a card whose record names another mint says which, for good", async () => {
      // The screen read the card with no record; its record names mint.test
      // by the tap, and the holder chose Minibits.
      card = createFakeCard(128, { owner: null, version: V22, record: true })
      card.transceive.mockImplementation(trace(card))
      mockRunResult = runOn(card)
      await renderScreen()
      fireEvent.press(screen.getByTestId("setup-mint-change"))
      fireEvent.press(screen.getByTestId("setup-mint-option-Minibits"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-mint-next"))
      })
      await tapNoPin()
      await waitFor(() =>
        expect(errorText()).toBe(
          LL.FlashcardV2.setUpOtherMint({ mint: isolatedMintName("https://mint.test") }),
        ),
      )
      expect(screen.getByTestId("setup-close")).toBeTruthy()
      onlyReads()
      expect(card.record()).toEqual({ set: true, mint: "https://mint.test" })
    })

    it("an answer framed wrong says the card could not be read, and to tap again: not the uncertain copy", async () => {
      const answer = card.transceive.getMockImplementation()!
      card.transceive.mockImplementation(async (apdu) => {
        const response = await answer(apdu)
        // GET_INFO cut to 30 bytes.
        return apdu[1] === 0x01 ? [...response.slice(0, 30), 0x90, 0x00] : response
      })
      await renderScreen()
      await tapNoPin()
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUnreadable()))
      expect(errorText()).not.toBe(LL.FlashcardV2.setUpUncertain())
      expect(screen.getByTestId("setup-tap")).toBeTruthy()
      expect(card.ins()).toEqual([0x01])
    })

    it("a CardProtocolError from the tap is the unreadable copy too", async () => {
      mockRunResult = async () => {
        throw new CardProtocolError("GET_PUBKEY: expected 33 bytes, got 2")
      }
      await renderScreen()
      await tapNoPin()
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUnreadable()))
      expect(screen.getByTestId("setup-tap")).toBeTruthy()
    })

    it("a 2.2 card's payment that could not be settled says so, and lets the holder tap again", async () => {
      mockRunResult = async () => {
        throw new RelayUnsettledError({ kind: "pending" } as never)
      }
      await renderScreen()
      await tapNoPin()
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.relayPending()))
      expect(screen.getByTestId("setup-tap")).toBeTruthy()
    })

    it("a tap that reaches another card than the one the sequence is for says so, and writes nothing", async () => {
      mockRunResult = runOn(card, V22, "02" + "cd".repeat(32))
      await renderScreen()
      await tapNoPin()
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.wrongCard()))
      expect(screen.getByTestId("setup-tap")).toBeTruthy()
      onlyReads()
    })

    /** Each tap's write cut once, after the card took INS `ins`: the answer is lost. */
    const cutOnceAfter = (ins: number) => {
      const answer = card.transceive.getMockImplementation()!
      let cut = true
      card.transceive.mockImplementation(async (apdu) => {
        order.push(apdu[1].toString(16))
        const response = await answer(apdu)
        if (cut && apdu[1] === ins) {
          cut = false
          throw new Error("Tag was lost")
        }
        return response
      })
    }

    it("a retry reuses the frozen intent: a tap cut after SET_PIN is finished by the next, with the same PIN, and nothing is frozen again", async () => {
      cutOnceAfter(0x41)
      await renderScreen()
      await chooseAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
      expect(card.pin()).toBe("2468")
      expect(mockFreezeSetupIntent).toHaveBeenCalledTimes(1)
      const intent = mockSetUpCard.mock.calls[0][1].intent

      // Tap again: the card now says its PIN is set, by this sequence.
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
      expect(intent.design).toBe("FL2")
      // The retry froze nothing new: it wrote the first tap's intent, the same object.
      expect(mockFreezeSetupIntent).toHaveBeenCalledTimes(1)
      expect(mockSetUpCard).toHaveBeenCalledTimes(2)
      expect(mockSetUpCard.mock.calls[1][1].intent).toBe(intent)
      expect(mockSetUpCard.mock.calls[1][1].progress).toBe(
        mockSetUpCard.mock.calls[0][1].progress,
      )
      expect(card.pin()).toBe("2468")
      expect(card.owner()).toBe(hex(ownerPublicKey(FAKE_OWNER_KEY)))
      expect(card.record()).toEqual({ set: true, mint: intent.mint })
    })

    it("a tap cut after VERIFY_PIN, the card's allowance armed by it, is finished by the next tap", async () => {
      cutOnceAfter(0x40)
      await renderScreen()
      await chooseAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
      expect(card.pin()).toBe("2468")
      expect(card.owner()).toBeUndefined()

      // Tap again: the PIN is set and the allowance armed, both by this sequence.
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
      expect(screen.queryByTestId("setup-error")).toBeNull()
      expect(card.owner()).toBe(hex(ownerPublicKey(FAKE_OWNER_KEY)))
      expect(card.record()).toEqual({ set: true, mint: "https://mint.test" })
    })
  })

  // ENG-826: the wallet's record of the setup, kept across a restart.
  describe("the setup record (ENG-826)", () => {
    it("resumes a persisted no-design intent from before FL2 without adding a design", async () => {
      const oldSetup: CardSetupRecord = {
        v: 1,
        status: "started",
        updatedAt: 1,
        intent: {
          cardPubkey: card.pubkey,
          mint: "https://mint.test",
          unit: 0,
          refundKey: null,
          design: null,
          pinChosen: false,
        },
        progress: { pinSent: false, recordSent: true, ownerSent: false },
      }
      testStore = newStore({ cards: {}, setups: { [card.pubkey]: oldSetup } })
      renderPlain()
      await waitFor(() => expect(screen.getByTestId("setup-tap")).toBeTruthy())
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
      expect(mockFreezeSetupIntent).not.toHaveBeenCalled()
      expect(disk?.setups?.[card.pubkey]?.heldByCard?.design).toBeNull()
      const write = card.transceive.mock.calls.find(([bytes]) => bytes[1] === 0x32)
      expect(write?.[0][4]).toBe(100 + oldSetup.intent.mint.length)
    })

    /** The card's answers, with `ins` answered and then its reply lost. */
    const losingAfter = (ins: number) => {
      const answer = card.transceive.getMockImplementation()!
      card.transceive.mockImplementation(async (apdu) => {
        const response = await answer(apdu)
        if (apdu[1] === ins) throw new Error("Tag was lost")
        return response
      })
      return answer
    }
    /** An app restart: the screen gone, the store rebuilt from what reached disk. */
    const restart = (unmount: () => void, overrides: Partial<CashuCardState> = {}) => {
      unmount()
      testStore = newStore(disk)
      mockCard = { ...(mockCard as CashuCardState), ...overrides }
    }
    /** The record on disk, rewritten as if a later app had stored it in format `v`. */
    const asFormat = (v: number) => {
      const stored = disk?.setups?.[card.pubkey]
      expect(stored).toBeDefined()
      disk = {
        ...(disk as FlashcardV2Slice),
        setups: { [card.pubkey]: { ...stored, v } as unknown as CardSetupRecord },
      }
    }
    const pinTitle = () => screen.getByTestId("pin-step-title").props.children
    const setPinCount = () => order.filter((ins) => ins === "41").length

    it("a tap cut after SET_PIN, then a restart: one PIN entry to verify it, one tap finishes, and SET_PIN went out once", async () => {
      const answer = losingAfter(0x41)
      const { unmount } = await renderScreen()
      await chooseAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
      expect(card.pin()).toBe("2468")
      expect(disk?.setups?.[card.pubkey]).toMatchObject({
        status: "started",
        progress: { pinSent: true, recordSent: false, ownerSent: false },
      })

      card.transceive.mockImplementation(answer)
      restart(unmount, { pinState: "set" })
      renderPlain()
      // The PIN on the card is this wallet's own: not refused as one from before.
      await waitFor(() => expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin()))
      expect(screen.queryByText(LL.FlashcardV2.setUpPinSet())).toBeNull()
      type("2468")
      fireEvent.press(screen.getByTestId("pin-next"))
      // No confirm: straight to the tap.
      expect(screen.getByTestId("setup-tap")).toBeTruthy()
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
      expect(setPinCount()).toBe(1)
      expect(order).toContain("40")
      expect(card.owner()).toBe(hex(ownerPublicKey(FAKE_OWNER_KEY)))
      // The stored intent was resumed, not frozen again.
      expect(mockFreezeSetupIntent).toHaveBeenCalledTimes(1)
      expect(disk?.setups?.[card.pubkey]?.status).toBe("set-up")
      expect(JSON.stringify(disk)).not.toContain("2468")
    })

    it("a wrong PIN on the resume says how many tries are left and asks again", async () => {
      const answer = losingAfter(0x41)
      const { unmount } = await renderScreen()
      await chooseAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))

      card.transceive.mockImplementation(answer)
      restart(unmount, { pinState: "set" })
      renderPlain()
      await waitFor(() => expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin()))
      type("1357")
      fireEvent.press(screen.getByTestId("pin-next"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.wrongPin({ tries: 2 })))
      expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin())
      expect(order).not.toContain("32")
      type("2468")
      fireEvent.press(screen.getByTestId("pin-next"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
      expect(setPinCount()).toBe(1)
    })

    it("the last wrong PIN on the resume blocks the card: said as final, and the PIN is not asked again", async () => {
      const answer = losingAfter(0x41)
      const { unmount } = await renderScreen()
      await chooseAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))

      card.transceive.mockImplementation(answer)
      restart(unmount, { pinState: "set" })
      renderPlain()
      for (const tries of [2, 1]) {
        await waitFor(() => expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin()))
        type("1357")
        fireEvent.press(screen.getByTestId("pin-next"))
        await act(async () => {
          fireEvent.press(screen.getByTestId("setup-tap"))
        })
        await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.wrongPin({ tries })))
      }
      type("1357")
      fireEvent.press(screen.getByTestId("pin-next"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      // The fake answers 6983 on the last try, as the applet does.
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.cardNowBlocked()))
      expect(screen.getByTestId("setup-close")).toBeTruthy()
      expect(screen.queryByTestId("pin-step-title")).toBeNull()
      expect(screen.queryByTestId("setup-tap")).toBeNull()
      expect(order).not.toContain("32")
    })

    it("a VERIFY_PIN that answers 63C0 on the resume is final too: no tries left", async () => {
      const answer = losingAfter(0x41)
      const { unmount } = await renderScreen()
      await chooseAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))

      card.transceive.mockImplementation(async (apdu) =>
        apdu[1] === 0x40 ? [0x63, 0xc0] : answer(apdu),
      )
      restart(unmount, { pinState: "set" })
      renderPlain()
      await waitFor(() => expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin()))
      type("2468")
      fireEvent.press(screen.getByTestId("pin-next"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.cardNowBlocked()))
      expect(errorText()).not.toBe(LL.FlashcardV2.wrongPin({ tries: 0 }))
      expect(screen.getByTestId("setup-close")).toBeTruthy()
      expect(screen.queryByTestId("pin-step-title")).toBeNull()
    })

    it("a started record of a format it does not know (v other than 1) is ignored: the normal intro", async () => {
      const answer = losingAfter(0x32)
      const { unmount } = await renderScreen()
      fireEvent.press(screen.getByTestId("setup-no-pin"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
      expect(disk?.setups?.[card.pubkey]?.status).toBe("started")

      card.transceive.mockImplementation(answer)
      asFormat(2)
      restart(unmount)
      renderPlain()
      await waitFor(() => expect(screen.getByTestId("setup-intro")).toBeTruthy())
      expect(screen.queryByTestId("pin-step-title")).toBeNull()
      expect(screen.queryByText(LL.FlashcardV2.setUpMismatchStored())).toBeNull()
      expect(screen.queryByText(LL.FlashcardV2.setUpResume())).toBeNull()
    })

    it("a mismatched record of a format it does not know (v other than 1) is ignored: the normal intro", async () => {
      const answer = card.transceive.getMockImplementation()!
      let reads = 0
      card.transceive.mockImplementation(async (apdu) => {
        const response = await answer(apdu)
        if (apdu[1] !== 0x16) return response
        reads += 1
        return reads === 2 ? [...response.slice(0, 2), 1, ...response.slice(3)] : response
      })
      const { unmount } = await renderScreen()
      fireEvent.press(screen.getByTestId("setup-no-pin"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() =>
        expect(errorText()).toBe(LL.FlashcardV2.setUpReadBackMismatch()),
      )
      expect(disk?.setups?.[card.pubkey]?.status).toBe("mismatched")

      card.transceive.mockImplementation(answer)
      asFormat(2)
      restart(unmount)
      renderPlain()
      await waitFor(() => expect(screen.getByTestId("setup-intro")).toBeTruthy())
      expect(screen.queryByText(LL.FlashcardV2.setUpMismatchStored())).toBeNull()
    })

    it("a read-back that differs stops before SET_OWNER, and the card is refused at the intro after a restart", async () => {
      const answer = card.transceive.getMockImplementation()!
      let reads = 0
      card.transceive.mockImplementation(async (apdu) => {
        const response = await answer(apdu)
        if (apdu[1] !== 0x16) return response
        reads += 1
        // The read-back names another unit than the one written.
        return reads === 2 ? [...response.slice(0, 2), 1, ...response.slice(3)] : response
      })
      const { unmount } = await renderScreen()
      fireEvent.press(screen.getByTestId("setup-no-pin"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() =>
        expect(errorText()).toBe(LL.FlashcardV2.setUpReadBackMismatch()),
      )
      expect(order).not.toContain("43")
      expect(card.owner()).toBeUndefined()
      expect(mockSaveOwnerKey).not.toHaveBeenCalled()
      expect(screen.getByTestId("setup-close")).toBeTruthy()
      expect(disk?.setups?.[card.pubkey]).toMatchObject({
        status: "mismatched",
        mismatch: ["unit"],
      })

      restart(unmount, { recordSet: true })
      order.length = 0
      renderPlain()
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpMismatchStored()))
      expect(screen.getByTestId("setup-close")).toBeTruthy()
      expect(order).toEqual([])
    })

    it("the happy path asks for nothing more: one tap press, and the record is set-up", async () => {
      await renderScreen()
      fireEvent.press(screen.getByTestId("setup-no-pin"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
      // Before SET_CARD, SET_OWNER and SET_LIMIT, and the verified record after.
      expect(mockFlushPersisted).toHaveBeenCalledTimes(4)
      expect(disk?.setups?.[card.pubkey]).toMatchObject({
        status: "set-up",
        heldByCard: { mint: "https://mint.test" },
        // No limits wanted: no SET_LIMIT, and verified all the same.
        progress: { limitsSent: false, verified: true },
        verification: { held: { owner: true } },
      })
    })

    it("a record that does not reach disk writes nothing to the card, and says to try again", async () => {
      const { PersistWriteError } = jest.requireActual("@app/store/redux")
      mockFlushPersisted.mockRejectedValue(new PersistWriteError("write-failed"))
      await renderScreen()
      await chooseAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpFailed()))
      // The reads before any write, and nothing written.
      expect(order).toEqual(["1", "16"])
      expect(card.pin()).toBeUndefined()
      expect(screen.getByTestId("setup-tap")).toBeTruthy()
    })

    it("with no PIN, a tap cut after SET_CARD, then a restart: straight to the tap, the stored mint kept, and one tap finishes", async () => {
      const answer = losingAfter(0x32)
      const { unmount } = await renderScreen()
      fireEvent.press(screen.getByTestId("setup-no-pin"))
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))

      card.transceive.mockImplementation(answer)
      restart(unmount, { recordSet: true })
      renderPlain()
      await waitFor(() =>
        expect(screen.getByTestId("setup-tap-note").props.children).toBe(
          LL.FlashcardV2.setUpResume(),
        ),
      )
      expect(screen.queryByTestId("setup-mint-change")).toBeNull()
      await act(async () => {
        fireEvent.press(screen.getByTestId("setup-tap"))
      })
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
      expect(card.record()).toEqual({ set: true, mint: "https://mint.test" })
      expect(disk?.setups?.[card.pubkey]?.status).toBe("set-up")
    })
  })

  it("a cancelled sheet is no error, and nothing was written", async () => {
    mockRunResult = async () => {
      throw new NfcError.UserCancel()
    }
    await renderScreen()
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    expect(screen.queryByTestId("setup-error")).toBeNull()
    expect(screen.getByTestId("setup-tap")).toBeTruthy()
  })
})

// ENG-829: one resume rule for the PIN step after a lost reply.
describe("FlashcardV2SetupScreen: the resume rule for the PIN step (ENG-829)", () => {
  let card: FakeCard
  let order: string[]
  beforeEach(() => {
    jest.clearAllMocks()
    capturedOptions = undefined
    order = []
    card = createFakeCard(128, { owner: null, sealed: true, version: V22 })
    const answer = card.transceive.getMockImplementation()!
    card.transceive.mockImplementation(async (apdu) => {
      order.push(apdu[1].toString(16))
      return answer(apdu)
    })
    mockCard = cashuCardState({
      pubkey: card.pubkey,
      hasOwner: false,
      recordSet: false,
      pinState: "unset",
      unspent: 0,
      balance: 0,
      ownerKeySource: undefined,
    })
    mockRunResult = runOn(card)
    mockOwnerKeyFor.mockResolvedValue(undefined)
    mockNewOwnerKey.mockResolvedValue(SEED_KEY)
    mockSaveOwnerKey.mockImplementation(async () => {
      order.push("saved")
    })
    mockRefreshTipHeader.mockResolvedValue({
      bytes: headerBytes(HEADER_VECTORS[2]),
      time: HEADER_VECTORS[2].time,
    })
  })
  /** An app restart: the screen gone, the store rebuilt from what reached disk. */
  const restart = (unmount: () => void, overrides: Partial<CashuCardState> = {}) => {
    unmount()
    testStore = newStore(disk)
    mockCard = { ...(mockCard as CashuCardState), ...overrides }
  }
  const pinTitle = () => screen.getByTestId("pin-step-title").props.children
  const setPinCount = () => order.filter((ins) => ins === "41").length

  const WRITES = ["41", "40", "42", "32", "43", "34"]
  const triesLine = () => screen.getByTestId("setup-pin-tries").props.children
  const stored = () => disk?.setups?.[card.pubkey]
  /** A tap cut at SET_PIN (`landed`: the card kept it), then a restart onto the resume step, `order` cleared. */
  const resumeAfterSetPin = async ({
    landed = true,
    overrides = {},
  }: { landed?: boolean; overrides?: Partial<CashuCardState> } = {}) => {
    const answer = card.transceive.getMockImplementation()!
    card.transceive.mockImplementation(async (apdu) => {
      if (apdu[1] === 0x41 && !landed) throw new Error("Tag was lost")
      const response = await answer(apdu)
      if (apdu[1] === 0x41) throw new Error("Tag was lost")
      return response
    })
    const { unmount } = await renderScreen()
    await chooseAndTap("2468")
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    card.transceive.mockImplementation(answer)
    restart(unmount, { pinState: "set", tries: 3, ...overrides })
    order.length = 0
    renderPlain()
    await waitFor(() => expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin()))
    return answer
  }
  const enterAndTap = async (pin: string) => {
    type(pin)
    fireEvent.press(screen.getByTestId("pin-next"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
  }

  it("shows the tries left before the holder types, sends nothing on open, and reads the card before VERIFY_PIN", async () => {
    await resumeAfterSetPin()
    expect(triesLine()).toBe(LL.FlashcardV2.setUpResumePinTries({ tries: 3 }))
    expect(order).toEqual([])
    await enterAndTap("2468")
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    const verify = order.indexOf("40")
    expect(verify).toBeGreaterThan(-1)
    expect(order.indexOf("1")).toBeLessThan(verify)
    expect(order.indexOf("16")).toBeLessThan(verify)
    expect(order).not.toContain("41")
    expect(stored()?.progress.pinTries).toBe(3)
    expect(JSON.stringify(disk)).not.toContain("2468")
  })

  it('"I don\'t remember it" sends nothing to the card, says what to do, and keeps the record to resume later', async () => {
    await resumeAfterSetPin()
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-pin-unknown"))
    })
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpPinUnknown()))
    expect(screen.getByTestId("setup-close")).toBeTruthy()
    expect(screen.queryByTestId("pin-step-title")).toBeNull()
    expect(order).toEqual([])
    expect(card.triesLeft()).toBe(3)
    expect(stored()).toMatchObject({
      status: "started",
      progress: {
        pinSent: true,
        recordSent: false,
        pinStop: "unknown-pin",
        pinTries: 3,
      },
    })
    expect(JSON.stringify(disk)).not.toContain("2468")
    // Reopened later, the resume step again: the holder may remember.
    const { unmount } = screen
    restart(unmount)
    renderPlain()
    await waitFor(() => expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin()))
    expect(order).toEqual([])
  })

  it('"I don\'t remember it" whose record does not reach disk says to try again and stays', async () => {
    await resumeAfterSetPin()
    mockFlushPersisted.mockRejectedValueOnce(new Error("disk full"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-pin-unknown"))
    })
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpFailed()))
    expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin())
    expect(order).toEqual([])
  })

  it("tries that changed since they were shown send no VERIFY_PIN: said, with the new count, and back to the resume step", async () => {
    await resumeAfterSetPin()
    // Another wrong try in between, not from this screen: the card has 2.
    await expect(
      verifyCardPin(card.transceive, "1357", {
        sealed: true,
        cardPubkey: card.pubkey,
      }),
    ).rejects.toThrow()
    expect(card.triesLeft()).toBe(2)
    order.length = 0
    await enterAndTap("2468")
    await waitFor(() =>
      expect(errorText()).toBe(LL.FlashcardV2.setUpPinTriesChanged({ tries: 2 })),
    )
    expect(order).not.toContain("40")
    expect(card.triesLeft()).toBe(2)
    expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin())
    expect(triesLine()).toBe(LL.FlashcardV2.setUpResumePinTries({ tries: 2 }))
    expect(stored()?.progress).toMatchObject({
      pinStop: "tries-changed",
      pinTries: 2,
    })
    // Typed again against the tries now shown: verified, and finished.
    await enterAndTap("2468")
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(order.filter((ins) => ins === "40")).toHaveLength(1)
    expect(stored()?.progress.pinStop).toBeUndefined()
  })

  it("a card that holds no PIN after all is never sent the entry: said, and a new PIN is chosen with confirmation", async () => {
    await resumeAfterSetPin({ landed: false })
    expect(card.pin()).toBeUndefined()
    await enterAndTap("2468")
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpPinNotSet()))
    expect(order).not.toContain("41")
    expect(order).not.toContain("40")
    expect(card.pin()).toBeUndefined()
    expect(pinTitle()).toBe(LL.FlashcardV2.newPin())
    expect(screen.queryByTestId("setup-pin-unknown")).toBeNull()
    expect(stored()?.progress).toMatchObject({ pinStop: "not-set" })
    type("8642")
    fireEvent.press(screen.getByTestId("pin-next"))
    expect(pinTitle()).toBe(LL.FlashcardV2.confirmPin())
    await enterAndTap("8642")
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(setPinCount()).toBe(1)
    expect(card.pin()).toBe("8642")
    expect(card.owner()).toBe(hex(ownerPublicKey(FAKE_OWNER_KEY)))
    // The new PIN went on to VERIFY_PIN: the not-set stop is not carried into the finished record.
    expect(stored()?.status).toBe("set-up")
    expect(stored()?.progress.pinStop).toBeUndefined()
    expect(stored()?.progress.pinTries).toBeUndefined()
  })

  it("after a wrong PIN on the resume, the tries line reads what the card said", async () => {
    await resumeAfterSetPin()
    await enterAndTap("1357")
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.wrongPin({ tries: 2 })))
    expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin())
    expect(triesLine()).toBe(LL.FlashcardV2.setUpResumePinTries({ tries: 2 }))
    // Typed again against 2, as shown: no tries-changed stop.
    await enterAndTap("2468")
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(setPinCount()).toBe(0)
  })

  it("in the same session, a tap cut after VERIFY_PIN is finished by the next press: no second SET_PIN, one more VERIFY_PIN (regression)", async () => {
    const answer = card.transceive.getMockImplementation()!
    let cut = false
    card.transceive.mockImplementation(async (apdu) => {
      const response = await answer(apdu)
      if (apdu[1] === 0x40 && !cut) {
        cut = true
        throw new Error("Tag was lost")
      }
      return response
    })
    await renderScreen()
    await chooseAndTap("2468")
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    const before = order.length
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    const second = order.slice(before)
    expect(second).not.toContain("41")
    expect(second.filter((ins) => ins === "40")).toHaveLength(1)
    expect(card.triesLeft()).toBe(3)
    expect(card.owner()).toBe(hex(ownerPublicKey(FAKE_OWNER_KEY)))
  })

  type ResumeTamper = {
    label: string
    setup: (answer: Transceiver) => void
    message: string
  }
  /**
   * A resume tap whose card changed under it (`tamper`): refused with
   * `message` before any write, the record as it was. Declared outside the
   * table's loop (no-loop-func): `card` and `order` are read at run time.
   */
  const refusedAtResumeTap =
    (tamper: ResumeTamper["setup"], message: string) => async () => {
      const answer = await resumeAfterSetPin()
      const before = JSON.parse(JSON.stringify(stored()))
      tamper(answer)
      await enterAndTap("2468")
      await waitFor(() => expect(errorText()).toBe(message))
      for (const ins of WRITES) expect(order).not.toContain(ins)
      expect(card.triesLeft()).toBe(3)
      expect(stored()).toEqual(before)
    }
  // Plain loop rather than it.each: the global `it` is typed without .each here (turn.spec.ts).
  const tampers: ResumeTamper[] = [
    {
      label: "another card",
      setup: () => {
        mockRunResult = runOn(card, V22, "02" + "11".repeat(32))
      },
      message: LL.FlashcardV2.wrongCard(),
    },
    {
      label: "a card funded since",
      setup: (answer) => {
        card.transceive.mockImplementation(async (apdu) => {
          order.push(apdu[1].toString(16))
          const response = await answer(apdu)
          if (apdu[1] !== 0x01) return response
          const body = response.slice(0, -2)
          body[3] += 1
          body[5] -= 1
          return [...body, 0x90, 0x00]
        })
      },
      message: LL.FlashcardV2.setUpInUse(),
    },
    {
      label: "a card locked since",
      setup: (answer) => {
        card.transceive.mockImplementation(async (apdu) => {
          order.push(apdu[1].toString(16))
          const response = await answer(apdu)
          if (apdu[1] !== 0x01) return response
          const body = response.slice(0, -2)
          body[10] = 1
          return [...body, 0x90, 0x00]
        })
      },
      message: LL.FlashcardV2.setUpLocked(),
    },
  ]
  for (const { label, setup, message } of tampers) {
    it(
      `${label} at the resume tap is refused before any write, and the record is kept as it was (regression)`,
      refusedAtResumeTap(setup, message),
    )
  }

  // ENG-829 Decision 3: a record that says ownerSent, on a card read with no
  // owner, is the same unknown-PIN stop when the holder has lost the PIN.
  it('a record with ownerSent on a card read as unowned offers "I don\'t remember it": nothing sent, the stop on record', async () => {
    const answer = card.transceive.getMockImplementation()!
    // SET_OWNER's command never reaches the card: the record says ownerSent, the card has no owner.
    card.transceive.mockImplementation(async (apdu) => {
      if (apdu[1] === 0x43) throw new Error("Tag was lost")
      return answer(apdu)
    })
    const { unmount } = await renderScreen()
    await chooseAndTap("2468")
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    expect(card.owner()).toBeUndefined()
    expect(card.pin()).toBe("2468")
    expect(stored()).toMatchObject({
      status: "started",
      progress: { pinSent: true, recordSent: true, ownerSent: true },
    })

    card.transceive.mockImplementation(answer)
    restart(unmount, { hasOwner: false, recordSet: true, pinState: "set", tries: 3 })
    order.length = 0
    renderPlain()
    await waitFor(() => expect(pinTitle()).toBe(LL.FlashcardV2.setUpResumePin()))
    expect(screen.getByTestId("setup-pin-unknown")).toBeTruthy()
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-pin-unknown"))
    })
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpPinUnknown()))
    expect(order).toEqual([])
    expect(card.triesLeft()).toBe(3)
    expect(stored()).toMatchObject({
      status: "started",
      progress: { ownerSent: true, pinStop: "unknown-pin", pinTries: 3 },
    })
    expect(JSON.stringify(disk)).not.toContain("2468")
  })
})

// ENG-827: the owner's SET_LIMIT after SET_OWNER, and "holder setup verified".
describe("FlashcardV2SetupScreen: the limits and the verifying read (ENG-827)", () => {
  let card: FakeCard
  let order: string[]
  /** `c`'s own answers, each INS noted in `order`. */
  const trace = (c: FakeCard) => {
    const answer = c.transceive.getMockImplementation()!
    return async (apdu: number[]) => {
      order.push(apdu[1].toString(16))
      return answer(apdu)
    }
  }

  beforeEach(() => {
    jest.clearAllMocks()
    capturedOptions = undefined
    order = []
    card = createFakeCard(128, { owner: null, sealed: true, version: V22 })
    card.transceive.mockImplementation(trace(card))
    mockCard = cashuCardState({
      pubkey: card.pubkey,
      hasOwner: false,
      recordSet: false,
      pinState: "unset",
      unspent: 0,
      balance: 0,
      ownerKeySource: undefined,
    })
    mockRunResult = runOn(card)
    mockOwnerKeyFor.mockResolvedValue(undefined)
    mockNewOwnerKey.mockResolvedValue(SEED_KEY)
    mockSaveOwnerKey.mockImplementation(async () => {
      order.push("saved")
    })
    mockRefreshTipHeader.mockResolvedValue({
      bytes: headerBytes(HEADER_VECTORS[2]),
      time: HEADER_VECTORS[2].time,
    })
  })

  const losingAfter = (ins: number) => {
    const answer = card.transceive.getMockImplementation()!
    card.transceive.mockImplementation(async (apdu) => {
      const response = await answer(apdu)
      if (apdu[1] === ins) throw new Error("Tag was lost")
      return response
    })
    return answer
  }
  const restart = (unmount: () => void, overrides: Partial<CashuCardState> = {}) => {
    unmount()
    testStore = newStore(disk)
    mockCard = { ...(mockCard as CashuCardState), ...overrides }
  }
  /** "Change" beside the limits, the fields typed, and Continue. */
  const chooseLimits = (fields: {
    day?: string
    payment?: string
    allowance?: string
    rollBudget?: string
  }) => {
    fireEvent.press(screen.getByTestId("setup-limits-change"))
    expect(screen.getByTestId("setup-limits-title")).toBeTruthy()
    if (fields.day !== undefined)
      fireEvent.changeText(screen.getByTestId("setup-limits-day"), fields.day)
    if (fields.payment !== undefined)
      fireEvent.changeText(screen.getByTestId("setup-limits-payment"), fields.payment)
    if (fields.allowance !== undefined)
      fireEvent.changeText(screen.getByTestId("setup-limits-allowance"), fields.allowance)
    if (fields.rollBudget !== undefined)
      fireEvent.changeText(
        screen.getByTestId("setup-limits-roll-budget"),
        fields.rollBudget,
      )
    fireEvent.press(screen.getByTestId("setup-limits-next"))
  }
  const tapNoPin = async () => {
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
  }
  const pressTap = async () => {
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
  }
  const setLimitCount = () => order.filter((ins) => ins === "34").length

  it("says the limits on the intro, none to start with, behind one Change link", async () => {
    await renderScreen()
    expect(screen.getByTestId("setup-limits-row").props.children).toBe(
      LL.FlashcardV2.setUpLimitsRow({ limits: LL.FlashcardV2.setUpLimitsNone() }),
    )
    expect(screen.getByTestId("setup-limits-change")).toBeTruthy()
  })

  it("the limits typed on the step are what SET_LIMIT carries, and the record is verified", async () => {
    await renderScreen()
    chooseLimits({ day: "5000", payment: "1000", rollBudget: "10" })
    // A per-payment limit and a budget besides the day's: never summed up as
    // the daily limit alone.
    expect(screen.getByTestId("setup-limits-row").props.children).toBe(
      LL.FlashcardV2.setUpLimitsRow({ limits: LL.FlashcardV2.setUpLimitsCustom() }),
    )
    await tapNoPin()
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(card.limits()).toEqual({
      day: 5000,
      payment: 1000,
      allowance: 0,
      rollBudget: 10,
    })
    expect(setLimitCount()).toBe(1)
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "set-up",
      intent: { limits: { day: 5000, payment: 1000, allowance: 0, rollBudget: 10 } },
      verification: { held: { owner: true, day: 5000, payment: 1000, rollBudget: 10 } },
    })
    // The payment limit is learned only from a verified tap: an
    // already-mine one wrote none.
    const learned = capturedOptions?.learned as (outcome: string) => unknown
    expect(learned("verified")).toEqual({
      ownerKeySource: "seed",
      ownerPaymentLimit: 1000,
    })
    expect(learned("already-mine")).toEqual({ ownerKeySource: "seed" })
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.FlashcardV2.setUpVerified() }),
    )
  })

  it("bad input on the limits step says so inline and stays: nothing is tapped", async () => {
    await renderScreen()
    chooseLimits({ rollBudget: "31" })
    expect(screen.getByTestId("setup-limits-error").props.children).toBe(
      LL.FlashcardV2.limitsInvalid(),
    )
    expect(screen.getByTestId("setup-limits-title")).toBeTruthy()
    // Back changes nothing.
    fireEvent.press(screen.getByTestId("setup-limits-back"))
    expect(screen.getByTestId("setup-limits-row").props.children).toBe(
      LL.FlashcardV2.setUpLimitsRow({ limits: LL.FlashcardV2.setUpLimitsNone() }),
    )
    expect(order).toEqual([])
  })

  it("a no-PIN allowance with Continue without a PIN says a PIN is needed, stays on the intro, and taps nothing", async () => {
    await renderScreen()
    chooseLimits({ allowance: "100" })
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    expect(errorText()).toBe(LL.FlashcardV2.setUpLimitsNeedPin())
    expect(screen.getByTestId("setup-intro")).toBeTruthy()
    expect(screen.queryByTestId("setup-tap")).toBeNull()
    expect(order).toEqual([])
    expect(mockFreezeSetupIntent).not.toHaveBeenCalled()
  })

  it("a tap cut after SET_OWNER, then a restart: no PIN asked, one tap sends SET_LIMIT, and the record is verified", async () => {
    const answer = losingAfter(0x43)
    const { unmount } = await renderScreen()
    chooseLimits({ day: "5000" })
    await chooseAndTap("2468")
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    expect(setLimitCount()).toBe(0)
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "started",
      progress: { ownerSent: true },
    })

    card.transceive.mockImplementation(answer)
    order.length = 0
    restart(unmount, { hasOwner: true, recordSet: true, pinState: "set" })
    renderPlain()
    await waitFor(() =>
      expect(screen.getByTestId("setup-tap-note").props.children).toBe(
        LL.FlashcardV2.setUpResume(),
      ),
    )
    expect(screen.queryByTestId("pin-step-title")).toBeNull()
    expect(screen.queryByTestId("setup-limits-change")).toBeNull()
    await pressTap()
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    // The grant, the key kept, the read, then SET_LIMIT and the verifying read.
    expect(order).toEqual(["1", "44", "45", "saved", "1", "16", ...LIMITS_TAIL])
    expect(card.limits()).toEqual({
      day: 5000,
      payment: 0,
      allowance: 0,
      rollBudget: 7,
    })
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "set-up",
      progress: { limitsSent: true, verified: true },
      verification: { held: { owner: true, day: 5000 } },
    })
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.FlashcardV2.setUpVerified() }),
    )
  })

  it("a record with ownerSent on a card read as owned asks for no PIN and has no PIN exit: no PIN command at the tap (ENG-829, regression)", async () => {
    const answer = losingAfter(0x43)
    const { unmount } = await renderScreen()
    await chooseAndTap("2468")
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    expect(disk?.setups?.[card.pubkey]).toMatchObject({ progress: { ownerSent: true } })

    card.transceive.mockImplementation(answer)
    order.length = 0
    restart(unmount, { hasOwner: true, recordSet: true, pinState: "set" })
    renderPlain()
    await waitFor(() => expect(screen.getByTestId("setup-tap")).toBeTruthy())
    expect(screen.queryByTestId("pin-step-title")).toBeNull()
    expect(screen.queryByTestId("setup-pin-unknown")).toBeNull()
    await pressTap()
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    for (const ins of ["40", "41", "42"]) expect(order).not.toContain(ins)
    expect(card.triesLeft()).toBe(3)
  })

  it("a tap cut after SET_LIMIT, then a restart: Finish setup, one tap, no second SET_LIMIT, and verified", async () => {
    const answer = losingAfter(0x34)
    const { unmount } = await renderScreen()
    chooseLimits({ day: "5000" })
    await tapNoPin()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    expect(setLimitCount()).toBe(1)
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "set-up",
      progress: { limitsSent: true },
    })
    expect(disk?.setups?.[card.pubkey]?.verification).toBeUndefined()

    card.transceive.mockImplementation(answer)
    restart(unmount, { hasOwner: true, recordSet: true })
    renderPlain()
    await waitFor(() =>
      expect(screen.getByText(LL.FlashcardV2.setUpFinish())).toBeTruthy(),
    )
    await pressTap()
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(setLimitCount()).toBe(1)
    expect(card.limits().day).toBe(5000)
    expect(disk?.setups?.[card.pubkey]?.verification).toBeDefined()
  })

  it("a tap cut after SET_OWNER, then topped up before Finish setup: not refused as in use, and one tap verifies it", async () => {
    // SET_LIMIT takes "no PIN, any funds" and ALLOW_LOAD only the owner's
    // proof (spec/APDU.md): funds on the card never stop the owner's finish.
    const answer = losingAfter(0x43)
    const { unmount } = await renderScreen()
    chooseLimits({ day: "5000" })
    await tapNoPin()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))
    expect(setLimitCount()).toBe(0)

    card.transceive.mockImplementation(answer)
    order.length = 0
    // The card screen read it owned and funded: Top up went first.
    restart(unmount, { hasOwner: true, recordSet: true, unspent: 2, balance: 10 })
    renderPlain()
    await waitFor(() => expect(screen.getByTestId("setup-tap")).toBeTruthy())
    expect(screen.queryByText(LL.FlashcardV2.setUpInUse())).toBeNull()
    await pressTap()
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(setLimitCount()).toBe(1)
    expect(card.limits().day).toBe(5000)
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "set-up",
      progress: { limitsSent: true, verified: true },
      verification: { held: { owner: true, day: 5000 } },
    })
  })

  it("a funded card with no setup of this phone's is still refused as in use", async () => {
    mockCard = { ...(mockCard as CashuCardState), unspent: 2, balance: 10 }
    renderPlain()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpInUse()))
    expect(order).toEqual([])
  })

  it("limits set on the card since, by another phone with the key: no SET_LIMIT, the limits-differ copy, and final: no Finish setup", async () => {
    const answer = losingAfter(0x43)
    const { unmount } = await renderScreen()
    chooseLimits({ day: "5000" })
    await tapNoPin()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpUncertain()))

    card.transceive.mockImplementation(answer)
    // The holder's limits, set under Limits before this phone finished.
    await setLimits(card.transceive, ownerSigner(FAKE_OWNER_KEY), {
      day: 7000,
      payment: 0,
      allowance: 0,
      rollBudget: 7,
    })
    order.length = 0
    restart(unmount, { hasOwner: true, recordSet: true })
    renderPlain()
    await waitFor(() => expect(screen.getByTestId("setup-tap")).toBeTruthy())
    await pressTap()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpLimitsDiffer()))
    expect(setLimitCount()).toBe(0)
    expect(card.limits().day).toBe(7000)
    expect(mockGoBack).not.toHaveBeenCalled()
    // No tap can finish it (setup never overwrites them): the holder is
    // pointed to Limits, and Finish setup is not offered again.
    expect(screen.queryByTestId("setup-tap")).toBeNull()
    expect(screen.getByTestId("setup-close")).toBeTruthy()
    expect(screen.queryByText(LL.FlashcardV2.setUpFinish())).toBeNull()
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "set-up",
      unconfirmed: ["dailyLimit"],
      limitsChangedElsewhere: true,
    })
  })

  it("a card that does not keep the limits it was sent: what it has not confirmed, Finish setup, and the same sequence", async () => {
    card = createFakeCard(128, {
      owner: null,
      sealed: true,
      version: V22,
      reportLimits: { day: 1 },
    })
    card.transceive.mockImplementation(trace(card))
    mockRunResult = runOn(card)
    await renderScreen()
    chooseLimits({ day: "5000" })
    await tapNoPin()
    await waitFor(() =>
      expect(errorText()).toBe(
        LL.FlashcardV2.setUpUnconfirmed({ what: LL.FlashcardV2.setUpFieldLimits() }),
      ),
    )
    expect(screen.getByText(LL.FlashcardV2.setUpFinish())).toBeTruthy()
    expect(mockGoBack).not.toHaveBeenCalled()
    expect(mockFreezeSetupIntent).toHaveBeenCalledTimes(1)
    // The next tap is the same sequence's: the owned path, no new intent.
    order.length = 0
    await pressTap()
    await waitFor(() => expect(order).toContain("16"))
    expect(order.slice(0, 3)).toEqual(["1", "44", "45"])
    expect(setLimitCount()).toBe(0)
    expect(mockFreezeSetupIntent).toHaveBeenCalledTimes(1)
  })

  it("an in-session retry after an unconfirmed setup keeps when SET_OWNER went through", async () => {
    card = createFakeCard(128, {
      owner: null,
      sealed: true,
      version: V22,
      reportLimits: { day: 1 },
    })
    card.transceive.mockImplementation(trace(card))
    mockRunResult = runOn(card)
    await renderScreen()
    chooseLimits({ day: "5000" })
    await tapNoPin()
    await waitFor(() =>
      expect(screen.getByText(LL.FlashcardV2.setUpFinish())).toBeTruthy(),
    )
    const setUpAt = disk?.setups?.[card.pubkey]?.setUpAt
    expect(typeof setUpAt).toBe("number")
    // The finishing tap, a minute on.
    const realNow = Date.now.bind(Date)
    const now = jest.spyOn(Date, "now").mockImplementation(() => realNow() + 60_000)
    try {
      order.length = 0
      await pressTap()
      await waitFor(() => expect(order).toContain("16"))
      await waitFor(() =>
        expect(disk?.setups?.[card.pubkey]?.updatedAt).toBeGreaterThanOrEqual(
          (setUpAt as number) + 60_000,
        ),
      )
      expect(disk?.setups?.[card.pubkey]?.setUpAt).toBe(setUpAt)
    } finally {
      now.mockRestore()
    }
  })

  it("an ENG-826 set-up record (no limits) is not resumed: the owned card is refused as before", async () => {
    const legacy: CardSetupRecord = {
      v: 1,
      intent: {
        cardPubkey: card.pubkey,
        mint: "https://mint.test",
        unit: 0,
        refundKey: null,
        design: null,
        pinChosen: false,
      },
      progress: { pinSent: false, recordSent: true, ownerSent: true },
      status: "set-up",
      heldByCard: { mint: "https://mint.test", unit: 0, refundKey: null, design: null },
      updatedAt: 1,
      setUpAt: 1,
    }
    testStore = newStore({
      ...testStore.getState().flashcardV2,
      setups: { [card.pubkey]: legacy },
    })
    mockCard = { ...(mockCard as CashuCardState), hasOwner: true, recordSet: true }
    renderPlain()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.setUpAlreadyOwned()))
    expect(screen.queryByText(LL.FlashcardV2.setUpFinish())).toBeNull()
    expect(order).toEqual([])
  })
})

// ENG-787: the mint a card is set up for.
describe("FlashcardV2SetupScreen: the card's mint", () => {
  const MINIBITS = "https://mint.minibits.cash/Bitcoin"
  let card: FakeCard

  beforeEach(() => {
    jest.clearAllMocks()
    card = createFakeCard(128, { owner: null, sealed: true, version: V22 })
    mockCard = cashuCardState({
      pubkey: card.pubkey,
      hasOwner: false,
      recordSet: false,
      record: cardRecord({ recordSet: false, mint: "" }),
      pinState: "unset",
      unspent: 0,
      balance: 0,
      ownerKeySource: undefined,
    })
    mockRunResult = runOn(card)
    mockOwnerKeyFor.mockResolvedValue(undefined)
    mockNewOwnerKey.mockResolvedValue(SEED_KEY)
    mockSaveOwnerKey.mockResolvedValue(undefined)
    mockRefreshTipHeader.mockResolvedValue(undefined)
    mockFetchKeysetUnits.mockResolvedValue({ "00aabbccddeeff00": "sat" })
  })

  const tapNoPin = async () => {
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled())
  }
  const choose = (testID: string) => fireEvent.press(screen.getByTestId(testID))
  const next = async () => {
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-mint-next"))
    })
  }
  const nextDisabled = () =>
    screen.getByTestId("setup-mint-next").props.accessibilityState?.disabled

  it("names the app's mint with one Change link, and writes it with no added press", async () => {
    await renderScreen()
    expect(screen.getByTestId("setup-mint-row").props.children).toBe(
      LL.FlashcardV2.setUpMintRow({ mint: isolatedMintName("https://mint.test") }),
    )
    expect(screen.getByTestId("setup-mint-change")).toBeTruthy()
    await tapNoPin()
    expect(card.record()).toEqual({ set: true, mint: "https://mint.test" })
    expect(mockFetchKeysetUnits).not.toHaveBeenCalled()
  })

  it("a card whose record already names a mint keeps it: no Change, and SET_CARD writes that mint again", async () => {
    mockCard = {
      ...(mockCard as CashuCardState),
      recordSet: true,
      record: cardRecord({ mint: `${MINIBITS}/` }),
    }
    await renderScreen()
    expect(screen.queryByTestId("setup-mint-change")).toBeNull()
    expect(screen.getByTestId("setup-mint-row").props.children).toBe(
      LL.FlashcardV2.setUpMintRow({ mint: isolatedMintName(MINIBITS) }),
    )
    await tapNoPin()
    expect(card.record()).toEqual({ set: true, mint: MINIBITS })
  })

  it("Change lists the mints, puts the till note beside each one not forge, and SET_CARD writes the one chosen", async () => {
    await renderScreen()
    choose("setup-mint-change")
    expect(screen.getByTestId("setup-mint-title").props.children).toBe(
      LL.FlashcardV2.setUpMintTitle(),
    )
    expect(screen.getByText(LL.FlashcardV2.setUpMintIntro())).toBeTruthy()
    // The app's own mint is chosen to start with, and says so to a screen reader.
    expect(
      screen.getByTestId("setup-mint-option-mint.test").props.accessibilityState,
    ).toEqual({ checked: true })
    // ENG-831: every mint but forge carries the till note, once; forge none.
    // The test's card mint (the dev bridge's) is not forge: tills don't take it.
    expect(screen.getAllByText(LL.FlashcardV2.setUpTillNote())).toHaveLength(4)
    ;["mint.test", "Minibits", "Macadamia", "Cuba"].forEach((name) =>
      expect(screen.getByTestId(`setup-mint-till-${name}`).props.children).toBe(
        LL.FlashcardV2.setUpTillNote(),
      ),
    )
    expect(screen.queryByTestId("setup-mint-till-Flash")).toBeNull()
    // The test's card mint is not forge, so even it carries the notice: once.
    expect(screen.getAllByTestId("setup-mint-choice-notice")).toHaveLength(1)
    expect(screen.getByTestId("setup-mint-choice-notice").props.children).toBe(
      LL.FlashcardV2.setUpMintNotice({ mint: isolatedMintName("https://mint.test") }),
    )

    choose("setup-mint-option-Minibits")
    expect(
      screen.getByTestId("setup-mint-option-Minibits").props.accessibilityState,
    ).toEqual({ checked: true })
    expect(screen.getByTestId("setup-mint-choice-notice").props.children).toBe(
      LL.FlashcardV2.setUpMintNotice({ mint: isolatedMintName(MINIBITS) }),
    )
    await next()

    expect(screen.getByTestId("setup-mint-row").props.children).toBe(
      LL.FlashcardV2.setUpMintRow({ mint: isolatedMintName(MINIBITS) }),
    )
    await tapNoPin()
    expect(card.record()).toEqual({ set: true, mint: MINIBITS })
    // A listed mint is taken as listed: nothing asked of it.
    expect(mockFetchKeysetUnits).not.toHaveBeenCalled()
  })

  it("choosing Flash (forge) carries no notice", async () => {
    await renderScreen()
    choose("setup-mint-change")
    choose("setup-mint-option-Flash")
    expect(screen.queryByTestId("setup-mint-choice-notice")).toBeNull()
    await next()
    await tapNoPin()
    expect(card.record()).toEqual({ set: true, mint: "https://forge.flashapp.me" })
  })

  it("Back changes nothing", async () => {
    await renderScreen()
    choose("setup-mint-change")
    choose("setup-mint-option-Minibits")
    choose("setup-mint-back")
    expect(screen.getByTestId("setup-mint-row").props.children).toBe(
      LL.FlashcardV2.setUpMintRow({ mint: isolatedMintName("https://mint.test") }),
    )
  })

  it("a written-in address: Continue waits for one a card can hold, and the field says why", async () => {
    await renderScreen()
    choose("setup-mint-change")
    choose("setup-mint-option-other")
    const field = screen.getByTestId("setup-mint-address")
    expect(field.props.value).toBe("https://")
    expect(field.props.autoCorrect).toBe(false)
    expect(field.props.autoCapitalize).toBe("none")
    expect(nextDisabled()).toBe(true)

    fireEvent.changeText(field, "https://mint.example/?q=1")
    fireEvent(field, "blur")
    expect(nextDisabled()).toBe(true)
    expect(screen.getByTestId("setup-mint-error").props.children).toBe(
      LL.FlashcardV2.setUpMintInvalid(),
    )

    fireEvent.changeText(field, `https://${"a".repeat(70)}.example`)
    fireEvent(field, "blur")
    expect(nextDisabled()).toBe(true)
    expect(screen.getByTestId("setup-mint-error").props.children).toBe(
      LL.FlashcardV2.setUpMintTooLong(),
    )
  })

  it("an address no mint answers at stays on the step, says so, and writes nothing", async () => {
    mockFetchKeysetUnits.mockRejectedValue(new Error("Network Error"))
    await renderScreen()
    choose("setup-mint-change")
    choose("setup-mint-option-other")
    fireEvent.changeText(screen.getByTestId("setup-mint-address"), "https://mnit.example")
    // Not forge: the till note and the notice, under the field, before Continue.
    expect(screen.getByTestId("setup-mint-address-till").props.children).toBe(
      LL.FlashcardV2.setUpTillNote(),
    )
    expect(screen.getByTestId("setup-mint-address-notice").props.children).toBe(
      LL.FlashcardV2.setUpMintNotice({ mint: isolatedMintName("https://mnit.example") }),
    )
    await next()
    expect(mockFetchKeysetUnits).toHaveBeenCalledWith("https://mnit.example")
    expect(screen.getByTestId("setup-mint-error").props.children).toBe(
      LL.FlashcardV2.setUpMintNoAnswer(),
    )
    expect(screen.getByTestId("setup-mint-title")).toBeTruthy()
  })

  it("a written-in forge address carries no till note and no notice (ENG-831)", async () => {
    await renderScreen()
    choose("setup-mint-change")
    choose("setup-mint-option-other")
    fireEvent.changeText(
      screen.getByTestId("setup-mint-address"),
      "https://Forge.flashapp.me/",
    )
    expect(screen.queryByTestId("setup-mint-address-till")).toBeNull()
    expect(screen.queryByTestId("setup-mint-address-notice")).toBeNull()
  })

  it("so does a mint that lists no sat keyset", async () => {
    mockFetchKeysetUnits.mockResolvedValue({ "00aabbccddeeff00": "usd" })
    await renderScreen()
    choose("setup-mint-change")
    choose("setup-mint-option-other")
    fireEvent.changeText(screen.getByTestId("setup-mint-address"), "https://usd.example")
    await next()
    expect(screen.getByTestId("setup-mint-error").props.children).toBe(
      LL.FlashcardV2.setUpMintNoAnswer(),
    )
  })

  it("an address that answers as a mint is written, as normalized", async () => {
    await renderScreen()
    choose("setup-mint-change")
    choose("setup-mint-option-other")
    fireEvent.changeText(
      screen.getByTestId("setup-mint-address"),
      "https://Mint.Example/Sats/",
    )
    await next()
    expect(mockFetchKeysetUnits).toHaveBeenCalledWith("https://mint.example/Sats")
    expect(screen.getByTestId("setup-mint-row").props.children).toBe(
      LL.FlashcardV2.setUpMintRow({
        mint: isolatedMintName("https://mint.example/Sats"),
      }),
    )
    expect(screen.getByTestId("setup-mint-row").props.children).toContain("mint.example")
    await tapNoPin()
    expect(card.record()).toEqual({ set: true, mint: "https://mint.example/Sats" })
  })
})

// ENG-830: a card exactly as the provisioner left it says it is waiting for
// its holder, in place of the first-phone line, and asks for nothing more.
describe("FlashcardV2SetupScreen: a card awaiting its holder (ENG-830)", () => {
  let card: FakeCard
  let order: string[]

  beforeEach(() => {
    jest.clearAllMocks()
    capturedOptions = undefined
    order = []
    card = createFakeCard(128, { owner: null, sealed: true, version: V22 })
    const answer = card.transceive.getMockImplementation()!
    card.transceive.mockImplementation(async (apdu) => {
      order.push(apdu[1].toString(16))
      return answer(apdu)
    })
    mockCard = cashuCardState({
      pubkey: card.pubkey,
      version: "2.2",
      major: 2,
      minor: 2,
      hasOwner: false,
      recordSet: false,
      pinState: "unset",
      unspent: 0,
      spent: 0,
      empty: 128,
      balance: 0,
      keysets: [],
      unitTotals: undefined,
      record: cardRecord({ recordSet: false, mint: "", design: null }),
      ownerKeySource: undefined,
    })
    mockRunResult = runOn(card)
    mockOwnerKeyFor.mockResolvedValue(undefined)
    mockNewOwnerKey.mockResolvedValue(SEED_KEY)
    mockSaveOwnerKey.mockImplementation(async () => {
      order.push("saved")
    })
    mockRefreshTipHeader.mockResolvedValue({
      bytes: headerBytes(HEADER_VECTORS[2]),
      time: HEADER_VECTORS[2].time,
    })
  })

  /** A stored record for this card, as `setupRecord` makes it. */
  const storedRecord = (
    status: CardSetupRecord["status"],
    extra: Partial<CardSetupRecord> = {},
  ): CardSetupRecord => ({
    ...actualOwnerStore.setupRecord(
      actualOwnerStore.freezeSetupIntent({
        cardPubkey: card.pubkey,
        mint: "https://mint.test",
      }),
      actualOwnerStore.newSetupProgress(),
      { status, at: 1 },
    ),
    ...extra,
  })

  it("says the card is waiting for its holder in place of the first-phone line", async () => {
    await renderScreen()
    expect(screen.getByTestId("setup-awaiting-holder").props.children).toBe(
      LL.FlashcardV2.setUpAwaitingHolder(),
    )
    expect(screen.queryByText(LL.FlashcardV2.setUpFirstPhone())).toBeNull()
    expect(screen.getByText(LL.FlashcardV2.setUpIntro())).toBeTruthy()
  })

  it("shows the first-phone line, not the awaiting one, for a card with a record set", async () => {
    mockCard = {
      ...(mockCard as CashuCardState),
      recordSet: true,
      record: cardRecord({ mint: "https://mint.test", design: null }),
    }
    await renderScreen()
    expect(screen.getByText(LL.FlashcardV2.setUpFirstPhone())).toBeTruthy()
    expect(screen.queryByTestId("setup-awaiting-holder")).toBeNull()
  })

  // forEach rather than it.each: the global `it` is typed without .each here.
  const heldSetups: [string, () => CardSetupRecord][] = [
    [
      "a verified setup",
      () =>
        storedRecord("set-up", { verification: { at: 1 } } as Partial<CardSetupRecord>),
    ],
    [
      "a setup of a foreign format",
      () => ({ ...storedRecord("started"), v: 2 } as unknown as CardSetupRecord),
    ],
  ]
  heldSetups.forEach(([label, record]) => {
    it(`shows the first-phone line when this phone holds ${label} for the card`, async () => {
      testStore = newStore({
        ...testStore.getState().flashcardV2,
        setups: { [card.pubkey]: record() },
      })
      await renderScreen()
      expect(screen.getByText(LL.FlashcardV2.setUpFirstPhone())).toBeTruthy()
      expect(screen.queryByTestId("setup-awaiting-holder")).toBeNull()
    })
  })

  const refused: [string, Partial<CashuCardState>][] = [
    ["a PIN set", { pinState: "set" }],
    ["an owner", { hasOwner: true }],
    ["one unspent proof", { unspent: 1, balance: 10 }],
  ]
  refused.forEach(([label, overrides]) => {
    it(`never says it is awaiting for a card with ${label}, which is refused at the intro`, async () => {
      mockCard = { ...(mockCard as CashuCardState), ...overrides }
      renderPlain()
      await waitFor(() => expect(screen.getByTestId("setup-error")).toBeTruthy())
      expect(screen.queryByTestId("setup-awaiting-holder")).toBeNull()
      expect(screen.queryByText(LL.FlashcardV2.setUpAwaitingHolder())).toBeNull()
      expect(order).toEqual([])
    })
  })

  it("the happy path from the awaiting intro: no PIN, then one tap press, as for any blank card", async () => {
    await renderScreen()
    expect(screen.getByTestId("setup-awaiting-holder")).toBeTruthy()
    fireEvent.press(screen.getByTestId("setup-no-pin"))
    await act(async () => {
      fireEvent.press(screen.getByTestId("setup-tap"))
    })
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(order).toEqual(["1", "16", "32", "16", "saved", "43", ...VERIFY_TAIL])
    expect(mockFlushPersisted).toHaveBeenCalledTimes(4)
    expect(disk?.setups?.[card.pubkey]).toMatchObject({
      status: "set-up",
      progress: { limitsSent: false, verified: true },
    })
  })
})

describe("3.1 holder setup", () => {
  const original = "02" + "ab".repeat(32)
  const other = "03" + "cd".repeat(32)
  const report = jest.fn()
  const open = async () => {
    renderPlain()
    await screen.findByTestId("setup-holder-unit")
  }
  const confirm = async (pin = "2468", again = pin) => {
    type(pin)
    fireEvent.press(screen.getByTestId("pin-next"))
    type(again)
    await act(async () => {
      fireEvent.press(screen.getByTestId("pin-next"))
    })
  }
  const retry = () => act(async () => fireEvent.press(screen.getByTestId("setup-tap")))
  const restoreProgress = (owned: boolean) => {
    const intent = actualOwnerStore.freezeSetupIntent({
      cardPubkey: original,
      mint: CASHU_MINT_URL,
      design: "FL2",
      pin: "2468",
    })
    const progress = {
      ...actualOwnerStore.newSetupProgress(),
      pinSent: true,
      ownerSent: owned,
    }
    const saved = actualOwnerStore.setupRecord(intent, progress, { status: "started" })
    testStore = newStore({
      ...testStore.getState().flashcardV2,
      setups: { [original]: saved },
    })
    mockCard = { ...(mockCard as CashuCardState), hasOwner: owned, pinState: "set" }
  }

  beforeEach(() => {
    jest.clearAllMocks()
    capturedOptions = undefined
    const record = {
      ...cardRecord({ format: 4, mint: "-", design: null }),
      hardestBits: 0,
      noPinWindow: 0,
    }
    const profile = { profiles: [7, 2], rate: 0, keysetEntries: 0, changeOwed: false }
    mockCard = cashuCardState({
      ...profile,
      pubkey: original,
      major: 3,
      minor: 1,
      version: "3.1",
      format: 4,
      record,
      hasOwner: false,
      pinState: "unset",
      unspent: 0,
      spent: 0,
      empty: 128,
      balance: 0,
      keysets: [],
      ownerKeySource: undefined,
    })
    mockHolder31Key.mockResolvedValue(SEED_KEY)
    mockSetUpHolder31.mockReset().mockResolvedValue(undefined)
    mockRefreshTipHeader.mockResolvedValue({ bytes: headerBytes(HEADER_VECTORS[2]) })
    mockRunResult = (op) => op(jest.fn(), report, { pubkey: original, version: [3, 1] })
  })

  describe("a card with an unfinished 3.x top-up on this phone", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const topUpEngine = require("@app/utils/cashu-card-topup/engine")

    it("is refused before the tap: no claim is sent", async () => {
      const owed = jest
        .spyOn(topUpEngine, "unfinishedHolder3xTopUps")
        .mockResolvedValue([{ id: "top-up", generation: 3, state: "minted" }])
      await open()
      await confirm()
      expect(owed).toHaveBeenCalledWith(expect.anything(), original)
      expect(mockRunKeys).not.toHaveBeenCalled()
      expect(mockSetUpHolder31).not.toHaveBeenCalled()
      expect(
        await screen.findByText("Finish the top-up for this eCash Card first."),
      ).toBeTruthy()
      owed.mockRestore()
    })

    it("a store that cannot be read shows the set-up failure and sends no claim", async () => {
      const owed = jest
        .spyOn(topUpEngine, "unfinishedHolder3xTopUps")
        .mockRejectedValue(new Error("keychain"))
      await open()
      await confirm()
      expect(await screen.findByText(LL.FlashcardV2.setUpFailed())).toBeTruthy()
      expect(mockRunKeys).not.toHaveBeenCalled()
      expect(mockSetUpHolder31).not.toHaveBeenCalled()
      owed.mockRestore()
    })

    it("counts a minted record, but not one flagged when the card's key changed", async () => {
      const minted = {
        id: "a",
        cardPubkey: original.toLowerCase(),
        generation: 3,
        state: "minted",
        createdAt: 1,
      }
      const flagged = { ...minted, id: "b", keyChangedAt: 2 }
      const store = { list: async () => [minted, flagged] }
      const owed = await topUpEngine.unfinishedHolder3xTopUps({ store }, original)
      expect(owed.map((r: { id: string }) => r.id)).toEqual(["a"])
      const none = await topUpEngine.unfinishedHolder3xTopUps(
        { store: { list: async () => [flagged] } },
        original,
      )
      expect(none).toEqual([])
    })

    it("flags a record whose card key changed, and keeps it otherwise as it was", async () => {
      const kept = { id: "a", state: "minted", generation: 3, updatedAt: 1 }
      // Saved through `update`: the store's `put` only adds, and refuses a
      // record already saved, so a flag written with it was never kept.
      let saved: unknown
      const update = jest.fn(async (_id: string, change: (r: typeof kept) => unknown) => {
        saved = change(kept)
        return saved
      })
      await topUpEngine.markKeyChanged(
        { store: { get: async () => kept, update }, now: () => 42 },
        "a",
      )
      expect(update).toHaveBeenCalledWith("a", expect.any(Function))
      expect(saved).toEqual({ ...kept, keyChangedAt: 42, updatedAt: 42 })
    })

    it("without one, set-up goes on as before", async () => {
      const owed = jest
        .spyOn(topUpEngine, "unfinishedHolder3xTopUps")
        .mockResolvedValue([])
      await open()
      await confirm()
      expect(owed).toHaveBeenCalledWith(expect.anything(), original)
      expect(mockRunKeys.mock.calls).toEqual([[original]])
      expect(mockSetUpHolder31).toHaveBeenCalled()
      owed.mockRestore()
    })
  })

  it("starts on the shared masked pad with the selected sats mint, keeps optional settings out of the path and starts one bound hold on confirm", async () => {
    await open()
    expect(screen.getByTestId("setup-holder-unit").props.children).toBe(
      "Flash (FORGE) · sats",
    )
    expect(screen.getByTestId("setup-holder-owner").props.children).toBe(
      LL.FlashcardV2.holderOwnership(),
    )
    expect(screen.queryByTestId("setup-no-pin")).toBeNull()
    expect(screen.queryByTestId("setup-mint-change")).toBeNull()
    expect(screen.queryByTestId("setup-limits-change")).toBeNull()
    // A separate read updates context between entry and confirmation.
    mockCard = { ...(mockCard as CashuCardState), pubkey: other }
    await confirm()
    expect(mockRunKeys.mock.calls).toEqual([[original]])
    expect(mockSetUpHolder31).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        pin: "2468",
        intent: expect.objectContaining({
          cardPubkey: original,
          mint: CASHU_MINT_URL,
          unit: 0,
          design: "FL2",
        }),
      }),
    )
    expect(capturedOptions).toMatchObject({
      holder31Setup: true,
      initialMessage: expect.stringContaining("same card"),
    })
    expect(mockGoBack).toHaveBeenCalledTimes(1)
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: "success", message: VERIFIED }),
    )
    expect(mockSetUpCard).not.toHaveBeenCalled()
  })

  it("sets up a fresh 3.2 card through the same holder setup as 3.1", async () => {
    mockCard = { ...(mockCard as CashuCardState), minor: 2, version: "3.2" }
    mockRunResult = (op) => op(jest.fn(), report, { pubkey: original, version: [3, 2] })
    await open()
    await confirm()
    expect(screen.queryByText(LL.FlashcardV2.holderNotReady())).toBeNull()
    expect(mockSetUpHolder31).toHaveBeenCalledTimes(1)
    expect(mockSetUpHolder31).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        pin: "2468",
        tap: { pubkey: original, version: [3, 2] },
        intent: expect.objectContaining({ cardPubkey: original, unit: 0 }),
      }),
    )
    expect(capturedOptions).toMatchObject({ holder31Setup: true })
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: "success", message: VERIFIED }),
    )
    expect(mockSetUpCard).not.toHaveBeenCalled()
  })

  it("requires matching valid PIN entries before any NFC session", async () => {
    await open()
    type("123")
    expect(screen.getByTestId("pin-next")).toBeDisabled()
    fireEvent.press(screen.getByTestId("pin-clear"))
    await confirm("2468", "2486")
    expect(errorText()).toBe(LL.FlashcardV2.pinMismatch())
    expect(screen.getByTestId("pin-step-title").props.children).toBe(
      LL.FlashcardV2.newPin(),
    )
    expect(screen.getByTestId("pin-entry").props.accessibilityLabel).toBe(
      LL.FlashcardV2.pinEntered({ count: 0 }),
    )
    expect(mockRunKeys).not.toHaveBeenCalled()
  })

  it("keeps mint and limit edits behind Card settings and preserves a partial PIN while there", async () => {
    await open()
    type("24")
    fireEvent.press(screen.getByTestId("setup-holder-settings"))
    fireEvent.press(screen.getByTestId("setup-mint-change"))
    fireEvent.press(screen.getByTestId("setup-mint-option-Minibits"))
    await act(async () => fireEvent.press(screen.getByTestId("setup-mint-next")))
    fireEvent.press(screen.getByTestId("setup-limits-change"))
    fireEvent.changeText(screen.getByTestId("setup-limits-day"), "50")
    fireEvent.press(screen.getByTestId("setup-limits-next"))
    fireEvent.press(screen.getByTestId("setup-settings-back"))
    expect(screen.getByTestId("setup-holder-unit").props.children).toMatch(
      /Minibits.*sats/,
    )
    expect(screen.getByTestId("pin-entry").props.accessibilityLabel).toBe(
      LL.FlashcardV2.pinEntered({ count: 2 }),
    )
    await confirm("68", "2468")
    expect(mockSetUpHolder31.mock.calls[0][1].intent).toMatchObject({
      mint: "https://mint.minibits.cash/Bitcoin",
      limits: { ...NO_LIMITS, day: 50 },
    })
  })

  it("keeps the hold active and emits success only after the setup engine verifies", async () => {
    let finish = () => {}
    mockSetUpHolder31.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    await open()
    await confirm()
    expect(screen.getByTestId("setup-tap")).toBeDisabled()
    expect(screen.getByTestId("setup-tap-note").props.children).toBe(
      LL.FlashcardV2.holderWorking(),
    )
    expect(report).toHaveBeenCalledWith(LL.FlashcardV2.holderWorking())
    expect(mockToast).not.toHaveBeenCalled()
    expect(mockGoBack).not.toHaveBeenCalled()
    await act(async () => finish())
    expect(mockGoBack).toHaveBeenCalledTimes(1)
  })

  it("keeps an interruption and a wrong-card retry bound to the original intent; neither reports success", async () => {
    mockSetUpHolder31.mockRejectedValueOnce(new Error("lost field"))
    await open()
    await confirm()
    expect(errorText()).toBe(LL.FlashcardV2.holderInterrupted())
    expect(screen.getByTestId("setup-tap").props.accessibilityLabel).toBe(
      LL.FlashcardV2.holderRetry(),
    )
    mockRunResult = async () => {
      throw new WrongCardError(other)
    }
    await retry()
    expect(errorText()).toBe(LL.FlashcardV2.wrongCard())
    expect(mockToast).not.toHaveBeenCalled()
    mockRunResult = async () => {
      throw new CardNeedsUpdateError("newer")
    }
    await retry()
    expect(errorText()).toBe(LL.FlashcardV2.wrongCard())
    expect(mockToast).not.toHaveBeenCalled()
    mockRunResult = (op) => op(jest.fn(), report, { pubkey: original, version: [3, 1] })
    await retry()
    expect(mockRunKeys.mock.calls).toEqual([
      [original],
      [original],
      [original],
      [original],
    ])
    expect(mockSetUpHolder31.mock.calls[0][1].intent).toBe(
      mockSetUpHolder31.mock.calls[1][1].intent,
    )
    expect(mockFreezeSetupIntent).toHaveBeenCalledTimes(1)
    expect(mockGoBack).toHaveBeenCalledTimes(1)
  })

  it("asks to reconnect when the clock anchor is unavailable, then retries without asking for the PIN again", async () => {
    mockRefreshTipHeader.mockResolvedValueOnce(undefined)
    await open()
    await confirm()
    expect(errorText()).toBe(LL.FlashcardV2.holderNeedsConnection())
    expect(mockRunKeys).not.toHaveBeenCalled()
    await retry()
    expect(mockRunKeys.mock.calls).toEqual([[original]])
    expect(mockGoBack).toHaveBeenCalledTimes(1)
  })

  it("stops at a signed-out direct entry before wallet or NFC access", async () => {
    mockSignedIn = false
    renderPlain()
    expect(await screen.findByText(LL.FlashcardV2.holderSignIn())).toBeTruthy()
    expect(mockHolder31Key).not.toHaveBeenCalled()
    expect(mockRunKeys).not.toHaveBeenCalled()
  })

  it("explains how to recover an unavailable wallet before asking for a PIN", async () => {
    mockHolder31Key.mockRejectedValueOnce(new actualOwnerStore.Holder31RecoveryKeyError())
    renderPlain()
    expect(await screen.findByText(LL.FlashcardV2.holderNeedsWallet())).toBeTruthy()
    expect(screen.queryByTestId("pin-next")).toBeNull()
    expect(mockRunKeys).not.toHaveBeenCalled()
  })

  it("stops after an interrupted first PIN when a new read finds no owner, without trying a PIN", async () => {
    restoreProgress(false)
    renderPlain()
    expect(await screen.findByText(LL.FlashcardV2.holderPinOnly())).toBeTruthy()
    expect(mockHolder31Key).not.toHaveBeenCalled()
    expect(mockRunKeys).not.toHaveBeenCalled()
    expect(screen.queryByTestId("setup-tap")).toBeNull()
  })

  it("resumes an already-claimed card by checking the existing setup without asking for a PIN or a network header", async () => {
    restoreProgress(true)
    renderPlain()
    await screen.findByTestId("setup-tap")
    expect(screen.queryByTestId("pin-next")).toBeNull()
    await retry()
    expect(mockSetUpHolder31.mock.calls[0][1]).toMatchObject({
      pin: undefined,
      progress: { ownerSent: true },
    })
    expect(mockRefreshTipHeader).not.toHaveBeenCalled()
    expect(mockGoBack).toHaveBeenCalledTimes(1)
  })
})

/**
 * A phone with no recovery phrase (no Bitcoin wallet): the 3.x card is set up
 * with its PIN alone (spec/APDU.md "A holder with no phone"), as Flash POS
 * does. Hold the card, one screen of what that means, a PIN chosen twice,
 * one hold. A phone with a phrase keeps the owner's set-up.
 */
describe("PIN-only set-up on a phone with no recovery phrase", () => {
  const original = "02" + "ab".repeat(32)
  const NOTICE =
    "Your money lives on this card. Change phones or lose one, and your money is still here. Keep your card and PIN safe. They are the only way to your money, even for Flash."
  const report = jest.fn()
  const confirm = async (pin = "2468", again = pin) => {
    type(pin)
    fireEvent.press(screen.getByTestId("pin-next"))
    type(again)
    await act(async () => {
      fireEvent.press(screen.getByTestId("pin-next"))
    })
  }
  const open = async () => {
    renderPlain()
    await screen.findByTestId("setup-pin-only-notice")
  }
  const pinOnlyRecord = (progress: Record<string, unknown>): CardSetupRecord =>
    actualOwnerStore.setupRecord(
      actualOwnerStore.freezeSetupIntent({
        cardPubkey: original,
        mint: CASHU_MINT_URL,
        design: "FL2",
        pin: "2468",
        limits: PIN_ONLY_LIMITS,
        pinOnly: true,
      }),
      { ...actualOwnerStore.newSetupProgress(), ...progress },
      { status: "started" },
    )

  beforeEach(() => {
    jest.clearAllMocks()
    capturedOptions = undefined
    mockHasPhrase.mockResolvedValue(false)
    mockSetUpPinOnly.mockReset().mockResolvedValue({ at: 1 })
    const record = {
      ...cardRecord({ format: 4, mint: "-", design: null }),
      hardestBits: 0,
      noPinWindow: 0,
    }
    mockCard = cashuCardState({
      profiles: [0xff, 3],
      rate: 0,
      keysetEntries: 0,
      changeOwed: false,
      pubkey: original,
      major: 3,
      minor: 2,
      version: "3.2",
      format: 4,
      record,
      hasOwner: false,
      pinState: "unset",
      unspent: 0,
      spent: 0,
      empty: 128,
      balance: 0,
      keysets: [],
      ownerKeySource: undefined,
    } as Partial<CashuCardState>)
    mockRefreshTipHeader.mockResolvedValue({ bytes: headerBytes(HEADER_VECTORS[2]) })
    mockRunResult = (op) => op(jest.fn(), report, { pubkey: original, version: [3, 2] })
  })
  afterAll(() => {
    mockHasPhrase.mockResolvedValue(true)
  })

  it("shows the approved text, then a PIN chosen twice, then one hold: no owner key, no owner's claim", async () => {
    await open()
    expect(screen.getByTestId("setup-pin-only-notice").props.children).toBe(NOTICE)
    expect(LL.FlashcardV2.pinOnlyNotice()).toBe(NOTICE)
    fireEvent.press(screen.getByTestId("setup-pin-only-continue"))
    expect(screen.getByTestId("pin-step-title").props.children).toBe(
      LL.FlashcardV2.setupPinTitle(),
    )
    // No ownership line and no settings: the card has no owner, its limits are fixed.
    expect(screen.queryByTestId("setup-holder-owner")).toBeNull()
    expect(screen.queryByTestId("setup-holder-settings")).toBeNull()
    await confirm()
    expect(mockHolder31Key).not.toHaveBeenCalled()
    expect(mockSetUpHolder31).not.toHaveBeenCalled()
    expect(mockRunKeys.mock.calls).toEqual([[original]])
    expect(mockSetUpPinOnly).toHaveBeenCalledTimes(1)
    const [, args] = mockSetUpPinOnly.mock.calls[0]
    expect(args).toMatchObject({
      tap: { pubkey: original, version: [3, 2] },
      pin: "2468",
      anchor: headerBytes(HEADER_VECTORS[2]),
      intent: {
        cardPubkey: original,
        mint: CASHU_MINT_URL,
        pinOnly: true,
        pinChosen: true,
        refundKey: null,
        limits: PIN_ONLY_LIMITS,
      },
    })
    expect(capturedOptions).toMatchObject({ holder31Setup: true })
    const assumed = (capturedOptions?.assume as (r: string) => { hasOwner: boolean })(
      "verified",
    )
    expect(assumed.hasOwner).toBe(false)
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: LL.FlashcardV2.pinOnlySetUpDone() }),
    )
  })

  it("a phone with a recovery phrase keeps the owner's set-up, unchanged", async () => {
    mockHasPhrase.mockResolvedValue(true)
    mockHolder31Key.mockResolvedValue(SEED_KEY)
    mockSetUpHolder31.mockReset().mockResolvedValue(undefined)
    renderPlain()
    await screen.findByTestId("setup-holder-unit")
    expect(screen.queryByTestId("setup-pin-only-notice")).toBeNull()
    expect(screen.getByTestId("setup-holder-owner")).toBeTruthy()
    await confirm()
    expect(mockSetUpHolder31).toHaveBeenCalledTimes(1)
    expect(mockSetUpPinOnly).not.toHaveBeenCalled()
  })

  it("a Keychain that does not answer leaves the owner's set-up, as before", async () => {
    mockHasPhrase.mockRejectedValue(new Error("keychain"))
    mockHolder31Key.mockResolvedValue(SEED_KEY)
    renderPlain()
    await screen.findByTestId("setup-holder-unit")
    expect(screen.queryByTestId("setup-pin-only-notice")).toBeNull()
  })

  it("a tap cut short is finished by the next hold, with the same sequence and PIN", async () => {
    mockSetUpPinOnly
      .mockReset()
      .mockImplementationOnce(async (_t, { progress }) => {
        progress.pinSent = true
        throw new Error("tag was lost")
      })
      .mockResolvedValueOnce({ at: 1 })
    await open()
    fireEvent.press(screen.getByTestId("setup-pin-only-continue"))
    await confirm()
    expect(await screen.findByText(LL.FlashcardV2.holderInterrupted())).toBeTruthy()
    expect(mockGoBack).not.toHaveBeenCalled()
    await act(async () => fireEvent.press(screen.getByTestId("setup-tap")))
    expect(mockSetUpPinOnly).toHaveBeenCalledTimes(2)
    const [first, second] = mockSetUpPinOnly.mock.calls.map(([, args]) => args)
    expect(second.intent).toBe(first.intent)
    expect(second.progress).toBe(first.progress)
    expect(second.pin).toBe("2468")
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
  })

  it("a card cleared under a new key is told to be read again, and forgotten here", async () => {
    mockSetUpPinOnly
      .mockReset()
      .mockRejectedValue(new PinOnlyCardClearedError("03" + "cd".repeat(32)))
    await open()
    fireEvent.press(screen.getByTestId("setup-pin-only-continue"))
    await confirm()
    expect(await screen.findByText(LL.FlashcardV2.pinOnlyCleared())).toBeTruthy()
    expect(mockForget).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId("setup-close")).toBeTruthy()
  })

  const OTHER = "03" + "cd".repeat(32)
  /** The first hold sends RESET and is cut short; the next reaches another card. */
  const resetThenOther = async (other: WrongCardError) => {
    mockSetUpPinOnly
      .mockReset()
      .mockImplementationOnce(async (_t, { intent, progress, persist }) => {
        // As `setUpPinOnly` does: the record is on disk before RESET goes out.
        progress.resetSent = true
        await persist(
          actualOwnerStore.setupRecord(intent, progress, { status: "started" }),
        )
        throw new Error("tag was lost")
      })
      .mockRejectedValueOnce(other)
    await open()
    fireEvent.press(screen.getByTestId("setup-pin-only-continue"))
    await confirm()
    expect(await screen.findByText(LL.FlashcardV2.holderInterrupted())).toBeTruthy()
    expect(testStore.getState().flashcardV2.setups?.[original]).toBeDefined()
    await act(async () => fireEvent.press(screen.getByTestId("setup-tap")))
    expect(mockSetUpPinOnly).toHaveBeenCalledTimes(2)
  }

  it("after a reset went out, a different card with a PIN is a different card: the record is kept", async () => {
    await resetThenOther(new WrongCardError(OTHER, { blank: false }))
    expect(errorText()).toBe(LL.FlashcardV2.wrongCard())
    expect(testStore.getState().flashcardV2.setups?.[original]).toBeDefined()
    expect(mockForget).not.toHaveBeenCalled()
    expect(screen.getByTestId("setup-tap")).toBeTruthy()
    expect(screen.queryByTestId("setup-close")).toBeNull()
  })

  it("after a reset went out, a different card that reads cleared is told to be read again", async () => {
    await resetThenOther(new WrongCardError(OTHER, { blank: true }))
    expect(await screen.findByText(LL.FlashcardV2.pinOnlyCleared())).toBeTruthy()
    expect(testStore.getState().flashcardV2.setups?.[original]).toBeUndefined()
    expect(mockForget).toHaveBeenCalledTimes(1)
  })

  it("setUpFailure: only a different card that reads cleared, after a reset went out, is cleared", () => {
    const pinOnly = { holder31: true, pinOnly: true }
    expect(
      setUpFailure(new WrongCardError(OTHER), LL, { ...pinOnly, resetSent: true }),
    ).toEqual({ message: LL.FlashcardV2.wrongCard() })
    expect(
      setUpFailure(new WrongCardError(OTHER, { blank: false }), LL, {
        ...pinOnly,
        resetSent: true,
      }),
    ).toEqual({ message: LL.FlashcardV2.wrongCard() })
    expect(
      setUpFailure(new WrongCardError(OTHER, { blank: true }), LL, {
        ...pinOnly,
        resetSent: false,
      }),
    ).toEqual({ message: LL.FlashcardV2.wrongCard() })
    expect(
      setUpFailure(new WrongCardError(OTHER, { blank: true }), LL, {
        ...pinOnly,
        resetSent: true,
      }),
    ).toEqual({ message: LL.FlashcardV2.pinOnlyCleared(), final: true, cleared: true })
  })

  it("after a restart, a PIN-only setup with its PIN on the card asks the PIN once, with no tries count", async () => {
    testStore = newStore({
      cards: {},
      setups: { [original]: pinOnlyRecord({ pinSent: true }) },
    })
    mockCard = { ...(mockCard as CashuCardState), pinState: "set" }
    renderPlain()
    expect(await screen.findByTestId("pin-step-title")).toBeTruthy()
    expect(screen.getByTestId("pin-step-title").props.children).toBe(
      LL.FlashcardV2.setUpResumePin(),
    )
    expect(screen.queryByTestId("setup-pin-tries")).toBeNull()
    expect(screen.queryByTestId("setup-pin-unknown")).toBeNull()
    expect(screen.queryByTestId("setup-pin-only-notice")).toBeNull()
    type("2468")
    fireEvent.press(screen.getByTestId("pin-next"))
    mockSetUpPinOnly
      .mockReset()
      .mockRejectedValueOnce(new CardError(0x63c1, "VERIFY_PIN"))
      .mockResolvedValueOnce({ at: 1 })
    await act(async () => fireEvent.press(screen.getByTestId("setup-tap")))
    // A card with no owner never blocks: a wrong PIN is typed again.
    expect(await screen.findByText(LL.FlashcardV2.pinOnlyWrongPin())).toBeTruthy()
    expect(screen.getByTestId("pin-step-title").props.children).toBe(
      LL.FlashcardV2.setUpResumePin(),
    )
    type("1357")
    fireEvent.press(screen.getByTestId("pin-next"))
    await act(async () => fireEvent.press(screen.getByTestId("setup-tap")))
    expect(mockSetUpPinOnly.mock.calls.map(([, args]) => args.pin)).toEqual([
      "2468",
      "1357",
    ])
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1))
  })

  it("an owner's setup under way stays the owner's, phrase or none", async () => {
    testStore = newStore({
      cards: {},
      setups: {
        [original]: actualOwnerStore.setupRecord(
          actualOwnerStore.freezeSetupIntent({
            cardPubkey: original,
            mint: CASHU_MINT_URL,
            design: "FL2",
            pin: "2468",
          }),
          { ...actualOwnerStore.newSetupProgress(), pinSent: true },
          { status: "started" },
        ),
      },
    })
    mockCard = { ...(mockCard as CashuCardState), pinState: "set" }
    renderPlain()
    // As before: the owner's setup cut after its PIN stops here.
    expect(await screen.findByText(LL.FlashcardV2.holderPinOnly())).toBeTruthy()
    expect(mockSetUpPinOnly).not.toHaveBeenCalled()
  })

  describe("PIN-only set-up, the app's look", () => {
    it("shows the notice under the card picture", async () => {
      await open()
      expect(screen.getByTestId("setup-stage")).toBeTruthy()
      expect(screen.getByTestId("setup-pin-only-notice").props.children).toBe(
        LL.FlashcardV2.pinOnlyNotice(),
      )
    })

    it("titles the PIN steps choose a PIN, then type it again", async () => {
      await open()
      fireEvent.press(screen.getByTestId("setup-pin-only-continue"))
      expect(screen.getByTestId("pin-step-title").props.children).toBe(
        LL.FlashcardV2.setupPinTitle(),
      )
      type("2468")
      fireEvent.press(screen.getByTestId("pin-next"))
      expect(screen.getByTestId("pin-step-title").props.children).toBe(
        LL.FlashcardV2.setupPinAgain(),
      )
    })

    it("a refusal shows the card with no tick", async () => {
      mockSetUpPinOnly
        .mockReset()
        .mockRejectedValue(new PinOnlyCardClearedError("03" + "cd".repeat(32)))
      await open()
      fireEvent.press(screen.getByTestId("setup-pin-only-continue"))
      await confirm()
      expect(await screen.findByText(LL.FlashcardV2.pinOnlyCleared())).toBeTruthy()
      expect(screen.getByTestId("setup-stage")).toBeTruthy()
      expect(screen.queryByTestId("setup-stage-done")).toBeNull()
    })
  })
})

it("a PIN-only set-up never shows the mint and unit line; the owner set-up still does at its PIN step", async () => {
  const pubkey = "02" + "ab".repeat(32)
  const blank32 = () =>
    cashuCardState({
      profiles: [0xff, 3],
      rate: 0,
      keysetEntries: 0,
      changeOwed: false,
      pubkey,
      major: 3,
      minor: 2,
      version: "3.2",
      format: 4,
      record: {
        ...cardRecord({ format: 4, mint: "-", design: null }),
        hardestBits: 0,
        noPinWindow: 0,
      },
      hasOwner: false,
      pinState: "unset",
      unspent: 0,
      spent: 0,
      empty: 128,
      balance: 0,
      keysets: [],
      ownerKeySource: undefined,
    } as Partial<CashuCardState>)
  mockRefreshTipHeader.mockResolvedValue({ bytes: headerBytes(HEADER_VECTORS[2]) })
  mockRunResult = (op) => op(jest.fn(), jest.fn(), { pubkey, version: [3, 2] })

  // PIN-only (no recovery phrase): not at the notice, the choose-PIN step, or its confirmation.
  mockHasPhrase.mockResolvedValue(false)
  mockCard = blank32()
  const pinOnly = renderPlain()
  await screen.findByTestId("setup-pin-only-notice")
  expect(screen.queryByTestId("setup-holder-unit")).toBeNull()
  expect(screen.queryByText("Flash (FORGE) · sats")).toBeNull()
  fireEvent.press(screen.getByTestId("setup-pin-only-continue"))
  expect(screen.getByTestId("pin-step-title").props.children).toBe(
    LL.FlashcardV2.setupPinTitle(),
  )
  expect(screen.queryByTestId("setup-holder-unit")).toBeNull()
  expect(screen.queryByText("Flash (FORGE) · sats")).toBeNull()
  type("2468")
  fireEvent.press(screen.getByTestId("pin-next"))
  expect(screen.queryByTestId("setup-holder-unit")).toBeNull()
  expect(screen.queryByText("Flash (FORGE) · sats")).toBeNull()
  pinOnly.unmount()

  // Owner set-up (a recovery phrase): the line stays where it was, at the choose-PIN step.
  mockHasPhrase.mockResolvedValue(true)
  mockCard = blank32()
  renderPlain()
  expect((await screen.findByTestId("setup-holder-unit")).props.children).toBe(
    "Flash (FORGE) · sats",
  )
  expect(screen.queryByTestId("setup-pin-only-notice")).toBeNull()
})
