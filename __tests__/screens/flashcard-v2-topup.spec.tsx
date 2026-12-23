/**
 * ENG-616: the Cashu card top-up screen. The engine (cashu-card-topup) has its
 * own spec against a signing mint; this one drives the screen's steps with
 * the engine and the card taps stubbed at their edges.
 */
import * as React from "react"
import { AppState, StyleSheet } from "react-native"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { NfcError } from "react-native-nfc-manager"

import { CashuCardState } from "../../app/contexts/Flashcard"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import appTheme from "../../app/rne-theme/theme"
import {
  FlashcardV2TopUpScreen,
  holder3xCheckFailure,
  holder3xEligibility,
  holder3xLoadFailure,
  topUpEligibility,
} from "../../app/screens/card-screen/flashcard-v2-topup"
import { CardError, CardProofSlot, WrongCardError } from "../../app/utils/cashu-card"
import { setCardBridge } from "../../app/utils/cashu-card-bridge"
import { RelayUnsettledError } from "../../app/utils/cashu-card-relay"
import {
  ReclaimPlan,
  ReclaimResult,
  TopUpError,
  TopUpRecord,
} from "../../app/utils/cashu-card-topup"
import { cardRecord, cashuCardState } from "../helpers/cashu-card-state"
import { isolatedMintName } from "../../app/utils/cashu-card-format"

loadLocale("en")
const LL = i18nObject("en")

const PUBKEY = "02" + "ab".repeat(32)

/**
 * An empty 2.0 card, set up by another phone (so a PIN, where it has one, is
 * asked for): what most of these flows were written against. A card this
 * phone owns is `card({ ownerKeySource: "seed" })`.
 */
const card = (over: Partial<CashuCardState> = {}): CashuCardState =>
  cashuCardState({
    pubkey: PUBKEY,
    maxSlots: 32,
    unspent: 0,
    spent: 0,
    empty: 32,
    pinState: "unset",
    balance: 0,
    keysets: [],
    unitTotals: undefined,
    ownerKeySource: undefined,
    ...over,
  })

const record = (over: Partial<TopUpRecord> = {}): TopUpRecord => ({
  version: 2,
  cardFormat: 4,
  id: "topup-1",
  cardPubkey: PUBKEY,
  // The card's own mint (its record, `cashuCardState`): forge (ENG-787).
  mintUrl: "https://forge.flashapp.me",
  unit: "sat",
  amount: 1000,
  keysetId: "0059534ce0bfa19a",
  quote: {
    id: "q",
    request: "lnbc",
    expiry: null,
    requestedAt: 1,
    quotedAt: 1,
    lifeMs: null,
  },
  outputs: [],
  payment: {
    walletId: "cash",
    idempotencyKey: "k",
    dispatched: false,
    everDispatched: false,
  },
  loadStarted: false,
  state: "quoted",
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

let mockCard: CashuCardState | undefined
let mockParams:
  | {
      topUpId?: string
      suggestedAmount?: {
        amount: number
        currency: "USD" | "BTC"
        currencyCode: "USD" | "BTC"
      }
    }
  | undefined
let mockUsdEnabled = false
/** This phone's setup records, by card key (the redux slice's `setups`). */
let mockSetups: Record<string, unknown> = {}
/** The mint the screen handed `useCardTopUp`: the card's own. */
const mockUseCardTopUp = jest.fn()
const mockTidiesList = jest.fn()
let mockEntered = 1000
/** The display currency, and how many of its cents one US cent buys. */
let mockDisplayCode = "USD"
let mockDisplayRate = 1
let mockFocused = true
let mockNfcState: "ready" | "off" | "unsupported" = "ready"
let beforeRemove: (() => void) | undefined
const mockGoBack = jest.fn()
const mockStoreGet = jest.fn()
const mockStoreList = jest.fn()
/** The mint the screen's deps were built against; undefined: the bridge's mint now. */
let mockDepsMintUrl: string | undefined
const mockNudge = jest.fn()
const mockFeeFor = jest.fn()
const mockCheckPin = jest.fn()
const mockCheckCard3 = jest.fn()
/** The screen's `onWait`, as it handed it to the hook. */
let mockOnWait: (() => void) | undefined
const mockLoad = jest.fn()
const mockReclaimPlanFor = jest.fn()
const mockPrepare = jest.fn()
const mockPay = jest.fn()
const mockMint = jest.fn()
const mockCancel = jest.fn()

jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../app/i18n/i18n-util").i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({
    goBack: mockGoBack,
    navigate: jest.fn(),
    addListener: (event: string, handler: () => void) => {
      if (event === "beforeRemove") beforeRemove = handler
      return () => undefined
    },
  }),
  useRoute: () => ({ params: mockParams }),
  useIsFocused: () => mockFocused,
}))
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("../helpers/safe-area-context-mock").build(),
)
jest.mock("@app/config/feature-flags-context", () => ({
  useFeatureFlags: () => ({
    cashuCardUsdEnabled: mockUsdEnabled,
  }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useHomeAuthedQuery: () => ({
    data: {
      me: {
        defaultAccount: {
          wallets: [{ id: "cash", walletCurrency: "USD", balance: 50_000 }],
        },
      },
    },
  }),
}))
jest.mock("@app/hooks/useFlashcard", () => ({
  useFlashcard: () => ({ cashuCard: mockCard }),
}))
jest.mock("@app/hooks/use-price-conversion", () => ({
  usePriceConversion: () => ({
    // One sat is one cent here: the screen's own arithmetic is what is tested.
    convertMoneyAmount: (
      amount: { amount: number; currency?: string },
      currency: string,
    ) => ({
      amount:
        amount.currency === "USD" && currency !== "USD"
          ? Math.round(amount.amount * mockDisplayRate)
          : amount.amount,
      currency,
      currencyCode: currency,
    }),
  }),
}))
jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: ({ moneyAmount }: { moneyAmount: { amount: number } }) =>
      `$${(moneyAmount.amount / 100).toFixed(2)}`,
    fractionDigits: 2,
    displayCurrency: mockDisplayCode,
  }),
}))
jest.mock("@app/store/redux", () => ({
  ...jest.requireActual("@app/store/redux"),
  useAppSelector: (pick: (state: unknown) => unknown) =>
    pick({ flashcardV2: { setups: mockSetups } }),
}))
jest.mock("@app/hooks/use-card-top-up", () => ({
  useCardTopUp: (mintUrl: string, opts?: { onWait?: () => void }) => {
    mockOnWait = opts?.onWait
    return mockCardTopUp(mintUrl)
  },
  nudgeTopUpMinter: () => mockNudge(),
}))
const mockCardTopUp = (mintUrl: string) => ({
  ...mockUseCardTopUp(mintUrl),
  deps: {
    store: { get: mockStoreGet, list: mockStoreList, tidies: { list: mockTidiesList } },
    mint: {
      // The mint the screen asked for, as the real hook's deps are.
      url: mockDepsMintUrl ?? mintUrl,
    },
  },
  feeFor: mockFeeFor,
  checkPin: mockCheckPin,
  checkCard3: mockCheckCard3,
  load: mockLoad,
  reclaimPlanFor: mockReclaimPlanFor,
})
jest.mock("@app/utils/cashu-card-topup", () => ({
  ...jest.requireActual("@app/utils/cashu-card-topup"),
  prepareTopUp: (...args: unknown[]) => mockPrepare(...args),
  payTopUp: (...args: unknown[]) => mockPay(...args),
  mintTopUp: (...args: unknown[]) => mockMint(...args),
  cancelTopUp: (...args: unknown[]) => mockCancel(...args),
}))
// Whether NFC is on, as the hold start asks it (no card bridge set here).
jest.mock("@app/utils/cashu-card-nfc", () => ({
  ...jest.requireActual("@app/utils/cashu-card-nfc"),
  nfcState: () => Promise.resolve(mockNfcState),
}))
// The app is in front: a hold may start by itself.
Object.defineProperty(AppState, "currentState", { value: "active", configurable: true })

const renderScreen = () =>
  render(
    <ThemeProvider
      theme={createTheme({
        mode: "light",
        lightColors: appTheme.lightColors,
        darkColors: appTheme.darkColors,
      })}
    >
      <FlashcardV2TopUpScreen />
    </ThemeProvider>,
  )
// The screen reads the card's unfinished top-ups as it mounts, and shows the
// amount field once that read settles. A test that awaits nothing else lets
// the read settle first, inside act().
const renderSettled = async () => {
  renderScreen()
  await act(async () => undefined)
}

const press = (text: string) => fireEvent.press(screen.getByText(text))
const outputs = (count: number) =>
  Array.from({ length: count }, () => ({ amount: 1, secret: "", r: "", B_: "" }))
/** Moves the keys to the PIN row (where there is one) and types `digits`. */
const typePin = (digits: string) => {
  const row = screen.queryByTestId("topup-pin-entry")
  if (row) fireEvent.press(row)
  for (const d of digits) fireEvent.press(screen.getByTestId(`pin-${d}`))
}
/**
 * Types `cents` after Custom, as the Visa card load writes them
 * (`amountTextOf`: "15", "0.50"), with the digit and decimal keys; then
 * Set amount, where it shows. With no Custom chip (a resumed top-up, or off the
 * entry step: a check already quoted the top-up) or with the tap line showing,
 * there is nothing to type. More than nine whole digits cannot be typed.
 */
const enterAmount = (cents = mockEntered) => {
  if (!screen.queryByTestId("topup-chip-custom") || screen.queryByTestId("topup-tap"))
    return
  if (cents >= 100_000_000_000) {
    throw new Error(
      `${cents} has more than 9 whole digits: open with it as suggestedAmount`,
    )
  }
  const text =
    cents % 100 === 0
      ? String(cents / 100)
      : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`
  fireEvent.press(screen.getByTestId("topup-chip-custom"))
  for (const c of text) {
    fireEvent.press(screen.getByTestId(c === "." ? "pin-decimal" : `pin-${c}`))
  }
  const setAmount = screen.queryByTestId("topup-set-amount")
  if (setAmount) fireEvent.press(setAmount)
}
/** The amount on the confirm's card face (`CardStage`'s chip). */
const confirmAmount = () =>
  screen.getByTestId("topup-confirm-amount").props.children.props.children.props.text
/** Lets every promise and effect the last press started run out. */
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 0)
      }),
  )
/** "Top up", where the entry step shows it; then the holds and the quote run out. */
const go = async () => {
  const button = screen.queryByTestId("topup-go")
  if (button) await act(async () => fireEvent.press(button))
  await settle()
}
/** The load hold now starts by itself; a press is "Try again", where it shows. */
const loadTap = async () => {
  const retry = screen.queryByTestId("topup-hold-retry")
  if (retry) await act(async () => fireEvent.press(retry))
  await settle()
}
/** The load hold starts by itself once the money is minted: waits until it has run. */
const loadRuns = async () => {
  await waitFor(() => expect(mockLoad).toHaveBeenCalled())
  await settle()
}
const errorText = () => screen.getByTestId("topup-error").props.children
/** What a load tap's reclaim found on a card with no spent slots. */
const NO_RECLAIM: ReclaimResult = { reclaimable: 0, settling: 0, cleared: 0, spent: 0 }
/** `count` spent slots, as the last tap read them. */
const spentSlots = (count: number): CardProofSlot[] =>
  Array.from({ length: count }, (_, i) => ({
    slot: i,
    status: "spent",
    keysetId: "0059534ce0bfa19a",
    amount: 1,
    nonce: (i + 1).toString(16).padStart(64, "0"),
    C: "02" + "ab".repeat(32),
    date: 0,
  }))

beforeEach(() => {
  jest.clearAllMocks()
  // A test that stops early leaves its unused once-answers queued: none carries over.
  ;[
    mockPrepare,
    mockPay,
    mockMint,
    mockLoad,
    mockCancel,
    mockCheckPin,
    mockCheckCard3,
    mockStoreGet,
    mockFeeFor,
  ].forEach((mock) => mock.mockReset())
  mockFocused = true
  mockNfcState = "ready"
  mockCard = card()
  mockParams = undefined
  mockUsdEnabled = false
  mockTidiesList.mockResolvedValue([])
  mockEntered = 1000
  mockDisplayCode = "USD"
  mockDisplayRate = 1
  mockDepsMintUrl = undefined
  beforeRemove = undefined
  mockStoreList.mockResolvedValue([])
  mockFeeFor.mockResolvedValue(0)
  mockPrepare.mockResolvedValue(record())
  mockPay.mockResolvedValue({
    record: record({ state: "paid" }),
    result: { status: "paid" },
  })
  mockMint.mockResolvedValue({ record: record({ state: "minted" }), status: "minted" })
  mockLoad.mockResolvedValue({ record: record({ state: "loaded" }), reclaim: NO_RECLAIM })
  mockReclaimPlanFor.mockResolvedValue({ reclaimable: 0, settling: 0 })
})

/**
 * A 3.x card with a PIN and no owner (set up on a phone with no recovery
 * phrase, or at a till): it loads under its PIN like an owned one (LOAD_PROOF:
 * "a PIN set and given in this tap, on a card with an owner or none").
 */
describe("a 3.x card with a PIN and no owner", () => {
  const holder = (over: Partial<CashuCardState> = {}) =>
    card({
      major: 3,
      minor: 2,
      version: "3.2",
      hasOwner: false,
      ownerKeySource: undefined,
      pinState: "set",
      ...over,
    })
  const opts = { usdEnabled: true }

  it("can top up: today only the screen's owner check stood in the way", () => {
    expect(topUpEligibility(holder(), opts)).toEqual({ ok: false, reason: "not-set-up" })
    expect(holder3xEligibility(holder(), opts)).toEqual({ ok: true, unit: "sat" })
  })

  it("a card with no owner that this phone was setting up with an owner takes no top-up", () => {
    expect(holder3xEligibility(holder(), { ...opts, ownerSetupHere: true })).toEqual({
      ok: false,
      reason: "not-set-up",
    })
    // An owned card is not held back by it.
    expect(
      holder3xEligibility(holder({ hasOwner: true }), { ...opts, ownerSetupHere: true })
        .ok,
    ).toBe(true)
  })

  it("a card set up here with its PIN alone and reset since: refused, said plainly", () => {
    expect(
      holder3xCheckFailure(new TopUpError("set-up-elsewhere", "reset since"), LL, true),
    ).toEqual({ message: LL.FlashcardV2.pinOnlySetUpElsewhere(), final: true })
  })

  it("an owned 3.x card is as before", () => {
    expect(holder3xEligibility(holder({ hasOwner: true }), opts)).toEqual({
      ok: true,
      unit: "sat",
    })
  })

  it("a card with no owner and no PIN is not set up, and takes nothing", () => {
    expect(holder3xEligibility(holder({ pinState: "unset" }), opts)).toEqual({
      ok: false,
      reason: "not-set-up",
    })
  })

  it("a wrong PIN says the next try waits, never tries left: such a card never blocks", () => {
    const wrong = new CardError(0x63c3, "VERIFY_PIN")
    expect(holder3xCheckFailure(wrong, LL, true)).toEqual({
      message: LL.FlashcardV2.pinOnlyWrongPin(),
      final: false,
    })
    expect(holder3xLoadFailure(wrong, LL, true)).toEqual({
      message: LL.FlashcardV2.pinOnlyWrongPin(),
      askPin: true,
    })
    // An owned card keeps its tries-left wording.
    expect(holder3xCheckFailure(wrong, LL)).toEqual({
      message: LL.FlashcardV2.holder3xWrongPin({ tries: 3 }),
      final: false,
    })
  })
})

describe("topUpEligibility", () => {
  const holding = (unit: "sat" | "usd") =>
    card({ balance: 500, unitTotals: { byUnit: [{ unit, amount: 500 }], unknown: 0 } })
  const usdOn = { usdEnabled: true }
  const usdOff = { usdEnabled: false }

  it("lets an empty card choose its unit and a one-unit card top up in that unit", () => {
    expect(topUpEligibility(card(), usdOn)).toEqual({ ok: true, unit: "choose" })
    expect(topUpEligibility(holding("usd"), usdOn)).toEqual({ ok: true, unit: "usd" })
    expect(topUpEligibility(card(), { ...usdOn, unfinishedUnits: ["usd"] })).toEqual({
      ok: true,
      unit: "usd",
      committed: true,
    })
  })

  it("with the USD flag off, a card set to USD takes no new top-up, by its value or by an unfinished top-up", () => {
    expect(topUpEligibility(holding("usd"), usdOff)).toEqual({
      ok: false,
      reason: "usd-off",
    })
    expect(topUpEligibility(card(), { ...usdOff, unfinishedUnits: ["usd"] })).toEqual({
      ok: false,
      reason: "usd-off-unfinished",
    })
    // Sats are untouched, and an empty card still chooses (the screen offers sats only).
    expect(topUpEligibility(holding("sat"), usdOff)).toEqual({ ok: true, unit: "sat" })
    expect(topUpEligibility(card(), usdOff)).toEqual({ ok: true, unit: "choose" })
  })

  it("refuses a blocked PIN, an unreadable PIN state, a mixed card and a card whose unit is not known yet", () => {
    expect(topUpEligibility(card({ pinState: "blocked" }), usdOn)).toMatchObject({
      reason: "blocked",
    })
    expect(topUpEligibility(card({ pinState: "unknown" }), usdOn)).toMatchObject({
      reason: "pin-unknown",
    })
    expect(
      topUpEligibility(
        card({
          balance: 900,
          unitTotals: {
            byUnit: [
              { unit: "sat", amount: 500 },
              { unit: "usd", amount: 400 },
            ],
            unknown: 0,
          },
        }),
        usdOn,
      ),
    ).toMatchObject({ reason: "mixed" })
    expect(
      topUpEligibility(
        card({
          balance: 900,
          unitTotals: { byUnit: [{ unit: "sat", amount: 500 }], unknown: 400 },
        }),
        usdOn,
      ),
    ).toMatchObject({ reason: "mixed" })
    expect(
      topUpEligibility(card({ balance: 900, unitTotals: undefined }), usdOn),
    ).toMatchObject({
      reason: "unit-unknown",
    })
  })
})

describe("Ask Flash card top-up handoff", () => {
  it("opens with an Ask Flash amount ready to review", async () => {
    mockUsdEnabled = true
    mockParams = {
      suggestedAmount: { amount: 2000, currency: "USD", currencyCode: "USD" },
    }
    await renderSettled()
    // On the card's face, ready to quote as it is.
    await go()
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ amount: 2000, unit: "usd" })
  })
})

describe("a 3.x eCash Card top-up", () => {
  const LOAD_KEY = "03" + "cd".repeat(32)
  /** What the check tap read under the PIN. */
  const CHECK = {
    loadKey: LOAD_KEY,
    dailyLimit: 0,
    loadsLeft: 30,
    empty: 32,
    keysKnown: true,
  }
  const record3 = (over: Partial<TopUpRecord> = {}) =>
    record({ generation: 3, loadKey: LOAD_KEY, ...over })
  /** The amount and the PIN on one screen, then "Top up": the check hold, then the quote. */
  const submitPin = async (digits = "1234") => {
    enterAmount()
    typePin(digits)
    await go()
  }

  beforeEach(() => {
    mockCheckCard3.mockResolvedValue(CHECK)
    mockPrepare.mockResolvedValue(record3())
    mockPay.mockResolvedValue({
      record: record3({ state: "paid" }),
      result: { status: "paid" },
    })
    mockMint.mockResolvedValue({ record: record3({ state: "minted" }), status: "minted" })
    mockLoad.mockResolvedValue({
      record: record3({ state: "loaded" }),
      reclaim: NO_RECLAIM,
    })
  })
  // clearAllMocks keeps implementations: none of these may reach another test.
  afterEach(() => {
    ;[mockCheckCard3, mockPrepare, mockPay, mockMint, mockLoad, mockStoreGet].forEach(
      (m) => m.mockReset(),
    )
  })

  it("a 2.x card's top-up is quoted without holder3x", async () => {
    mockCard = card()
    await renderSettled()
    enterAmount()
    await go()
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(mockPrepare.mock.calls[0][1]).not.toHaveProperty("holder3x")
    expect(mockCheckCard3).not.toHaveBeenCalled()
  })
  ;([1, 2] as const).forEach((minor) => {
    const holder = (over: Partial<CashuCardState> = {}) =>
      card({
        major: 3,
        minor,
        version: `3.${minor}`,
        hasOwner: true,
        pinState: "set",
        // The owner's own phone: a 3.x top-up asks for the PIN there too.
        ownerKeySource: "seed",
        ...over,
      })

    describe(`on a 3.${minor} card`, () => {
      it("asks for the PIN with the amount, also on the owner's phone: no PIN, no check and no quote", async () => {
        mockCard = holder()
        await renderSettled()
        expect(screen.getByTestId("topup-pin-entry")).toBeTruthy()
        expect(screen.getByTestId("topup-stage-amount")).toBeTruthy()
        enterAmount()
        await go()
        expect(mockCheckCard3).not.toHaveBeenCalled()
        expect(mockPrepare).not.toHaveBeenCalled()
      })

      it("a wrong PIN says the tries left, and nothing is quoted or loaded", async () => {
        mockCard = holder()
        mockCheckCard3.mockRejectedValueOnce(new CardError(0x63c2, "VERIFY_PIN"))
        await renderSettled()
        await submitPin()
        expect(errorText()).toBe(LL.FlashcardV2.holder3xWrongPin({ tries: 2 }))
        expect(errorText()).toBe("Wrong PIN. 2 tries left.")
        expect(screen.getByTestId("topup-pin-entry")).toBeTruthy()
        expect(mockPrepare).not.toHaveBeenCalled()
        expect(mockLoad).not.toHaveBeenCalled()
      })

      it("a blocked PIN ends the top-up", async () => {
        mockCard = holder()
        mockCheckCard3.mockRejectedValueOnce(new CardError(0x6983, "VERIFY_PIN"))
        await renderSettled()
        await submitPin()
        expect(screen.getByTestId("topup-refused").props.children).toBe(
          "This eCash Card's PIN is blocked.",
        )
        expect(mockLoad).not.toHaveBeenCalled()
      })

      it("says to keep holding the card while it asks", async () => {
        mockCard = holder({ hasOwner: true })
        mockCheckCard3.mockImplementationOnce(() => {
          mockOnWait?.()
          return new Promise<never>(jest.fn())
        })
        await renderSettled()
        enterAmount()
        typePin("1234")
        // The tap never ends here: the card keeps asking.
        await go()
        await waitFor(() =>
          expect(screen.getByTestId("topup-hold-line").props.children).toBe(
            LL.FlashcardV2.cardKeepHolding(),
          ),
        )
      })

      it("a card this phone set up with its PIN alone is checked against the load key kept then", async () => {
        mockCard = holder({ hasOwner: false, ownerKeySource: undefined })
        mockSetups = {
          [mockCard.pubkey]: {
            v: 1,
            intent: { cardPubkey: mockCard.pubkey, pinOnly: true },
            progress: {},
            status: "set-up",
            updatedAt: 1,
            loadKey: LOAD_KEY,
          },
        }
        try {
          await renderSettled()
          await submitPin("1234")
          expect(mockCheckCard3).toHaveBeenCalledWith(mockCard, "1234", LOAD_KEY)
        } finally {
          mockSetups = {}
        }
      })

      it("a card unknown here, while this phone set up another card with its PIN alone: a plain notice before the PIN", async () => {
        mockCard = holder({ hasOwner: false, ownerKeySource: undefined })
        const other = "03" + "cd".repeat(32)
        mockSetups = {
          [other]: {
            v: 1,
            intent: { cardPubkey: other, pinOnly: true },
            progress: {},
            status: "set-up",
            updatedAt: 1,
            loadKey: LOAD_KEY,
          },
        }
        try {
          await renderSettled()
          expect(screen.getByTestId("topup-other-card-notice").props.children).toBe(
            LL.FlashcardV2.topUpOtherCardNotice(),
          )
          expect(screen.getByTestId("topup-go")).toBeTruthy()
          await submitPin("1234")
          expect(mockCheckCard3).toHaveBeenCalled()
        } finally {
          mockSetups = {}
        }
      })

      it("no notice when this phone set up no other card", async () => {
        mockCard = holder({ hasOwner: false, ownerKeySource: undefined })
        mockSetups = {}
        try {
          await renderSettled()
          expect(screen.queryByTestId("topup-other-card-notice")).toBeNull()
        } finally {
          mockSetups = {}
        }
      })

      it("no notice for the card this phone set up itself", async () => {
        mockCard = holder({ hasOwner: false, ownerKeySource: undefined })
        mockSetups = {
          [mockCard.pubkey]: {
            v: 1,
            intent: { cardPubkey: mockCard.pubkey, pinOnly: true },
            progress: {},
            status: "set-up",
            updatedAt: 1,
            loadKey: LOAD_KEY,
          },
        }
        try {
          await renderSettled()
          expect(screen.queryByTestId("topup-other-card-notice")).toBeNull()
        } finally {
          mockSetups = {}
        }
      })

      it("an owner's set-up cut short on this phone: refused before any PIN or quote", async () => {
        mockCard = holder({ hasOwner: false, ownerKeySource: undefined })
        mockSetups = {
          [mockCard.pubkey]: {
            v: 1,
            intent: { cardPubkey: mockCard.pubkey },
            progress: {},
            status: "started",
            updatedAt: 1,
          },
        }
        try {
          await renderSettled()
          expect(screen.getByTestId("topup-refused").props.children).toBe(
            LL.FlashcardV2.topUpCantNotSetUp(),
          )
          expect(screen.queryByTestId("topup-pin-submit")).toBeNull()
          expect(mockCheckCard3).not.toHaveBeenCalled()
          expect(mockPrepare).not.toHaveBeenCalled()
        } finally {
          mockSetups = {}
        }
      })

      it("PIN, amount, pay and the load tap under the same PIN reach loaded", async () => {
        mockCard = holder()
        await renderSettled()
        await submitPin("1234")
        expect(mockCheckCard3).toHaveBeenCalledWith(mockCard, "1234", undefined)
        expect(mockPrepare).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            amount: 1000,
            unit: "sat",
            holder3x: { loadKey: LOAD_KEY, dailyLimit: 0, loadsLeft: 30 },
            card: expect.objectContaining({ empty: 32 }),
          }),
        )
        // The PIN was proved before the quote: it is not asked again.
        expect(mockCheckCard3).toHaveBeenCalledTimes(1)
        await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
        await loadRuns()
        expect(mockLoad).toHaveBeenCalledTimes(1)
        expect(mockLoad).toHaveBeenCalledWith(
          expect.objectContaining({ generation: 3, state: "minted" }),
          mockCard,
          "1234",
        )
        expect(screen.getByTestId("topup-done")).toBeTruthy()
      })

      it("a check read from card A is never used for card B", async () => {
        mockCard = holder()
        // The quote is refused: the PIN and card A's check are kept.
        mockPrepare.mockRejectedValueOnce(new TopUpError("limit", "over the day's limit"))
        await renderSettled()
        await submitPin()
        expect(mockPrepare).toHaveBeenCalledTimes(1)
        // Another card is on screen now: its pubkey is not the check's.
        mockCard = holder({ pubkey: "02" + "ef".repeat(32) })
        fireEvent.press(screen.getByTestId("topup-chip-5"))
        await go()
        expect(mockPrepare).toHaveBeenCalledTimes(1)
        expect(mockCheckCard3).toHaveBeenCalledTimes(1)
        expect(screen.getByTestId("topup-pin-entry")).toBeTruthy()
        expect(screen.queryByTestId("topup-pay")).toBeNull()
      })

      it("a check tap that fails quotes nothing", async () => {
        mockCard = holder()
        mockCheckCard3.mockRejectedValueOnce(new TopUpError("mint-unreachable", "down"))
        await renderSettled()
        await submitPin()
        expect(errorText()).toBe(
          "Can't reach the eCash Card's mint. Your money is safe. Try again soon.",
        )
        expect(screen.queryByTestId("amount-input")).toBeNull()
        expect(mockPrepare).not.toHaveBeenCalled()
      })

      it("a top-up over the day's limit is refused before anything is paid", async () => {
        mockCard = holder()
        mockPrepare.mockRejectedValueOnce(new TopUpError("limit", "over the day's limit"))
        await renderSettled()
        await submitPin()
        expect(errorText()).toBe(LL.FlashcardV2.holder3xDayLimit())
        expect(mockPay).not.toHaveBeenCalled()
      })

      describe("an unfinished top-up", () => {
        beforeEach(() => {
          mockParams = { topUpId: "t3" }
          mockStoreGet.mockResolvedValue(record3({ id: "t3", state: "minted" }))
        })

        it("asks for the PIN, then finishes on the same card", async () => {
          mockCard = holder()
          await renderSettled()
          await waitFor(() => expect(screen.getByTestId("topup-pin-entry")).toBeTruthy())
          await submitPin("4321")
          expect(mockCheckCard3).not.toHaveBeenCalled()
          expect(mockLoad).toHaveBeenCalledWith(
            expect.objectContaining({ id: "t3", cardPubkey: PUBKEY }),
            expect.objectContaining({ pubkey: PUBKEY }),
            "4321",
          )
          expect(screen.getByTestId("topup-done")).toBeTruthy()
        })

        it("a different card says so, and the top-up waits for its own card", async () => {
          mockCard = holder()
          mockLoad.mockRejectedValueOnce(new WrongCardError("02" + "ef".repeat(32)))
          await renderSettled()
          await waitFor(() => expect(screen.getByTestId("topup-pin-entry")).toBeTruthy())
          await submitPin()
          expect(errorText()).toBe(
            "This is a different eCash Card. The money is already made for the card you started with. Hold that card to the phone.",
          )
          expect(screen.getByTestId("topup-hold-retry")).toBeTruthy()
          expect(mockCancel).not.toHaveBeenCalled()
        })

        it("a wrong PIN at the load tap asks for it again with the tries left", async () => {
          mockCard = holder()
          mockLoad.mockRejectedValueOnce(new CardError(0x63c1, "VERIFY_PIN"))
          await renderSettled()
          await waitFor(() => expect(screen.getByTestId("topup-pin-entry")).toBeTruthy())
          await submitPin()
          expect(errorText()).toBe(LL.FlashcardV2.holder3xWrongPin({ tries: 1 }))
          expect(screen.getByTestId("topup-pin-entry")).toBeTruthy()
        })

        it("a card reset since the top-up began sends the person to Support", async () => {
          mockCard = holder()
          mockLoad.mockRejectedValueOnce(new TopUpError("load-key-changed", "reset"))
          await renderSettled()
          await waitFor(() => expect(screen.getByTestId("topup-pin-entry")).toBeTruthy())
          await submitPin()
          expect(screen.getByTestId("topup-refused").props.children).toBe(
            "This eCash Card's key changed after the top-up was paid, so it can't go on this card. Keep this phone and contact Flash Support. Keep this app on your phone until Flash can return it.",
          )
          expect(mockCancel).not.toHaveBeenCalled()
        })
      })
    })
  })
})

describe("FlashcardV2TopUpScreen", () => {
  it("refuses a blocked card before any amount is asked for", async () => {
    mockCard = card({ pinState: "blocked" })
    await renderSettled()
    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.topUpCantBlocked(),
    )
    expect(screen.queryByTestId("amount-input")).toBeNull()
  })

  it("hides USD while the flag is off", async () => {
    await renderSettled()
    expect(screen.queryByTestId("topup-unit-usd")).toBeNull()
  })

  it("with the flag off, a card holding USD takes no new top-up, and says why", async () => {
    mockCard = card({
      balance: 500,
      unspent: 1,
      empty: 31,
      unitTotals: { byUnit: [{ unit: "usd", amount: 500 }], unknown: 0 },
    })
    await renderSettled()
    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.topUpCantUsd(),
    )
    expect(screen.queryByTestId("amount-input")).toBeNull()
  })

  it("with the flag off, an empty card with an unfinished USD top-up takes no new one, and says to finish that one", async () => {
    mockStoreList.mockResolvedValue([
      record({ unit: "usd", payment: { ...record().payment, dispatched: true } }),
    ])
    renderScreen()

    await waitFor(() =>
      expect(screen.getByTestId("topup-refused").props.children).toBe(
        LL.FlashcardV2.topUpCantUsdUnfinished(),
      ),
    )
    expect(screen.queryByTestId("amount-input")).toBeNull()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("with the flag off, an unfinished USD top-up is still finished", async () => {
    mockParams = { topUpId: "topup-1" }
    mockCard = card({
      balance: 500,
      unspent: 1,
      empty: 31,
      unitTotals: { byUnit: [{ unit: "usd", amount: 500 }], unknown: 0 },
    })
    mockStoreGet.mockResolvedValue(record({ unit: "usd", state: "minted" }))
    renderScreen()

    await loadRuns()
    expect(mockLoad).toHaveBeenCalledWith(
      expect.objectContaining({ unit: "usd", state: "minted" }),
      mockCard,
      undefined,
    )
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("with the flag on, an empty card can take USD", async () => {
    mockUsdEnabled = true
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-unit-usd"))
    expect(screen.getByTestId("topup-unit-usd").props.accessibilityState).toEqual({
      selected: true,
    })
  })

  it("a card holding sats says top-ups add sats, even with the flag on", async () => {
    mockUsdEnabled = true
    mockCard = card({
      balance: 500,
      unspent: 1,
      empty: 31,
      unitTotals: { byUnit: [{ unit: "sat", amount: 500 }], unknown: 0 },
    })
    await renderSettled()
    expect(screen.queryByTestId("topup-unit-usd")).toBeNull()
    expect(screen.getByTestId("topup-unit-fixed").props.children).toBe(
      LL.FlashcardV2.topUpUnitFixed({ unit: LL.FlashcardV2.topUpUnitSat() }),
    )
  })

  it("will not continue with more slots than the card has empty: spent slots the mint has not settled are not room", async () => {
    mockCard = card({ empty: 5, spent: 20, spentSlots: spentSlots(20) })
    // One of the twenty is still owed at the mint: none can be freed.
    mockReclaimPlanFor.mockResolvedValue({ reclaimable: 0, settling: 1 })
    mockEntered = 1000 // six slots
    await renderSettled()
    expect(mockReclaimPlanFor).toHaveBeenCalledWith(mockCard)
    enterAmount()
    expect(screen.getByTestId("topup-amount-problem-no-room").props.children).toBe(
      LL.FlashcardV2.topUpNoRoom({ needed: 6, free: 5 }),
    )
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("counts the slots an unfinished top-up of this card will take as taken", async () => {
    mockCard = card({ empty: 12 })
    mockStoreList.mockResolvedValue([
      record({ id: "other", state: "minted", outputs: outputs(10) }),
      // Another card's, and a quote never sent: neither holds this card.
      record({
        id: "b",
        cardPubkey: "03" + "cd".repeat(32),
        state: "minted",
        outputs: outputs(10),
      }),
      record({ id: "c", outputs: outputs(10) }),
    ])
    renderScreen()

    await waitFor(() =>
      expect(screen.getByTestId("topup-slots-reserved").props.children).toBe(
        LL.FlashcardV2.topUpSlotsReserved({ reserved: 10 }),
      ),
    )
    enterAmount()
    expect(screen.getByTestId("topup-amount-problem-no-room").props.children).toBe(
      LL.FlashcardV2.topUpNoRoom({ needed: 6, free: 2 }),
    )
  })

  it("a card holding sats with an unfinished USD top-up takes no top-up at all", async () => {
    mockUsdEnabled = true
    mockCard = card({
      balance: 500,
      unspent: 1,
      empty: 31,
      unitTotals: { byUnit: [{ unit: "sat", amount: 500 }], unknown: 0 },
    })
    mockStoreList.mockResolvedValue([record({ unit: "usd", state: "minted" })])
    renderScreen()

    await waitFor(() =>
      expect(screen.getByTestId("topup-refused").props.children).toBe(
        LL.FlashcardV2.topUpCantUnfinishedUnit(),
      ),
    )
    expect(screen.queryByTestId("amount-input")).toBeNull()
  })

  it("an empty card with an unfinished USD top-up tops up in USD only, and says why", async () => {
    mockUsdEnabled = true
    mockStoreList.mockResolvedValue([
      record({ unit: "usd", payment: { ...record().payment, dispatched: true } }),
    ])
    renderScreen()

    await waitFor(() =>
      expect(screen.getByTestId("topup-unit-fixed").props.children).toBe(
        LL.FlashcardV2.topUpUnitCommitted({ unit: LL.FlashcardV2.topUpUnitUsd() }),
      ),
    )
    expect(screen.queryByTestId("topup-unit-sat")).toBeNull()
    enterAmount()
    await go()
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        unit: "usd",
        card: { hasOwner: true, major: 2, empty: 32, reclaimable: 0, unit: undefined },
      }),
    )
  })

  it("hands the engine the card's pieces as last read, so the top-up fills their gaps (ENG-700)", async () => {
    mockCard = card({
      unspent: 4,
      empty: 28,
      balance: 60,
      keysets: [{ keysetId: "00ab", amount: 60 }],
      unitTotals: { byUnit: [{ unit: "sat", amount: 60 }], unknown: 0 },
      pieces: [32, 16, 8, 4],
    })
    await renderSettled()
    enterAmount()
    await go()
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        unit: "sat",
        card: expect.objectContaining({ empty: 28, pieces: [32, 16, 8, 4], unit: "sat" }),
      }),
    )
  })

  it("a top-up the mint could not prepare says nothing was paid, and stays on the amount", async () => {
    await renderSettled()
    enterAmount()
    mockPrepare.mockRejectedValueOnce(new Error("Network request failed"))
    await go()
    expect(errorText()).toBe(LL.FlashcardV2.topUpPrepareFailed())

    mockPrepare.mockRejectedValueOnce(new TopUpError("quote", "wrong quote"))
    await go()
    expect(errorText()).toBe(LL.FlashcardV2.topUpPrepareFailed())

    mockPrepare.mockRejectedValueOnce(new TopUpError("unit", "usd pending"))
    await go()
    expect(errorText()).toBe(LL.FlashcardV2.topUpCantUnfinishedUnit())
    expect(screen.getByTestId("topup-stage-amount")).toBeTruthy()
    expect(screen.getByTestId("topup-go")).toBeTruthy()
  })

  it("will not continue past the mint's limit for a single top-up", async () => {
    // Past four whole digits: the keys cannot type it, a suggested amount can.
    mockParams = {
      suggestedAmount: { amount: 1_000_001, currency: "BTC", currencyCode: "BTC" },
    }
    await renderSettled()
    expect(screen.getByTestId("topup-amount-problem-too-much").props.children).toBe(
      LL.FlashcardV2.topUpTooMuch({ max: "1,000,000 sats" }),
    )
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("will not continue past the Cash wallet's balance", async () => {
    mockEntered = 60_000
    await renderSettled()
    enterAmount()
    expect(screen.getByTestId("topup-amount-problem-over-balance").props.children).toBe(
      LL.FlashcardV2.topUpMoreThanBalance(),
    )
  })

  it("no PIN: amount, confirm, pay, load, done, and says anyone holding the card can spend it", async () => {
    await renderSettled()
    expect(screen.getByTestId("topup-no-pin")).toBeTruthy()
    enterAmount()
    expect(screen.getByTestId("topup-slots").props.children).toBe(
      LL.FlashcardV2.topUpSlots({ needed: 6, free: 32 }),
    )

    await go()
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        cardPubkey: PUBKEY,
        unit: "sat",
        amount: 1000,
        walletId: "cash",
      }),
    )
    expect(mockCheckPin).not.toHaveBeenCalled()
    expect(confirmAmount()).toBe("1,000 sats")
    expect(screen.getByTestId("topup-confirm-fee").props.children).toBe(
      LL.FlashcardV2.topUpConfirmNoFee(),
    )

    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(mockPay).toHaveBeenCalledWith(expect.anything(), "topup-1")
    await loadRuns()
    expect(mockLoad).toHaveBeenCalledWith(
      expect.objectContaining({ id: "topup-1" }),
      mockCard,
      undefined,
    )
    expect(screen.getByTestId("topup-done").props.children).toBe(
      LL.FlashcardV2.topUpLoaded({ amount: "1,000 sats" }),
    )
  })

  it("PIN set: the PIN is checked with a tap before anything is paid, then reused for the load", async () => {
    mockCard = card({ pinState: "set" })
    await renderSettled()
    enterAmount()
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()

    typePin("1234")
    await go()
    expect(mockCheckPin).toHaveBeenCalledWith(
      expect.objectContaining({ pubkey: PUBKEY }),
      "1234",
    )
    expect(mockPrepare).toHaveBeenCalled()

    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()
    expect(mockLoad).toHaveBeenCalledWith(expect.anything(), mockCard, "1234")
  })

  it("a wrong PIN at the check costs no payment and says how many tries are left", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockRejectedValueOnce(new CardError(0x63c2, "VERIFY_PIN"))
    await renderSettled()
    enterAmount()
    await go()
    typePin("1111")
    await go()

    expect(errorText()).toBe(LL.FlashcardV2.wrongPin({ tries: 2 }))
    expect(mockPrepare).not.toHaveBeenCalled()
    expect(mockPay).not.toHaveBeenCalled()
  })

  it("the last wrong try ends the top-up before anything is paid", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockRejectedValueOnce(new CardError(0x6983, "VERIFY_PIN"))
    await renderSettled()
    enterAmount()
    await go()
    typePin("1111")
    await go()

    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.cardNowBlocked(),
    )
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("a cancelled PIN tap is no error", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockRejectedValueOnce(new NfcError.UserCancel())
    await renderSettled()
    enterAmount()
    await go()
    typePin("1234")
    await go()
    expect(screen.queryByTestId("topup-error")).toBeNull()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("a failed payment stays on confirm with nothing left the wallet; an unknown one says to check history and retries", async () => {
    await renderSettled()
    enterAmount()
    await go()

    mockPay.mockResolvedValueOnce({ record: record(), result: { status: "failed" } })
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentFailed())

    const dispatched = record({ payment: { ...record().payment, dispatched: true } })
    mockPay.mockResolvedValueOnce({ record: dispatched, result: { status: "unknown" } })
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentUnknown())
    // A dispatched payment is retried, never cancelled from here.
    expect(screen.getByText(LL.FlashcardV2.topUpRetry())).toBeTruthy()
    expect(screen.queryByText(LL.FlashcardV2.topUpCancel())).toBeNull()
  })

  it("leaving at confirm before paying drops the quote", async () => {
    await renderSettled()
    enterAmount()
    await go()
    mockCancel.mockResolvedValue(undefined)

    act(() => beforeRemove?.())
    expect(mockCancel).toHaveBeenCalledWith(expect.anything(), "topup-1")
  })

  it("leaving after the payment was dispatched keeps the top-up, whose payment may still land", async () => {
    await renderSettled()
    enterAmount()
    await go()
    const dispatched = record({ payment: { ...record().payment, dispatched: true } })
    mockPay.mockResolvedValueOnce({ record: dispatched, result: { status: "unknown" } })
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))

    act(() => beforeRemove?.())
    expect(mockCancel).not.toHaveBeenCalled()
  })

  it("a payment the mint has not seen yet is left for later, with a way out", async () => {
    // Only the screen's 1.5 s poll waits run at once; every other timer is real.
    const realSetTimeout = global.setTimeout
    const timeouts = jest.spyOn(global, "setTimeout").mockImplementation(((
      callback: () => void,
      ms?: number,
    ) => {
      if (ms === 1500) {
        callback()
        return 0
      }
      return realSetTimeout(callback, ms)
    }) as typeof setTimeout)
    try {
      mockMint.mockResolvedValue({ record: record({ state: "paid" }), status: "waiting" })
      await renderSettled()
      enterAmount()
      await go()
      await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))

      await waitFor(() =>
        expect(screen.getByTestId("topup-working").props.children).toBe(
          LL.FlashcardV2.topUpWaiting(),
        ),
      )
      expect(mockMint).toHaveBeenCalledTimes(10)
      expect(mockLoad).not.toHaveBeenCalled()
      // The app keeps asking the mint once this screen stops.
      expect(mockNudge).toHaveBeenCalled()
      press(LL.FlashcardV2.topUpDone())
      expect(mockGoBack).toHaveBeenCalled()
    } finally {
      timeouts.mockRestore()
    }
  })

  it("a mint answer that fails verification loads nothing and says to contact support", async () => {
    mockMint.mockRejectedValueOnce(new TopUpError("dleq", "bad"))
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))

    await waitFor(() =>
      expect(screen.getByTestId("topup-working").props.children).toBe(
        LL.FlashcardV2.topUpMintRefused(),
      ),
    )
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it("a card with no room at the load says so and keeps the top-up to finish later", async () => {
    mockLoad.mockRejectedValueOnce(new TopUpError("slots", "no room"))
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()

    expect(errorText()).toBe(LL.FlashcardV2.topUpNoRoomOnCard())
    expect(mockCancel).not.toHaveBeenCalled()
  })

  it("a resumed load the mint cannot be asked about says so, and never sends the user tapping for a card", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ state: "minted", loadStarted: true }))
    // The hook asks the mint (NUT-07) before the tap: offline, it never taps.
    mockLoad.mockRejectedValueOnce(
      new TopUpError("mint-unreachable", "Network request failed"),
    )
    renderScreen()
    await loadRuns()

    expect(errorText()).toBe(LL.FlashcardV2.topUpMintUnreachable())
    expect(errorText()).not.toBe(LL.FlashcardV2.cardNotFound())
    // Still on the load, to try again.
    expect(screen.getByTestId("topup-hold-retry")).toBeTruthy()
  })

  it("any other refusal of the load by the engine is not read as no card found either", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ state: "minted", loadStarted: true }))
    mockLoad.mockRejectedValueOnce(
      new TopUpError("state", "the mint's word on a proof is missing"),
    )
    renderScreen()
    await loadRuns()
    expect(errorText()).toBe(LL.FlashcardV2.topUpFailed())

    mockLoad.mockRejectedValueOnce(new TopUpError("not-found", "gone"))
    await loadTap()
    expect(errorText()).toBe(LL.FlashcardV2.topUpGone())
  })

  it("a top-up gone from this phone while the mint is asked says so, and not that it is saved", async () => {
    mockMint.mockRejectedValueOnce(
      new TopUpError("not-found", "top-up topup-1 is not saved"),
    )
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))

    await waitFor(() =>
      expect(screen.getByTestId("topup-working").props.children).toBe(
        LL.FlashcardV2.topUpGone(),
      ),
    )
  })

  it("resumes a minted top-up at the load; a PIN card asks the PIN first and loads in the same tap", async () => {
    mockParams = { topUpId: "topup-1" }
    mockCard = card({ pinState: "set" })
    mockStoreGet.mockResolvedValue(record({ state: "minted" }))
    renderScreen()

    await waitFor(() => expect(screen.getByTestId("topup-pin-entry")).toBeTruthy())
    expect(screen.getByTestId("topup-tap")).toBeTruthy()
    expect(mockLoad).not.toHaveBeenCalled()
    typePin("2468")
    await go()
    expect(mockCheckPin).not.toHaveBeenCalled()
    expect(mockLoad).toHaveBeenCalledWith(
      expect.objectContaining({ state: "minted" }),
      mockCard,
      "2468",
    )
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("resumes a dispatched quote at confirm, saying the payment could not be confirmed", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(
      record({ payment: { ...record().payment, dispatched: true } }),
    )
    renderScreen()

    await waitFor(() => expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy())
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentUnknown())
    expect(mockPay).not.toHaveBeenCalled()
  })

  it("an unknown payment wakes the app's watch on the mint; a refused one does not", async () => {
    await renderSettled()
    enterAmount()
    await go()

    mockPay.mockResolvedValueOnce({ record: record(), result: { status: "failed" } })
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(mockNudge).not.toHaveBeenCalled()

    const dispatched = record({
      payment: { ...record().payment, dispatched: true, everDispatched: true },
    })
    mockPay.mockResolvedValueOnce({ record: dispatched, result: { status: "unknown" } })
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(mockNudge).toHaveBeenCalledTimes(1)
  })

  it("leaving after a refused payment keeps the top-up: only the mint can let it go", async () => {
    await renderSettled()
    enterAmount()
    await go()
    const refused = record({
      payment: { ...record().payment, dispatched: false, everDispatched: true },
    })
    mockPay.mockResolvedValueOnce({ record: refused, result: { status: "failed" } })
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentFailed())
    // Leaving is the close button; it lets nothing go.
    expect(screen.getByTestId("topup-cancel")).toBeTruthy()

    act(() => beforeRemove?.())
    expect(mockCancel).not.toHaveBeenCalled()
  })

  it("leaving while the mint prepares the quote drops it once it arrives", async () => {
    let arrive: ((value: TopUpRecord) => void) | undefined
    mockPrepare.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          arrive = resolve
        }),
    )
    mockCancel.mockResolvedValue(undefined)
    await renderSettled()
    enterAmount()
    await go()

    act(() => beforeRemove?.())
    await act(async () => arrive?.(record()))

    expect(mockCancel).toHaveBeenCalledWith(expect.anything(), "topup-1")
    expect(mockFeeFor).not.toHaveBeenCalled()
  })

  it("a quote too close to its expiry to pay again is not paid: start a new top-up", async () => {
    await renderSettled()
    enterAmount()
    await go()
    mockPay.mockResolvedValueOnce({ record: record(), result: { status: "expired" } })
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))

    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.topUpInvoiceExpired(),
    )
    expect(mockMint).not.toHaveBeenCalled()
  })

  it("a pay that failed before anything was sent says nothing was paid; after, that it is unknown", async () => {
    await renderSettled()
    enterAmount()
    await go()

    mockPay.mockRejectedValueOnce(new Error("Network request failed"))
    mockStoreGet.mockResolvedValueOnce(record())
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPrepareFailed())

    mockPay.mockRejectedValueOnce(new Error("Keychain write failed"))
    mockStoreGet.mockResolvedValueOnce(
      record({
        payment: { ...record().payment, dispatched: true, everDispatched: true },
      }),
    )
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentUnknown())

    // An unreadable store says nothing either way: unknown.
    mockPay.mockRejectedValueOnce(new Error("Keychain write failed"))
    mockStoreGet.mockRejectedValueOnce(new Error("User interaction is not allowed"))
    await act(async () => press(LL.FlashcardV2.topUpRetry()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentUnknown())
  })

  it("a paid quote the mint no longer issues says so, and to contact support", async () => {
    mockMint.mockRejectedValueOnce(new TopUpError("expired", "quote expired"))
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))

    await waitFor(() =>
      expect(screen.getByTestId("topup-working").props.children).toBe(
        LL.FlashcardV2.topUpMintExpired(),
      ),
    )
  })

  it("a load the mint holds part of for now says so, and loads nothing more from here", async () => {
    mockLoad.mockResolvedValueOnce({
      record: record({ state: "minted", loadStarted: true }),
      reclaim: NO_RECLAIM,
    })
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()

    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.topUpHeld(),
    )
    expect(screen.queryByTestId("topup-done")).toBeNull()
  })
})

describe("FlashcardV2TopUpScreen: a card whose last payment is unsettled (ENG-820)", () => {
  it("a card whose last payment could not be settled first says so, and nothing is paid (ENG-820)", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockRejectedValueOnce(new RelayUnsettledError({ kind: "pending" }))
    await renderSettled()
    enterAmount()
    await go()
    typePin("1234")
    await go()

    expect(errorText()).toBe(LL.FlashcardV2.relayPending())
    expect(mockPrepare).not.toHaveBeenCalled()
    expect(mockPay).not.toHaveBeenCalled()
  })
})

describe("topUpEligibility, card protocol 2.0 (ENG-675)", () => {
  const usdOn = { usdEnabled: true }

  it("refuses a card with no owner: it takes no load until it is set up", () => {
    expect(topUpEligibility(card({ hasOwner: false }), usdOn)).toEqual({
      ok: false,
      reason: "not-set-up",
    })
  })

  it("lets this phone, the owner, top up a card whose PIN is blocked: its grant needs no PIN", () => {
    expect(
      topUpEligibility(card({ pinState: "blocked", ownerKeySource: "seed" }), usdOn),
    ).toEqual({ ok: true, unit: "choose" })
    expect(
      topUpEligibility(card({ pinState: "blocked", ownerKeySource: undefined }), usdOn),
    ).toEqual({ ok: false, reason: "blocked" })
  })
})

describe("FlashcardV2TopUpScreen, card protocol 2.0 (ENG-675)", () => {
  it("refuses a card that is not set up before any amount is asked for", async () => {
    mockCard = card({ hasOwner: false })
    await renderSettled()
    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.topUpCantNotSetUp(),
    )
    expect(screen.queryByTestId("amount-input")).toBeNull()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("on a card this phone owns, asks for no PIN: amount, confirm, pay, then the load tap opens with the owner's grant", async () => {
    mockCard = card({ pinState: "set", ownerKeySource: "seed" })
    await renderSettled()
    enterAmount()
    await go()
    // Straight to the quote: no PIN check before paying.
    expect(mockCheckPin).not.toHaveBeenCalled()
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ card: expect.objectContaining({ hasOwner: true }) }),
    )
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()
    expect(mockLoad).toHaveBeenCalledWith(expect.anything(), mockCard, undefined)
    await waitFor(() => expect(screen.getByTestId("topup-done")).toBeTruthy())
  })

  it("a card another phone owns, read by a phone with a seed, asks for the PIN before any quote: the read leaves no ownerKeySource when the card refuses the seed's key (flashcard-v2-owner-read.spec)", async () => {
    mockCard = card({ pinState: "set", hasOwner: true, ownerKeySource: undefined })
    await renderSettled()
    enterAmount()
    await go()
    // The PIN step, not the quote: a wrong PIN is found before anything is paid.
    expect(mockPrepare).not.toHaveBeenCalled()
    expect(mockPay).not.toHaveBeenCalled()
    typePin("1234")
    await go()
    expect(mockCheckPin).toHaveBeenCalledWith(
      expect.objectContaining({ pubkey: PUBKEY }),
      "1234",
    )
    expect(mockPrepare).toHaveBeenCalled()
  })

  it("a load the card refuses this phone's grant for asks for the PIN, then loads with it", async () => {
    mockCard = card({ pinState: "set", ownerKeySource: "seed" })
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ state: "minted" }))
    mockLoad
      .mockRejectedValueOnce(new TopUpError("not-owner", "the card wants its PIN"))
      .mockResolvedValueOnce({ record: record({ state: "loaded" }), reclaim: NO_RECLAIM })
    await renderSettled()
    await loadRuns()

    // Nothing was written; the PIN is asked for and sent in the next tap.
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.topUpNotOwner()))
    typePin("1234")
    await go()
    expect(mockLoad).toHaveBeenLastCalledWith(expect.anything(), mockCard, "1234")
    await waitFor(() => expect(screen.getByTestId("topup-done")).toBeTruthy())
  })

  it("a top-up made for the card's old software says it needs an update, and loads nothing", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ state: "minted", cardFormat: 0 }))
    mockLoad.mockRejectedValueOnce(new TopUpError("needs-update", "kept for a human"))
    await renderSettled()
    await loadRuns()
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.needsUpdateBody()))
  })
})

describe("FlashcardV2TopUpScreen: the development pay stub (ENG-634)", () => {
  type Dev = { __DEV__: boolean }
  const setDev = (value: boolean) => {
    ;(globalThis as unknown as Dev).__DEV__ = value
  }
  beforeEach(() => {
    setDev(true)
    setCardBridge({
      url: "http://localhost:9876",
      mintUrl: "http://localhost:3338",
      stubPay: true,
    })
    // A dev card: set up for the bridge's dev mint, where the screen quotes.
    mockCard = card({ record: cardRecord({ mint: "http://localhost:3338" }) })
  })
  afterEach(() => {
    setDev(true)
    setCardBridge(undefined)
  })

  it("lets an amount past the Cash balance through: the stub pays nothing", async () => {
    mockEntered = 60_000
    await renderSettled()
    enterAmount()
    expect(screen.queryByTestId(/^topup-amount-problem/)).toBeNull()
    await go()
    expect(mockPrepare).toHaveBeenCalled()
  })

  it("still refuses an amount the card has no room for", async () => {
    mockCard = card({ empty: 5 })
    mockEntered = 60_000
    await renderSettled()
    enterAmount()
    expect(screen.getByTestId("topup-amount-problem-no-room")).toBeTruthy()
    expect(screen.queryByTestId("topup-amount-problem-over-balance")).toBeNull()
  })

  it("checks the balance when the screen quotes the production mint: a stub set after it mounted is not its own", async () => {
    mockDepsMintUrl = "https://forge.flashapp.me"
    mockEntered = 60_000
    await renderSettled()
    enterAmount()
    expect(screen.getByTestId("topup-amount-problem-over-balance")).toBeTruthy()
  })

  it("a release build (__DEV__ false) checks the balance, whatever was set", async () => {
    setDev(false)
    // A release build's card: at forge (the dev mint is no card's mint there).
    mockCard = card()
    mockEntered = 60_000
    await renderSettled()
    enterAmount()
    expect(screen.getByTestId("topup-amount-problem-over-balance").props.children).toBe(
      LL.FlashcardV2.topUpMoreThanBalance(),
    )
  })
})

describe("FlashcardV2TopUpScreen: reclaiming spent slots (ENG-631)", () => {
  it("counts the spent slots the load tap will free as room: a card with no empty slot tops up once the mint has settled them all", async () => {
    mockCard = card({ empty: 0, spent: 32, spentSlots: spentSlots(32) })
    mockReclaimPlanFor.mockResolvedValue({ reclaimable: 32, settling: 0 })
    mockEntered = 1000 // six slots
    await renderSettled()
    enterAmount()

    expect(screen.queryByTestId(/^topup-amount-problem/)).toBeNull()
    expect(screen.getByTestId("topup-slots").props.children).toBe(
      LL.FlashcardV2.topUpSlotsReclaim({ needed: 6, free: 32, reclaim: 32 }),
    )
    await go()
    // The engine counts them too, as `reclaimable`, never as empty slots.
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        card: { hasOwner: true, major: 2, empty: 0, reclaimable: 32, unit: undefined },
      }),
    )
  })

  it("asks the mint about no spent slots on a card with none, or with a top-up to resume", async () => {
    await renderSettled()
    expect(mockReclaimPlanFor).not.toHaveBeenCalled()

    mockParams = { topUpId: "topup-1" }
    mockCard = card({ empty: 0, spent: 32, spentSlots: spentSlots(32) })
    mockStoreGet.mockResolvedValue(record({ state: "minted" }))
    renderScreen()
    await loadRuns()
    expect(mockReclaimPlanFor).not.toHaveBeenCalled()
  })

  it("a mint that cannot say which spent slots are settled leaves them out of the room", async () => {
    mockCard = card({ empty: 5, spent: 20, spentSlots: spentSlots(20) })
    mockReclaimPlanFor.mockRejectedValue(new Error("Network request failed"))
    mockEntered = 1000
    await renderSettled()
    enterAmount()
    expect(screen.getByTestId("topup-amount-problem-no-room").props.children).toBe(
      LL.FlashcardV2.topUpNoRoom({ needed: 6, free: 5 }),
    )
  })

  it("a card with no room whose spent slots are still settling says how many, and to try later", async () => {
    mockLoad.mockRejectedValueOnce(
      new TopUpError("slots", "no room", {
        reclaimable: 0,
        settling: 3,
        cleared: 0,
        spent: 3,
      }),
    )
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()

    expect(errorText()).toBe(
      `${LL.FlashcardV2.topUpNoRoomOnCard()} ${LL.FlashcardV2.topUpSlotsSettling({
        count: 3,
      })}`,
    )
    // Still on the load, to try again once they settle.
    expect(screen.getByTestId("topup-hold-retry")).toBeTruthy()
  })

  it("the done step says how many spent slots the load tap freed", async () => {
    mockLoad.mockResolvedValueOnce({
      record: record({ state: "loaded" }),
      reclaim: { reclaimable: 4, settling: 0, cleared: 4, spent: 4 },
    })
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()

    expect(screen.getByTestId("topup-done")).toBeTruthy()
    expect(screen.getByTestId("topup-reclaimed").props.children).toBe(
      LL.FlashcardV2.topUpReclaimed({ count: 4 }),
    )
    expect(screen.queryByTestId("topup-settling")).toBeNull()
  })

  it("the done step says how many spent slots are still settling when the load fit without them, and nothing when there were none", async () => {
    mockLoad.mockResolvedValueOnce({
      record: record({ state: "loaded" }),
      reclaim: { reclaimable: 0, settling: 2, cleared: 0, spent: 2 },
    })
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()

    const note = screen.getByTestId("topup-settling").props.children
    expect(note).toBe(LL.FlashcardV2.topUpSettlingNote({ count: 2 }))
    // The load went through: nothing to try again, unlike the `slots` refusal.
    expect(note).not.toContain("Try again")
    expect(screen.queryByTestId("topup-reclaimed")).toBeNull()

    // A card with nothing spent: the done step says only what was loaded.
    screen.unmount()
    await renderSettled()
    enterAmount()
    await go()
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await loadRuns()
    expect(screen.getByTestId("topup-done")).toBeTruthy()
    expect(screen.queryByTestId("topup-reclaimed")).toBeNull()
    expect(screen.queryByTestId("topup-settling")).toBeNull()
  })
})

// ENG-787: each card is topped up at its own mint; ENG-831: at any mint.
describe("FlashcardV2TopUpScreen: the card's own mint", () => {
  const MINIBITS = "https://mint.minibits.cash/Bitcoin"
  const MACADAMIA = "https://mint.macadamia.cash"
  const at = (mint: string, over: Partial<CashuCardState> = {}) =>
    card({ record: cardRecord({ mint }), ...over })
  const refusedText = () => screen.getByTestId("topup-refused").props.children

  describe("topUpEligibility", () => {
    const usdOff = { usdEnabled: false }

    it("refuses a card whose record mint this app cannot use", () => {
      ;["http://mint.example", "https://u@mint.example", "not a mint"].forEach((mint) =>
        expect(topUpEligibility(at(mint), usdOff)).toEqual({
          ok: false,
          reason: "mint-refused",
        }),
      )
    })

    it("takes a card at any mint this app can use: no fund list (ENG-831)", () => {
      ;[MINIBITS, MACADAMIA, "https://forge.flashapp.me"].forEach((mint) =>
        expect(topUpEligibility(at(mint), usdOff)).toEqual({ ok: true, unit: "choose" }),
      )
    })

    it("refuses while the card has an unfinished top-up or tidy at another mint", () => {
      expect(
        topUpEligibility(at(MINIBITS), {
          ...usdOff,
          otherMint: "https://forge.flashapp.me",
        }),
      ).toEqual({ ok: false, reason: "other-mint" })
      // The same mint, spelled another way, is not another.
      expect(
        topUpEligibility(at(MINIBITS), {
          ...usdOff,
          otherMint: `${MINIBITS}/`,
        }),
      ).toEqual({ ok: true, unit: "choose" })
    })
  })

  it("hands the top-up the card's own mint", async () => {
    mockCard = at(`${MINIBITS}/`)
    await renderSettled()
    expect(mockUseCardTopUp).toHaveBeenCalledWith(MINIBITS)
  })

  it("a Minibits card tops up at Minibits: no refusal, no forge call, and the till note on the confirm", async () => {
    mockDepsMintUrl = MINIBITS
    mockCard = at(MINIBITS)
    mockPrepare.mockResolvedValue(record({ mintUrl: MINIBITS }))
    await renderSettled()
    expect(screen.queryByTestId("topup-refused")).toBeNull()
    enterAmount()
    await go()

    expect(mockPrepare).toHaveBeenCalledWith(
      expect.objectContaining({ mint: { url: MINIBITS } }),
      expect.anything(),
    )
    expect(mockUseCardTopUp).not.toHaveBeenCalledWith("https://forge.flashapp.me")
    expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy()
    expect(screen.getByTestId("topup-till-note").props.children).toBe(
      LL.FlashcardV2.topUpTillNote({ mint: isolatedMintName(MINIBITS) }),
    )
    expect(screen.getByTestId("topup-till-note").props.children).toContain("Minibits")
  })

  it("a card whose mint can't be used says so, and asks no mint anything", async () => {
    mockCard = at("http://mint.example", { spent: 2, spentSlots: spentSlots(2) })
    await renderSettled()
    expect(refusedText()).toBe(LL.FlashcardV2.topUpCardMintInvalid())
    expect(mockReclaimPlanFor).not.toHaveBeenCalled()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("an unfinished top-up of this card at another mint holds a new one back", async () => {
    mockDepsMintUrl = MINIBITS
    mockCard = at(MINIBITS)
    mockStoreList.mockResolvedValue([record({ state: "paid" })])
    renderScreen()
    await waitFor(() =>
      expect(refusedText()).toBe(
        LL.FlashcardV2.topUpOtherMint({
          mint: isolatedMintName("https://forge.flashapp.me"),
        }),
      ),
    )
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("so does a tidy still owed at another mint", async () => {
    mockDepsMintUrl = MINIBITS
    mockCard = at(MINIBITS)
    mockTidiesList.mockResolvedValue([
      {
        kind: "tidy",
        id: "tidy-1",
        cardPubkey: PUBKEY,
        mintUrl: MACADAMIA,
        state: "signed",
      },
    ])
    renderScreen()
    await waitFor(() =>
      expect(refusedText()).toBe(
        LL.FlashcardV2.topUpOtherMint({ mint: isolatedMintName(MACADAMIA) }),
      ),
    )
  })

  it("finishes a top-up paid at another mint through that mint, whatever the card's record names now", async () => {
    // Set up for Minibits; topped up at forge by an earlier build, paid, not loaded.
    mockCard = at(MINIBITS)
    mockParams = { topUpId: "topup-1" }
    const paidAtForge = record({ state: "paid" })
    mockStoreGet.mockResolvedValue(paidAtForge)
    mockMint.mockResolvedValue({ record: record({ state: "minted" }), status: "minted" })
    renderScreen()

    await loadRuns()
    // Minted where it was paid: forge's client, never the card's mint's.
    expect(mockUseCardTopUp).toHaveBeenLastCalledWith("https://forge.flashapp.me")
    expect(mockMint).toHaveBeenCalledWith(
      expect.objectContaining({ mint: { url: "https://forge.flashapp.me" } }),
      "topup-1",
    )
    expect(screen.queryByTestId("topup-refused")).toBeNull()

    await loadTap()
    expect(mockLoad).toHaveBeenCalledWith(
      expect.objectContaining({ state: "minted" }),
      mockCard,
      undefined,
    )
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("finishes a sent quote at a mint Flash doesn't run: money may have moved", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(
      record({ mintUrl: MACADAMIA, payment: { ...record().payment, dispatched: true } }),
    )
    renderScreen()

    await waitFor(() => expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy())
    expect(mockUseCardTopUp).toHaveBeenLastCalledWith(MACADAMIA)
    expect(mockFeeFor).toHaveBeenCalledTimes(1)
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentUnknown())
  })

  it("resumes a quote never sent at a mint Flash doesn't run to its confirm, with the till note, paying nothing yet (ENG-831)", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ mintUrl: MACADAMIA }))
    renderScreen()
    await waitFor(() => expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy())
    expect(screen.queryByTestId("topup-refused")).toBeNull()
    expect(mockUseCardTopUp).toHaveBeenLastCalledWith(MACADAMIA)
    expect(mockFeeFor).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId("topup-till-note").props.children).toBe(
      LL.FlashcardV2.topUpTillNote({ mint: isolatedMintName(MACADAMIA) }),
    )
    expect(mockPay).not.toHaveBeenCalled()
    expect(mockMint).not.toHaveBeenCalled()
  })

  it("says once, on the confirm step only, that a mint Flash doesn't run backs the card", async () => {
    mockDepsMintUrl = MINIBITS
    mockCard = at(MINIBITS)
    mockPrepare.mockResolvedValue(record({ mintUrl: MINIBITS }))
    await renderSettled()
    enterAmount()
    expect(screen.queryByTestId("topup-mint-notice")).toBeNull()

    await go()

    expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy()
    expect(screen.getByTestId("topup-mint-notice").props.children).toBe(
      LL.FlashcardV2.mintNotice({ mint: isolatedMintName(MINIBITS) }),
    )
    expect(screen.getByTestId("topup-till-note")).toBeTruthy()
  })

  it("says nothing of the kind for forge", async () => {
    await renderSettled()
    enterAmount()
    await go()
    expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy()
    expect(screen.queryByTestId("topup-mint-notice")).toBeNull()
    expect(screen.queryByTestId("topup-till-note")).toBeNull()
  })
})

describe("the top-up in four presses (order 08)", () => {
  const LOAD_KEY3 = "03" + "cd".repeat(32)
  const CHECK3 = {
    loadKey: LOAD_KEY3,
    dailyLimit: 0,
    loadsLeft: 30,
    empty: 32,
    keysKnown: true,
  }
  const rec3 = (over: Partial<TopUpRecord> = {}) =>
    record({ generation: 3, loadKey: LOAD_KEY3, ...over })
  /** A 3.2 card this phone owns: its top-up asks the PIN all the same. */
  const use3x = () => {
    mockCard = card({
      major: 3,
      minor: 2,
      version: "3.2",
      hasOwner: true,
      pinState: "set",
      ownerKeySource: "seed",
    })
    mockCheckCard3.mockResolvedValue(CHECK3)
    mockPrepare.mockResolvedValue(rec3())
    mockPay.mockResolvedValue({
      record: rec3({ state: "paid" }),
      result: { status: "paid" },
    })
    mockMint.mockResolvedValue({ record: rec3({ state: "minted" }), status: "minted" })
    mockLoad.mockResolvedValue({ record: rec3({ state: "loaded" }), reclaim: NO_RECLAIM })
  }
  /** A chip, the PIN, "Top up": the check hold and then the quote. */
  const amountAndPin = async (chip = "topup-chip-10") => {
    fireEvent.press(screen.getByTestId(chip))
    typePin("1234")
    await go()
  }
  const pay = async () => {
    await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
    await settle()
  }
  afterEach(() => {
    ;[mockCheckCard3, mockPrepare, mockPay, mockMint, mockLoad, mockStoreGet].forEach(
      (m) => m.mockReset(),
    )
  })

  it("a 3.x card: amount and PIN on one screen, one press runs the check and then the quote, and nothing is paid before Pay", async () => {
    use3x()
    await renderSettled()
    expect(screen.getByTestId("topup-pin-entry")).toBeTruthy()
    expect(screen.getByTestId("topup-chip-10")).toBeTruthy()
    await amountAndPin()
    expect(mockCheckCard3).toHaveBeenCalledTimes(1)
    expect(mockCheckCard3.mock.calls[0][1]).toBe("1234")
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(mockCheckCard3.mock.invocationCallOrder[0]).toBeLessThan(
      mockPrepare.mock.invocationCallOrder[0],
    )
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({
      amount: 1000,
      holder3x: { loadKey: LOAD_KEY3 },
    })
    expect(screen.getByTestId("topup-pay")).toBeTruthy()
    expect(mockPay).not.toHaveBeenCalled()
    await pay()
    expect(mockPay).toHaveBeenCalledTimes(1)
  })

  it("the load hold starts by itself once minted, with the PIN from the check", async () => {
    use3x()
    await renderSettled()
    await amountAndPin()
    expect(mockLoad).not.toHaveBeenCalled()
    await pay()
    expect(mockLoad).toHaveBeenCalledTimes(1)
    expect(mockLoad.mock.calls[0][2]).toBe("1234")
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("a cancelled load hold does not start again by itself; Try again starts it", async () => {
    use3x()
    mockLoad.mockRejectedValueOnce(new NfcError.UserCancel())
    await renderSettled()
    await amountAndPin()
    await pay()
    expect(mockLoad).toHaveBeenCalledTimes(1)
    await settle()
    expect(mockLoad).toHaveBeenCalledTimes(1)
    await act(async () => fireEvent.press(screen.getByTestId("topup-hold-retry")))
    await settle()
    expect(mockLoad).toHaveBeenCalledTimes(2)
    expect(mockLoad.mock.calls[1][2]).toBe("1234")
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("a refused amount keeps the PIN and the check: a smaller amount quotes with no second check hold", async () => {
    use3x()
    mockPrepare.mockRejectedValueOnce(new TopUpError("limit", "over the day's limit"))
    await renderSettled()
    await amountAndPin("topup-chip-20")
    expect(errorText()).toBe(LL.FlashcardV2.holder3xDayLimit())
    expect(screen.getByTestId("topup-go")).toBeTruthy()
    fireEvent.press(screen.getByTestId("topup-chip-5"))
    await go()
    expect(mockCheckCard3).toHaveBeenCalledTimes(1)
    expect(mockPrepare).toHaveBeenCalledTimes(2)
    expect(mockPrepare.mock.calls[1][1]).toMatchObject({ amount: 500 })
    expect(mockPay).not.toHaveBeenCalled()
  })

  it("after a refused quote the keys type nothing until Custom, and Top up keeps the PIN and its check", async () => {
    use3x()
    mockPrepare.mockRejectedValueOnce(new TopUpError("limit", "over the day's limit"))
    await renderSettled()
    await amountAndPin("topup-chip-20")
    expect(errorText()).toBe(LL.FlashcardV2.holder3xDayLimit())
    fireEvent.press(screen.getByTestId("pin-1"))
    expect(screen.getByTestId("topup-pin-entry").props.accessibilityLabel).toBe(
      LL.FlashcardV2.pinEntered({ count: 4 }),
    )
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    fireEvent.press(screen.getByTestId("pin-1"))
    fireEvent.press(screen.getByTestId("pin-5"))
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    await go()
    expect(mockCheckCard3).toHaveBeenCalledTimes(1)
    expect(mockPrepare).toHaveBeenCalledTimes(2)
    expect(mockPrepare.mock.calls[1][1]).toMatchObject({ amount: 1500 })
    expect(mockPay).not.toHaveBeenCalled()
  })

  it("an unknown fee still shows the fee row, with a dash", async () => {
    mockFeeFor.mockResolvedValue(undefined)
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-10"))
    await go()
    expect(screen.getByTestId("topup-confirm-fee").props.children).toBe("—")
  })

  it("in US dollars the chips are 5, 10 and 20", async () => {
    await renderSettled()
    expect(screen.getByText("$5.00")).toBeTruthy()
    expect(screen.getByText("$10.00")).toBeTruthy()
    expect(screen.getByText("$20.00")).toBeTruthy()
    fireEvent.press(screen.getByTestId("topup-chip-20"))
    await go()
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ amount: 2000 })
  })

  it("in another currency the chips are about US$5, 10 and 20, made round, and long amounts type", async () => {
    mockDisplayCode = "JMD"
    mockDisplayRate = 157.5
    await renderSettled()
    // US$5, 10, 20 are J$787.50, J$1,575 and J$3,150.
    expect(screen.getByText("$800.00")).toBeTruthy()
    expect(screen.getByText("$1500.00")).toBeTruthy()
    expect(screen.getByText("$3000.00")).toBeTruthy()
    expect(screen.queryByText("$5.00")).toBeNull()
    const shown = () => screen.getByTestId("topup-stage-amount").props.accessibilityLabel
    fireEvent.press(screen.getByTestId("topup-chip-5"))
    expect(shown()).toBe(`${LL.FlashcardV2.amountOnCard()}, $800.00`)
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    for (const d of "123456") fireEvent.press(screen.getByTestId(`pin-${d}`))
    expect(shown()).toBe(`${LL.FlashcardV2.amountOnCard()}, $123456.00`)
    // The amount's own refusal stops it, not the keys.
    expect(screen.getByTestId(/^topup-amount-problem/)).toBeTruthy()
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("a resumed minted top-up asks the PIN and starts the load hold on Top up", async () => {
    use3x()
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(rec3({ state: "minted" }))
    renderScreen()
    await settle()
    expect(screen.getByTestId("topup-tap")).toBeTruthy()
    expect(screen.queryByTestId("topup-chip-10")).toBeNull()
    expect(mockLoad).not.toHaveBeenCalled()
    typePin("1234")
    await go()
    expect(mockLoad).toHaveBeenCalledTimes(1)
    expect(mockLoad.mock.calls[0][2]).toBe("1234")
    expect(mockCheckCard3).not.toHaveBeenCalled()
    expect(mockPay).not.toHaveBeenCalled()
  })

  it("an owned 2.x card asks no PIN: Top up quotes, Pay pays, the load hold starts by itself", async () => {
    mockCard = card({ ownerKeySource: "seed", pinState: "set" })
    await renderSettled()
    expect(screen.queryByTestId("topup-pin-entry")).toBeNull()
    fireEvent.press(screen.getByTestId("topup-chip-10"))
    await go()
    expect(mockCheckPin).not.toHaveBeenCalled()
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(mockPay).not.toHaveBeenCalled()
    await pay()
    expect(mockPay).toHaveBeenCalledTimes(1)
    expect(mockLoad).toHaveBeenCalledTimes(1)
    expect(mockLoad.mock.calls[0][2]).toBeUndefined()
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("NFC off: Turn on NFC shows, and no hold starts", async () => {
    use3x()
    mockNfcState = "off"
    await renderSettled()
    await amountAndPin()
    expect(screen.getByTestId("topup-hold-nfc")).toBeTruthy()
    expect(mockCheckCard3).not.toHaveBeenCalled()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("the screen left before the mint answers starts no hold", async () => {
    use3x()
    // The screen is left while the mint is asked; then it answers: minted.
    mockMint.mockImplementationOnce(async () => {
      beforeRemove?.()
      return { record: rec3({ state: "minted" }), status: "minted" }
    })
    await renderSettled()
    await amountAndPin()
    await pay()
    expect(mockMint).toHaveBeenCalledTimes(1)
    await settle()
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it("done returns to the card screen by itself after 2.5 s", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ state: "loaded" }))
    jest.useFakeTimers()
    try {
      renderScreen()
      for (let i = 0; i < 4; i += 1) await act(async () => undefined)
      expect(screen.getByTestId("topup-done")).toBeTruthy()
      act(() => jest.advanceTimersByTime(2400))
      expect(mockGoBack).not.toHaveBeenCalled()
      act(() => jest.advanceTimersByTime(100))
      expect(mockGoBack).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })
})

// What the amount keypad (gone with order 08) waited for and refused, on the entry step.
describe("the entry step waits for what the amount keypad waited for", () => {
  const goDisabled = () =>
    screen.getByTestId("topup-go").props.accessibilityState?.disabled

  it("Top up waits for the card's unfinished top-ups to be read: nothing is quoted before", async () => {
    let release: (found: TopUpRecord[]) => void = () => undefined
    mockStoreList.mockReturnValue(
      new Promise<TopUpRecord[]>((resolve) => {
        release = resolve
      }),
    )
    renderScreen()
    await settle()
    enterAmount()
    expect(screen.getByTestId("topup-amount-loading")).toBeTruthy()
    expect(goDisabled()).toBe(true)
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()
    await act(async () => release([]))
    await settle()
    expect(goDisabled()).toBe(false)
    await go()
    expect(mockPrepare).toHaveBeenCalledTimes(1)
  })

  it("a top-up an unfinished one refuses ends on the refusal: no Top up, nothing quoted", async () => {
    // Flag off: an unfinished USD top-up refuses a new one on an empty card.
    mockStoreList.mockResolvedValue([
      record({ unit: "usd", payment: { ...record().payment, dispatched: true } }),
    ])
    renderScreen()
    await waitFor(() =>
      expect(screen.getByTestId("topup-refused").props.children).toBe(
        LL.FlashcardV2.topUpCantUsdUnfinished(),
      ),
    )
    expect(screen.queryByTestId("topup-go")).toBeNull()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("an unfinished top-up fixes an empty card's unit: no unit choice, the quote is in that unit", async () => {
    mockUsdEnabled = true
    mockStoreList.mockResolvedValue([
      record({ unit: "usd", payment: { ...record().payment, dispatched: true } }),
    ])
    renderScreen()
    await waitFor(() => expect(screen.getByTestId("topup-unit-fixed")).toBeTruthy())
    expect(screen.queryByTestId("topup-unit-sat")).toBeNull()
    enterAmount()
    await go()
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ unit: "usd", amount: 1000 })
  })

  it("saved top-ups that cannot be read let Top up through: the quote checks them again", async () => {
    mockStoreList.mockRejectedValue(new Error("User interaction is not allowed"))
    await renderSettled()
    await settle()
    enterAmount()
    expect(goDisabled()).toBe(false)
    await go()
    expect(mockPrepare).toHaveBeenCalledTimes(1)
  })

  it("an empty card with USD on offers the unit, and quotes in the one chosen", async () => {
    mockUsdEnabled = true
    await renderSettled()
    expect(screen.getByTestId("topup-unit-sat")).toBeTruthy()
    fireEvent.press(screen.getByTestId("topup-unit-usd"))
    fireEvent.press(screen.getByTestId("topup-chip-10"))
    await go()
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ unit: "usd", amount: 1000 })
  })

  it("a card whose value fixes its unit offers no choice, even with USD on", async () => {
    mockUsdEnabled = true
    mockCard = card({
      balance: 500,
      unspent: 1,
      empty: 31,
      unitTotals: { byUnit: [{ unit: "usd", amount: 500 }], unknown: 0 },
    })
    await renderSettled()
    expect(screen.queryByTestId("topup-unit-sat")).toBeNull()
    enterAmount()
    await go()
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ unit: "usd" })
  })

  it("shows the Cash wallet's balance a top-up is paid from", async () => {
    await renderSettled()
    expect(screen.getByTestId("topup-balance").props.children).toBe(
      LL.FlashcardV2.topUpCashBalance({ balance: "$500.00" }),
    )
  })

  it("Top up waits for the mint to say what the load tap frees; a mint that cannot answer leaves the card's own room", async () => {
    mockCard = card({ empty: 10, spent: 20, spentSlots: spentSlots(20) })
    let refuse: (err: Error) => void = () => undefined
    mockReclaimPlanFor.mockReturnValue(
      new Promise<ReclaimPlan>((_, reject) => {
        refuse = reject
      }),
    )
    await renderSettled()
    const roomHeight = () =>
      StyleSheet.flatten(screen.getByTestId("topup-room").props.style).minHeight
    // A small spinner's height, kept once it is gone: the chips never move
    // under a press while the mint answers.
    expect(roomHeight()).toBe(20)
    enterAmount()
    expect(screen.getByTestId("topup-amount-loading")).toBeTruthy()
    expect(goDisabled()).toBe(true)
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()

    await act(async () => refuse(new Error("Network request failed")))
    expect(screen.queryByTestId("topup-amount-loading")).toBeNull()
    expect(roomHeight()).toBe(20)
    expect(goDisabled()).toBe(false)
    await go()
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({
      card: expect.objectContaining({ empty: 10, reclaimable: 0 }),
    })
  })
})

describe("round three: the keys and Custom", () => {
  const LOAD_KEY_R3 = "03" + "ef".repeat(32)
  const CHECK_R3 = {
    loadKey: LOAD_KEY_R3,
    dailyLimit: 0,
    loadsLeft: 30,
    empty: 32,
    keysKnown: true,
  }
  /** The record the mint quotes: the amount and unit it was asked for. */
  const quoted = (over: Partial<TopUpRecord> = {}) =>
    record({ generation: 3, loadKey: LOAD_KEY_R3, ...over })
  /** A 3.2 card this phone owns: its top-up asks the PIN all the same. */
  const use3x = () => {
    mockCard = card({
      major: 3,
      minor: 2,
      version: "3.2",
      hasOwner: true,
      pinState: "set",
      ownerKeySource: "seed",
    })
    mockCheckCard3.mockResolvedValue(CHECK_R3)
    mockPrepare.mockImplementation(
      async (_deps: unknown, asked: { amount: number; unit: "sat" | "usd" }) =>
        quoted({ amount: asked.amount, unit: asked.unit }),
    )
    mockPay.mockResolvedValue({
      record: quoted({ state: "paid" }),
      result: { status: "paid" },
    })
    mockMint.mockResolvedValue({ record: quoted({ state: "minted" }), status: "minted" })
    mockLoad.mockResolvedValue({
      record: quoted({ state: "loaded" }),
      reclaim: NO_RECLAIM,
    })
  }
  /** Every press that is not a key on the pad, in order. */
  let presses: string[] = []
  const tap = async (testID: string) => {
    presses.push(testID)
    await act(async () => fireEvent.press(screen.getByTestId(testID)))
    await settle()
  }
  /** Keys on the pad: digits, and "." for the decimal key. */
  const keys = (text: string) => {
    for (const c of text) {
      fireEvent.press(screen.getByTestId(c === "." ? "pin-decimal" : `pin-${c}`))
    }
  }
  const shown = () => screen.getByTestId("topup-stage-amount").props.accessibilityLabel
  const shows = (text: string) => `${LL.FlashcardV2.amountOnCard()}, ${text}`
  const pinCount = () => screen.getByTestId("topup-pin-entry").props.accessibilityLabel
  const ringOnPin = () => screen.queryByTestId("topup-pin-entry-focus") !== null
  const ringOnAmount = () => screen.queryByTestId("topup-stage-ring") !== null
  const goDisabled = () =>
    screen.getByTestId("topup-go").props.accessibilityState?.disabled

  beforeEach(() => {
    presses = []
  })
  afterEach(() => {
    ;[mockCheckCard3, mockPrepare, mockPay, mockMint, mockLoad, mockStoreGet].forEach(
      (m) => m.mockReset(),
    )
  })

  it("the keys type the PIN from the start; the amount needs Custom", async () => {
    use3x()
    await renderSettled()
    expect(ringOnPin()).toBe(true)
    expect(ringOnAmount()).toBe(false)
    expect(screen.getByTestId("pin-clear")).toBeTruthy()
    expect(screen.queryByTestId("pin-decimal")).toBeNull()
    keys("12")
    expect(pinCount()).toBe(LL.FlashcardV2.pinEntered({ count: 2 }))
    expect(shown()).toBe(shows("$0.00"))
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    expect(ringOnAmount()).toBe(true)
    expect(ringOnPin()).toBe(false)
    keys("7")
    expect(shown()).toBe(shows("$7.00"))
    expect(pinCount()).toBe(LL.FlashcardV2.pinEntered({ count: 2 }))
  })

  it("a preset top-up is still four presses and two holds", async () => {
    use3x()
    await renderSettled()
    await tap("topup-chip-10")
    keys("1234")
    await tap("topup-go")
    await tap("topup-pay")
    await waitFor(() => expect(mockLoad).toHaveBeenCalled())
    await settle()
    // With "Top up" on the card's own screen: four presses.
    expect(presses).toEqual(["topup-chip-10", "topup-go", "topup-pay"])
    expect(mockCheckCard3).toHaveBeenCalledTimes(1)
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(mockPay).toHaveBeenCalledTimes(1)
    expect(mockLoad).toHaveBeenCalledTimes(1)
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ amount: 1000 })
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("Custom types cents: 0.50 is quoted as 50", async () => {
    use3x()
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("0.50")
    expect(shown()).toBe(shows("$0.50"))
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    keys("1234")
    await go()
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ amount: 50 })
    // The confirm shows what was quoted: one sat is one cent here.
    expect(confirmAmount()).toBe("50 sats")
  })

  it("Custom types cents: 12.34 is quoted as 1234", async () => {
    use3x()
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("12.34")
    expect(shown()).toBe(shows("$12.34"))
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    keys("1234")
    await go()
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ amount: 1234 })
    expect(confirmAmount()).toBe("1,234 sats")
  })

  it("the custom path is five presses and two holds", async () => {
    use3x()
    await renderSettled()
    await tap("topup-chip-custom")
    keys("0.50")
    await tap("topup-set-amount")
    keys("1234")
    await tap("topup-go")
    await tap("topup-pay")
    await waitFor(() => expect(mockLoad).toHaveBeenCalled())
    await settle()
    // With "Top up" on the card's own screen: five presses.
    expect(presses).toEqual([
      "topup-chip-custom",
      "topup-set-amount",
      "topup-go",
      "topup-pay",
    ])
    expect(mockCheckCard3).toHaveBeenCalledTimes(1)
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(mockPay).toHaveBeenCalledTimes(1)
    expect(mockLoad).toHaveBeenCalledTimes(1)
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ amount: 50 })
    expect(screen.getByTestId("topup-done")).toBeTruthy()
  })

  it("the decimal key shows only while the amount is typed", async () => {
    use3x()
    await renderSettled()
    expect(screen.queryByTestId("pin-decimal")).toBeNull()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    expect(screen.getByTestId("pin-decimal")).toBeTruthy()
    expect(screen.queryByTestId("pin-clear")).toBeNull()
    keys("5")
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(screen.queryByTestId("pin-decimal")).toBeNull()
    expect(screen.getByTestId("pin-clear")).toBeTruthy()
    fireEvent.press(screen.getByTestId("topup-chip-5"))
    expect(screen.queryByTestId("pin-decimal")).toBeNull()
  })

  it("Set amount moves the ring to the PIN, and so does a press on the faded PIN field", async () => {
    use3x()
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    // Nothing typed: Set amount waits for an amount over zero.
    expect(
      screen.getByTestId("topup-set-amount").props.accessibilityState?.disabled,
    ).toBe(true)
    keys("0.")
    expect(
      screen.getByTestId("topup-set-amount").props.accessibilityState?.disabled,
    ).toBe(true)
    keys("5")
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(ringOnPin()).toBe(true)
    expect(ringOnAmount()).toBe(false)
    expect(screen.queryByTestId("topup-set-amount")).toBeNull()
    keys("1")
    expect(pinCount()).toBe(LL.FlashcardV2.pinEntered({ count: 1 }))

    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    expect(ringOnAmount()).toBe(true)
    keys("2")
    // The faded PIN field has no ring, so no ring's testID: it is found by its label.
    fireEvent.press(screen.getByLabelText(LL.FlashcardV2.pinRow()))
    expect(ringOnPin()).toBe(true)
    expect(ringOnAmount()).toBe(false)
    expect(shown()).toBe(shows("$2.00"))
    keys("2")
    expect(pinCount()).toBe(LL.FlashcardV2.pinEntered({ count: 2 }))
  })

  it("a second point and a third decimal are ignored", async () => {
    use3x()
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("1.2.3")
    expect(shown()).toBe(shows("$1.23"))
    keys("4")
    expect(shown()).toBe(shows("$1.23"))
    fireEvent.press(screen.getByTestId("pin-backspace"))
    keys("9")
    expect(shown()).toBe(shows("$1.29"))
  })

  it("an owned 2.x card asks no PIN: the keys rest until Custom, and Custom then Top up quotes", async () => {
    mockCard = card({ ownerKeySource: "seed", pinState: "set" })
    await renderSettled()
    expect(screen.queryByTestId("topup-pin-entry")).toBeNull()
    expect(screen.getByTestId("pin-1").props.accessibilityState?.disabled).toBe(true)
    fireEvent.press(screen.getByTestId("pin-1"))
    expect(shown()).toBe(shows("$0.00"))
    await tap("topup-chip-custom")
    keys("0.75")
    expect(shown()).toBe(shows("$0.75"))
    expect(screen.queryByTestId("topup-set-amount")).toBeNull()
    await tap("topup-go")
    expect(presses).toEqual(["topup-chip-custom", "topup-go"])
    expect(mockCheckPin).not.toHaveBeenCalled()
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(mockPrepare.mock.calls[0][1]).toMatchObject({ amount: 75 })
  })

  it("a custom amount still meets every refusal: too much, over the balance, no room", async () => {
    // Over the Cash wallet's balance ($500.00).
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("600.01")
    expect(screen.getByTestId("topup-amount-problem-over-balance")).toBeTruthy()
    expect(goDisabled()).toBe(true)
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()
    // Past the mint's limit for one top-up.
    for (let i = 0; i < 6; i += 1) fireEvent.press(screen.getByTestId("pin-backspace"))
    keys("10000.01")
    expect(screen.getByTestId("topup-amount-problem-too-much")).toBeTruthy()
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()
    screen.unmount()

    // No room: a card with one empty slot takes 0.50 in no fewer pieces.
    mockCard = card({ empty: 1 })
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("0.50")
    expect(screen.getByTestId("topup-amount-problem-no-room")).toBeTruthy()
    expect(goDisabled()).toBe(true)
    await go()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("Custom always starts from nothing, even after a chip", async () => {
    use3x()
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-20"))
    expect(shown()).toBe(shows("$20.00"))
    expect(screen.getByTestId("topup-chip-20").props.accessibilityState?.selected).toBe(
      true,
    )
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    expect(shown()).toBe(shows("$0.00"))
    expect(screen.getByTestId("topup-chip-20").props.accessibilityState?.selected).toBe(
      false,
    )
    expect(
      screen.getByTestId("topup-chip-custom").props.accessibilityState?.selected,
    ).toBe(true)
    keys("3")
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    expect(shown()).toBe(shows("$0.00"))
    // Zero, "0." and nothing never reach a quote: Set amount stays off for
    // each, and with the PIN typed Top up stays off and refuses.
    const setAmountDisabled = () =>
      screen.getByTestId("topup-set-amount").props.accessibilityState?.disabled
    expect(setAmountDisabled()).toBe(true)
    keys("0")
    expect(shown()).toBe(shows("$0.00"))
    expect(setAmountDisabled()).toBe(true)
    keys(".")
    expect(shown()).toBe(shows("$0.00"))
    expect(setAmountDisabled()).toBe(true)
    for (const typed of ["", "0", "0."]) {
      fireEvent.press(screen.getByTestId("topup-chip-custom"))
      keys(typed)
      fireEvent.press(screen.getByTestId("topup-pin-entry"))
      expect(ringOnPin()).toBe(true)
      keys("1234")
      expect(goDisabled()).toBe(true)
      await go()
      expect(screen.queryByTestId("topup-confirm")).toBeNull()
    }
    expect(mockCheckCard3).not.toHaveBeenCalled()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  // Review 5, S1: the ring never comes back by itself to a PIN that is whole
  // or proven, and a press on the PIN field starts it empty, so a PIN typed
  // again is never added to the kept one.
  it("a 2.x card asking a PIN: after a refused quote the keys never add to the kept PIN", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockReset()
    mockCheckPin.mockResolvedValue(undefined)
    mockPrepare.mockRejectedValue(new Error("Network request failed"))
    await renderSettled()
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("5")
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(ringOnPin()).toBe(true)
    keys("1234")
    await go()
    expect(mockCheckPin).toHaveBeenCalledTimes(1)
    expect(mockCheckPin).toHaveBeenLastCalledWith(expect.anything(), "1234")
    expect(mockPrepare).toHaveBeenCalledTimes(1)
    expect(ringOnPin()).toBe(false)

    // Custom, a smaller amount, Set amount: the ring stays off the kept PIN,
    // and the PIN typed again goes nowhere.
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("3")
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(ringOnPin()).toBe(false)
    expect(ringOnAmount()).toBe(false)
    keys("1234")
    await go()
    expect(mockCheckPin).toHaveBeenCalledTimes(2)
    expect(mockCheckPin).toHaveBeenLastCalledWith(expect.anything(), "1234")

    // A chip: the same.
    fireEvent.press(screen.getByTestId("topup-chip-10"))
    expect(ringOnPin()).toBe(false)
    keys("1234")
    await go()
    expect(mockCheckPin).toHaveBeenCalledTimes(3)
    expect(mockCheckPin).toHaveBeenLastCalledWith(expect.anything(), "1234")

    // A press on the PIN field starts an empty PIN: typing replaces it.
    fireEvent.press(screen.getByTestId("topup-pin-entry"))
    expect(ringOnPin()).toBe(true)
    expect(goDisabled()).toBe(true)
    keys("5678")
    await go()
    expect(mockCheckPin).toHaveBeenCalledTimes(4)
    expect(mockCheckPin).toHaveBeenLastCalledWith(expect.anything(), "5678")
    expect(mockCheckPin.mock.calls.every(([, entered]) => entered.length === 4)).toBe(
      true,
    )
  })

  it("a 3.x card: a PIN typed first, or a held check, is never added to", async () => {
    use3x()
    mockPrepare.mockReset()
    mockPrepare.mockRejectedValue(new Error("Network request failed"))
    await renderSettled()
    // The PIN first, then Custom and Set amount: the whole PIN is not typed into.
    expect(ringOnPin()).toBe(true)
    keys("1234")
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("5")
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(ringOnPin()).toBe(false)
    keys("1234")
    await go()
    expect(mockCheckCard3).toHaveBeenCalledTimes(1)
    expect(mockCheckCard3.mock.calls[0][1]).toBe("1234")
    expect(mockPrepare).toHaveBeenCalledTimes(1)

    // The quote was refused with the check held: a unit-free amount change
    // leaves the keys resting, and Top up quotes again without a hold.
    fireEvent.press(screen.getByTestId("topup-chip-custom"))
    keys("3")
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(ringOnPin()).toBe(false)
    keys("9")
    await go()
    expect(mockCheckCard3).toHaveBeenCalledTimes(1)
    expect(mockPrepare).toHaveBeenCalledTimes(2)

    // A press on the PIN field: the PIN starts empty and the check is asked again.
    fireEvent.press(screen.getByTestId("topup-pin-entry"))
    expect(ringOnPin()).toBe(true)
    keys("1234")
    await go()
    expect(mockCheckCard3).toHaveBeenCalledTimes(2)
    expect(mockCheckCard3.mock.calls[1][1]).toBe("1234")
  })
})
