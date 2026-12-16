/**
 * ENG-616: the Cashu card top-up screen. The engine (cashu-card-topup) has its
 * own spec against a signing mint; this one drives the screen's steps with
 * the engine and the card taps stubbed at their edges.
 */
import * as React from "react"
import { TouchableOpacity } from "react-native"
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
      suggestedAmount?: { amount: number; currency: "USD"; currencyCode: "USD" }
    }
  | undefined
let mockUsdEnabled = false
/** This phone's setup records, by card key (the redux slice's `setups`). */
let mockSetups: Record<string, unknown> = {}
/** The mint the screen handed `useCardTopUp`: the card's own. */
const mockUseCardTopUp = jest.fn()
const mockTidiesList = jest.fn()
let mockEntered = 1000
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
    convertMoneyAmount: (amount: { amount: number }, currency: string) => ({
      amount: amount.amount,
      currency,
      currencyCode: currency,
    }),
  }),
}))
jest.mock("@app/hooks/use-display-currency", () => ({
  useDisplayCurrency: () => ({
    formatMoneyAmount: ({ moneyAmount }: { moneyAmount: { amount: number } }) =>
      `$${(moneyAmount.amount / 100).toFixed(2)}`,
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
// The keypad modal is its own component; here one press sets the amount.
type MockAmountInputProps = {
  setAmount: (a: unknown) => void
  unitOfAccountAmount?: { amount: number; currency: string }
  initiallyOpen?: boolean
  walletCurrency?: string
  balanceWalletCurrency?: string
}
let mockAmountInputProps: MockAmountInputProps | undefined
// AmountInput reads initiallyOpen once, as it mounts: what each mount read,
// and what every render passed.
let mockAmountInputMounts: (boolean | undefined)[] = []
let mockInitiallyOpenSeen: (boolean | undefined)[] = []
jest.mock("@app/components/amount-input", () => ({
  AmountInput: (props: MockAmountInputProps) => {
    mockAmountInputProps = props
    mockInitiallyOpenSeen.push(props.initiallyOpen)
    React.useState(() => mockAmountInputMounts.push(props.initiallyOpen))
    return (
      <TouchableOpacity
        testID="amount-input"
        onPress={() =>
          props.setAmount({ amount: mockEntered, currency: "BTC", currencyCode: "BTC" })
        }
      />
    )
  },
}))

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
const typePin = (digits: string) => {
  for (const d of digits) fireEvent.press(screen.getByTestId(`pin-${d}`))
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
  mockAmountInputProps = undefined
  mockAmountInputMounts = []
  mockInitiallyOpenSeen = []
  mockCard = card()
  mockParams = undefined
  mockUsdEnabled = false
  mockTidiesList.mockResolvedValue([])
  mockEntered = 1000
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
    expect(mockAmountInputProps?.unitOfAccountAmount).toMatchObject({
      amount: 2000,
      currency: "USD",
    })
    expect(mockAmountInputProps?.initiallyOpen).toBe(false)
    expect(mockAmountInputProps?.walletCurrency).toBe("USD")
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
  const submitPin = async (digits = "1234") => {
    typePin(digits)
    await act(async () => fireEvent.press(screen.getByTestId("topup-pin-submit")))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => fireEvent.press(screen.getByTestId("topup-next")))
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
      it("asks for the PIN first, before any amount, also on the owner's phone", async () => {
        mockCard = holder()
        await renderSettled()
        expect(screen.getByTestId("topup-pin-entry")).toBeTruthy()
        expect(screen.getByText(LL.FlashcardV2.holder3xPinBody())).toBeTruthy()
        expect(screen.queryByTestId("amount-input")).toBeNull()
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
        typePin("1234")
        // The tap never ends here: the card keeps asking.
        fireEvent.press(screen.getByTestId("topup-pin-submit"))
        await waitFor(() =>
          expect(screen.getByTestId("topup-keep-holding").props.children).toBe(
            "Keep holding the card to the phone.",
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
          expect(screen.getByTestId("topup-pin-submit")).toBeTruthy()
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
        fireEvent.press(screen.getByTestId("amount-input"))
        await act(async () => fireEvent.press(screen.getByTestId("topup-next")))
        expect(mockPrepare).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            amount: 1000,
            unit: "sat",
            holder3x: { loadKey: LOAD_KEY, dailyLimit: 0, loadsLeft: 30 },
            card: expect.objectContaining({ empty: 32 }),
          }),
        )
        // The PIN was proved before the amount: it is not asked again.
        expect(mockCheckCard3).toHaveBeenCalledTimes(1)
        await act(async () => fireEvent.press(screen.getByTestId("topup-pay")))
        expect(screen.getByTestId("topup-tap")).toBeTruthy()
        await act(async () => fireEvent.press(screen.getByTestId("topup-load")))
        expect(mockLoad).toHaveBeenCalledWith(
          expect.objectContaining({ generation: 3, state: "minted" }),
          mockCard,
          "1234",
        )
        expect(screen.getByTestId("topup-done")).toBeTruthy()
      })

      it("a check read from card A is never used for card B", async () => {
        mockCard = holder()
        await renderSettled()
        await submitPin()
        // Another card is on screen now: its pubkey is not the check's.
        mockCard = holder({ pubkey: "02" + "ef".repeat(32) })
        fireEvent.press(screen.getByTestId("amount-input"))
        await act(async () => fireEvent.press(screen.getByTestId("topup-next")))
        expect(mockPrepare).not.toHaveBeenCalled()
        expect(screen.getByTestId("topup-pin-entry")).toBeTruthy()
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
        fireEvent.press(screen.getByTestId("amount-input"))
        await act(async () => fireEvent.press(screen.getByTestId("topup-next")))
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
          expect(screen.getByTestId("topup-load")).toBeTruthy()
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

  it("opens the keypad once the card's unfinished top-ups are read: a top-up's first job is its amount", async () => {
    renderScreen()
    // Not before: an unfinished top-up can refuse this one, or fix its unit.
    expect(screen.queryByTestId("amount-input")).toBeNull()
    await waitFor(() => expect(mockAmountInputMounts).toEqual([true]))
  })

  it("opens the keypad when the saved top-ups cannot be read: the quote refuses then", async () => {
    mockStoreList.mockRejectedValue(new Error("User interaction is not allowed"))
    renderScreen()
    await waitFor(() => expect(mockAmountInputMounts).toEqual([true]))
  })

  it("never opens the keypad for a top-up an unfinished one refuses", async () => {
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
    await act(async () => undefined)
    // A keypad presented and then taken down at once can strand the modal on iOS.
    expect(mockInitiallyOpenSeen).not.toContain(true)
    // The refusal lands with the read: no field ever mounts.
    expect(mockAmountInputMounts).toEqual([])
  })

  it("opens the keypad once an unfinished top-up fixes an empty card's unit", async () => {
    mockUsdEnabled = true
    mockStoreList.mockResolvedValue([
      record({ unit: "usd", payment: { ...record().payment, dispatched: true } }),
    ])
    renderScreen()
    await waitFor(() => expect(screen.getByTestId("topup-unit-fixed")).toBeTruthy())
    expect(screen.queryByTestId("topup-unit-sat")).toBeNull()
    await waitFor(() => expect(mockAmountInputMounts).toEqual([true]))
  })

  it("leaves the keypad shut on a card that offers a unit choice", async () => {
    mockUsdEnabled = true
    renderScreen()
    expect(screen.getByTestId("topup-unit-usd")).toBeTruthy()
    // Shut once the read finds nothing that fixes the unit, and mounted once.
    await act(async () => undefined)
    expect(mockAmountInputMounts).toEqual([false])
  })

  it("opens the keypad on a card whose value fixes its unit, even with USD on", async () => {
    mockUsdEnabled = true
    mockCard = card({
      balance: 500,
      unspent: 1,
      empty: 31,
      unitTotals: { byUnit: [{ unit: "sat", amount: 500 }], unknown: 0 },
    })
    renderScreen()
    await waitFor(() => expect(mockAmountInputMounts).toEqual([true]))
  })

  it("keeps the keypad shut once an amount is entered, also when a failed quote brings the field back", async () => {
    mockCard = card({ pinState: "set" })
    renderScreen()
    await waitFor(() => expect(mockAmountInputProps?.initiallyOpen).toBe(true))
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(mockAmountInputProps?.initiallyOpen).toBe(false)
    // Entering it does not mount the field again, which would take an open keypad down.
    expect(mockAmountInputMounts).toEqual([true])

    // The PIN step takes the field away; a quote that fails brings it back, shut.
    await act(async () => press(LL.FlashcardV2.next()))
    mockPrepare.mockRejectedValueOnce(new Error("Network request failed"))
    typePin("1234")
    await act(async () => press(LL.FlashcardV2.topUpCheckPin()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPrepareFailed())
    expect(mockAmountInputMounts).toEqual([true, false])
  })

  it("there is no field to tap before the read settles, and the field mounts once after it", async () => {
    // The read waits its turn behind the store's other work: hold it there.
    let settle: ((records: TopUpRecord[]) => void) | undefined
    mockStoreList.mockReturnValue(
      new Promise<TopUpRecord[]>((resolve) => {
        settle = resolve
      }),
    )
    renderScreen()
    // A keypad opened from a field shown now would be taken down by the read.
    expect(screen.queryByTestId("amount-input")).toBeNull()
    expect(mockAmountInputMounts).toEqual([])
    expect(screen.getByTestId("topup-amount-loading")).toBeTruthy()

    await act(async () => settle?.([]))
    expect(mockAmountInputMounts).toEqual([true])
    expect(screen.queryByTestId("topup-amount-loading")).toBeNull()
  })

  it("heads the keypad with the Cash wallet's balance: a top-up in sats is paid from it", async () => {
    await renderSettled()
    expect(mockAmountInputProps?.walletCurrency).toBe("BTC")
    expect(mockAmountInputProps?.balanceWalletCurrency).toBe("USD")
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

    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.getByTestId("topup-amount-problem-no-room").props.children).toBe(
      LL.FlashcardV2.topUpNoRoom({ needed: 6, free: 5 }),
    )
    press(LL.FlashcardV2.next())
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
    fireEvent.press(screen.getByTestId("amount-input"))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    mockPrepare.mockRejectedValueOnce(new Error("Network request failed"))
    await act(async () => press(LL.FlashcardV2.next()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPrepareFailed())

    mockPrepare.mockRejectedValueOnce(new TopUpError("quote", "wrong quote"))
    await act(async () => press(LL.FlashcardV2.next()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPrepareFailed())

    mockPrepare.mockRejectedValueOnce(new TopUpError("unit", "usd pending"))
    await act(async () => press(LL.FlashcardV2.next()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpCantUnfinishedUnit())
    expect(screen.getByTestId("amount-input")).toBeTruthy()
  })

  it("will not continue past the mint's limit for a single top-up", async () => {
    mockEntered = 1_000_001
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.getByTestId("topup-amount-problem-too-much").props.children).toBe(
      LL.FlashcardV2.topUpTooMuch({ max: "1,000,000 sats" }),
    )
  })

  it("will not continue past the Cash wallet's balance", async () => {
    mockEntered = 60_000
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.getByTestId("topup-amount-problem-over-balance").props.children).toBe(
      LL.FlashcardV2.topUpMoreThanBalance(),
    )
  })

  it("no PIN: amount, confirm, pay, load, done, and says anyone holding the card can spend it", async () => {
    await renderSettled()
    expect(screen.getByTestId("topup-no-pin")).toBeTruthy()
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.getByTestId("topup-slots").props.children).toBe(
      LL.FlashcardV2.topUpSlots({ needed: 6, free: 32 }),
    )

    await act(async () => press(LL.FlashcardV2.next()))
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
    expect(screen.getByTestId("topup-confirm-amount").props.children).toBe("1,000 sats")
    expect(screen.getByTestId("topup-confirm-fee").props.children).toBe(
      LL.FlashcardV2.topUpConfirmNoFee(),
    )

    await act(async () => press(LL.FlashcardV2.topUpPay()))
    expect(mockPay).toHaveBeenCalledWith(expect.anything(), "topup-1")
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())

    await act(async () => press(LL.FlashcardV2.topUpLoad()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    expect(mockPrepare).not.toHaveBeenCalled()

    typePin("1234")
    await act(async () => press(LL.FlashcardV2.topUpCheckPin()))
    expect(mockCheckPin).toHaveBeenCalledWith(
      expect.objectContaining({ pubkey: PUBKEY }),
      "1234",
    )
    expect(mockPrepare).toHaveBeenCalled()

    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
    expect(mockLoad).toHaveBeenCalledWith(expect.anything(), mockCard, "1234")
  })

  it("a wrong PIN at the check costs no payment and says how many tries are left", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockRejectedValueOnce(new CardError(0x63c2, "VERIFY_PIN"))
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    typePin("1111")
    await act(async () => press(LL.FlashcardV2.topUpCheckPin()))

    expect(errorText()).toBe(LL.FlashcardV2.wrongPin({ tries: 2 }))
    expect(mockPrepare).not.toHaveBeenCalled()
    expect(mockPay).not.toHaveBeenCalled()
  })

  it("the last wrong try ends the top-up before anything is paid", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockRejectedValueOnce(new CardError(0x6983, "VERIFY_PIN"))
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    typePin("1111")
    await act(async () => press(LL.FlashcardV2.topUpCheckPin()))

    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.cardNowBlocked(),
    )
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("a cancelled PIN tap is no error", async () => {
    mockCard = card({ pinState: "set" })
    mockCheckPin.mockRejectedValueOnce(new NfcError.UserCancel())
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    typePin("1234")
    await act(async () => press(LL.FlashcardV2.topUpCheckPin()))
    expect(screen.queryByTestId("topup-error")).toBeNull()
    expect(mockPrepare).not.toHaveBeenCalled()
  })

  it("a failed payment stays on confirm with nothing left the wallet; an unknown one says to check history and retries", async () => {
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))

    mockPay.mockResolvedValueOnce({ record: record(), result: { status: "failed" } })
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentFailed())

    const dispatched = record({ payment: { ...record().payment, dispatched: true } })
    mockPay.mockResolvedValueOnce({ record: dispatched, result: { status: "unknown" } })
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentUnknown())
    // A dispatched payment is retried, never cancelled from here.
    expect(screen.getByText(LL.FlashcardV2.topUpRetry())).toBeTruthy()
    expect(screen.queryByText(LL.FlashcardV2.topUpCancel())).toBeNull()
  })

  it("leaving at confirm before paying drops the quote", async () => {
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    mockCancel.mockResolvedValue(undefined)

    act(() => beforeRemove?.())
    expect(mockCancel).toHaveBeenCalledWith(expect.anything(), "topup-1")
  })

  it("leaving after the payment was dispatched keeps the top-up, whose payment may still land", async () => {
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    const dispatched = record({ payment: { ...record().payment, dispatched: true } })
    mockPay.mockResolvedValueOnce({ record: dispatched, result: { status: "unknown" } })
    await act(async () => press(LL.FlashcardV2.topUpPay()))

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
      fireEvent.press(screen.getByTestId("amount-input"))
      await act(async () => press(LL.FlashcardV2.next()))
      await act(async () => press(LL.FlashcardV2.topUpPay()))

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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))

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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))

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
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())

    await act(async () => press(LL.FlashcardV2.topUpLoad()))

    expect(errorText()).toBe(LL.FlashcardV2.topUpMintUnreachable())
    expect(errorText()).not.toBe(LL.FlashcardV2.cardNotFound())
    // Still on the load, to try again.
    expect(screen.getByTestId("topup-tap")).toBeTruthy()
  })

  it("any other refusal of the load by the engine is not read as no card found either", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ state: "minted", loadStarted: true }))
    renderScreen()
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())

    mockLoad.mockRejectedValueOnce(
      new TopUpError("state", "the mint's word on a proof is missing"),
    )
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpFailed())

    mockLoad.mockRejectedValueOnce(new TopUpError("not-found", "gone"))
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpGone())
  })

  it("a top-up gone from this phone while the mint is asked says so, and not that it is saved", async () => {
    mockMint.mockRejectedValueOnce(
      new TopUpError("not-found", "top-up topup-1 is not saved"),
    )
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))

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

    await waitFor(() =>
      expect(screen.getByText(LL.FlashcardV2.topUpPinTitle())).toBeTruthy(),
    )
    typePin("2468")
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))

    mockPay.mockResolvedValueOnce({ record: record(), result: { status: "failed" } })
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    expect(mockNudge).not.toHaveBeenCalled()

    const dispatched = record({
      payment: { ...record().payment, dispatched: true, everDispatched: true },
    })
    mockPay.mockResolvedValueOnce({ record: dispatched, result: { status: "unknown" } })
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    expect(mockNudge).toHaveBeenCalledTimes(1)
  })

  it("leaving after a refused payment keeps the top-up: only the mint can let it go", async () => {
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    const refused = record({
      payment: { ...record().payment, dispatched: false, everDispatched: true },
    })
    mockPay.mockResolvedValueOnce({ record: refused, result: { status: "failed" } })
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPaymentFailed())
    expect(screen.getByText(LL.FlashcardV2.topUpCancel())).toBeTruthy()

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
    fireEvent.press(screen.getByTestId("amount-input"))
    press(LL.FlashcardV2.next())

    act(() => beforeRemove?.())
    await act(async () => arrive?.(record()))

    expect(mockCancel).toHaveBeenCalledWith(expect.anything(), "topup-1")
    expect(mockFeeFor).not.toHaveBeenCalled()
  })

  it("a quote too close to its expiry to pay again is not paid: start a new top-up", async () => {
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    mockPay.mockResolvedValueOnce({ record: record(), result: { status: "expired" } })
    await act(async () => press(LL.FlashcardV2.topUpPay()))

    expect(screen.getByTestId("topup-refused").props.children).toBe(
      LL.FlashcardV2.topUpInvoiceExpired(),
    )
    expect(mockMint).not.toHaveBeenCalled()
  })

  it("a pay that failed before anything was sent says nothing was paid; after, that it is unknown", async () => {
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))

    mockPay.mockRejectedValueOnce(new Error("Network request failed"))
    mockStoreGet.mockResolvedValueOnce(record())
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    expect(errorText()).toBe(LL.FlashcardV2.topUpPrepareFailed())

    mockPay.mockRejectedValueOnce(new Error("Keychain write failed"))
    mockStoreGet.mockResolvedValueOnce(
      record({
        payment: { ...record().payment, dispatched: true, everDispatched: true },
      }),
    )
    await act(async () => press(LL.FlashcardV2.topUpPay()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))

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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))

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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    typePin("1234")
    await act(async () => press(LL.FlashcardV2.topUpCheckPin()))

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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    // Straight to the quote: no PIN check before paying.
    expect(mockCheckPin).not.toHaveBeenCalled()
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ card: expect.objectContaining({ hasOwner: true }) }),
    )
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
    expect(mockLoad).toHaveBeenCalledWith(expect.anything(), mockCard, undefined)
    await waitFor(() => expect(screen.getByTestId("topup-done")).toBeTruthy())
  })

  it("a card another phone owns, read by a phone with a seed, asks for the PIN before any quote: the read leaves no ownerKeySource when the card refuses the seed's key (flashcard-v2-owner-read.spec)", async () => {
    mockCard = card({ pinState: "set", hasOwner: true, ownerKeySource: undefined })
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    // The PIN step, not the quote: a wrong PIN is found before anything is paid.
    expect(mockPrepare).not.toHaveBeenCalled()
    expect(mockPay).not.toHaveBeenCalled()
    typePin("1234")
    await act(async () => press(LL.FlashcardV2.topUpCheckPin()))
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
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())

    await act(async () => press(LL.FlashcardV2.topUpLoad()))

    // Nothing was written; the PIN is asked for and sent in the next tap.
    await waitFor(() => expect(errorText()).toBe(LL.FlashcardV2.topUpNotOwner()))
    typePin("1234")
    await act(async () => fireEvent.press(screen.getByTestId("topup-pin-submit")))
    expect(mockLoad).toHaveBeenLastCalledWith(expect.anything(), mockCard, "1234")
    await waitFor(() => expect(screen.getByTestId("topup-done")).toBeTruthy())
  })

  it("a top-up made for the card's old software says it needs an update, and loads nothing", async () => {
    mockParams = { topUpId: "topup-1" }
    mockStoreGet.mockResolvedValue(record({ state: "minted", cardFormat: 0 }))
    mockLoad.mockRejectedValueOnce(new TopUpError("needs-update", "kept for a human"))
    await renderSettled()
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.queryByTestId(/^topup-amount-problem/)).toBeNull()
    await act(async () => press(LL.FlashcardV2.next()))
    expect(mockPrepare).toHaveBeenCalled()
  })

  it("still refuses an amount the card has no room for", async () => {
    mockCard = card({ empty: 5 })
    mockEntered = 60_000
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.getByTestId("topup-amount-problem-no-room")).toBeTruthy()
    expect(screen.queryByTestId("topup-amount-problem-over-balance")).toBeNull()
  })

  it("checks the balance when the screen quotes the production mint: a stub set after it mounted is not its own", async () => {
    mockDepsMintUrl = "https://forge.flashapp.me"
    mockEntered = 60_000
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.getByTestId("topup-amount-problem-over-balance")).toBeTruthy()
  })

  it("a release build (__DEV__ false) checks the balance, whatever was set", async () => {
    setDev(false)
    // A release build's card: at forge (the dev mint is no card's mint there).
    mockCard = card()
    mockEntered = 60_000
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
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
    fireEvent.press(screen.getByTestId("amount-input"))

    expect(screen.queryByTestId(/^topup-amount-problem/)).toBeNull()
    expect(screen.getByTestId("topup-slots").props.children).toBe(
      LL.FlashcardV2.topUpSlotsReclaim({ needed: 6, free: 32, reclaim: 32 }),
    )
    await act(async () => press(LL.FlashcardV2.next()))
    // The engine counts them too, as `reclaimable`, never as empty slots.
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        card: { hasOwner: true, major: 2, empty: 0, reclaimable: 32, unit: undefined },
      }),
    )
  })

  it("shows no amount field until the mint has said what the load tap will free: the room is not known before", async () => {
    // The card this exists for: no empty slot, every slot spent and settled.
    mockCard = card({ empty: 0, spent: 32, spentSlots: spentSlots(32) })
    let settle: ((plan: ReclaimPlan) => void) | undefined
    mockReclaimPlanFor.mockReturnValue(
      new Promise<ReclaimPlan>((resolve) => {
        settle = resolve
      }),
    )
    mockEntered = 1000 // six slots
    renderScreen()
    // The unfinished top-ups are read; the plan is still out. A field shown
    // now would say the card has no room, and send the user after a smaller
    // amount, only to change its mind when the mint answers.
    await act(async () => undefined)
    expect(screen.queryByTestId("amount-input")).toBeNull()
    expect(mockAmountInputMounts).toEqual([])
    expect(screen.queryByTestId(/^topup-amount-problem/)).toBeNull()
    // The mint is asked over the network, so the wait is shown in the
    // field's place rather than left as a gap under the unit caption.
    expect(screen.getByTestId("topup-amount-loading")).toBeTruthy()

    await act(async () => settle?.({ reclaimable: 32, settling: 0 }))
    expect(mockAmountInputMounts).toEqual([true])
    expect(screen.queryByTestId("topup-amount-loading")).toBeNull()
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.queryByTestId(/^topup-amount-problem/)).toBeNull()
    expect(screen.getByTestId("topup-slots").props.children).toBe(
      LL.FlashcardV2.topUpSlotsReclaim({ needed: 6, free: 32, reclaim: 32 }),
    )
  })

  it("shows the amount field once a mint that cannot answer has refused: the room is what the card has", async () => {
    mockCard = card({ empty: 5, spent: 20, spentSlots: spentSlots(20) })
    let refuse: ((err: Error) => void) | undefined
    mockReclaimPlanFor.mockReturnValue(
      new Promise<ReclaimPlan>((_, reject) => {
        refuse = reject
      }),
    )
    renderScreen()
    await act(async () => undefined)
    expect(mockAmountInputMounts).toEqual([])
    expect(screen.getByTestId("topup-amount-loading")).toBeTruthy()

    await act(async () => refuse?.(new Error("Network request failed")))
    expect(mockAmountInputMounts).toEqual([true])
    expect(screen.queryByTestId("topup-amount-loading")).toBeNull()
  })

  it("asks the mint about no spent slots on a card with none, or with a top-up to resume", async () => {
    await renderSettled()
    expect(mockReclaimPlanFor).not.toHaveBeenCalled()

    mockParams = { topUpId: "topup-1" }
    mockCard = card({ empty: 0, spent: 32, spentSlots: spentSlots(32) })
    mockStoreGet.mockResolvedValue(record({ state: "minted" }))
    renderScreen()
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    expect(mockReclaimPlanFor).not.toHaveBeenCalled()
  })

  it("a mint that cannot say which spent slots are settled leaves them out of the room", async () => {
    mockCard = card({ empty: 5, spent: 20, spentSlots: spentSlots(20) })
    mockReclaimPlanFor.mockRejectedValue(new Error("Network request failed"))
    mockEntered = 1000
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))

    expect(errorText()).toBe(
      `${LL.FlashcardV2.topUpNoRoomOnCard()} ${LL.FlashcardV2.topUpSlotsSettling({
        count: 3,
      })}`,
    )
    // Still on the load, to try again once they settle.
    expect(screen.getByTestId("topup-tap")).toBeTruthy()
  })

  it("the done step says how many spent slots the load tap freed", async () => {
    mockLoad.mockResolvedValueOnce({
      record: record({ state: "loaded" }),
      reclaim: { reclaimable: 4, settling: 0, cleared: 4, spent: 4 },
    })
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))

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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))

    const note = screen.getByTestId("topup-settling").props.children
    expect(note).toBe(LL.FlashcardV2.topUpSettlingNote({ count: 2 }))
    // The load went through: nothing to try again, unlike the `slots` refusal.
    expect(note).not.toContain("Try again")
    expect(screen.queryByTestId("topup-reclaimed")).toBeNull()

    // A card with nothing spent: the done step says only what was loaded.
    screen.unmount()
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    await act(async () => press(LL.FlashcardV2.topUpPay()))
    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    await act(async () => press(LL.FlashcardV2.topUpLoad()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))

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

    await waitFor(() => expect(screen.getByTestId("topup-tap")).toBeTruthy())
    // Minted where it was paid: forge's client, never the card's mint's.
    expect(mockUseCardTopUp).toHaveBeenLastCalledWith("https://forge.flashapp.me")
    expect(mockMint).toHaveBeenCalledWith(
      expect.objectContaining({ mint: { url: "https://forge.flashapp.me" } }),
      "topup-1",
    )
    expect(screen.queryByTestId("topup-refused")).toBeNull()

    await act(async () => press(LL.FlashcardV2.topUpLoad()))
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
    fireEvent.press(screen.getByTestId("amount-input"))
    expect(screen.queryByTestId("topup-mint-notice")).toBeNull()

    await act(async () => press(LL.FlashcardV2.next()))

    expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy()
    expect(screen.getByTestId("topup-mint-notice").props.children).toBe(
      LL.FlashcardV2.mintNotice({ mint: isolatedMintName(MINIBITS) }),
    )
    expect(screen.getByTestId("topup-till-note")).toBeTruthy()
  })

  it("says nothing of the kind for forge", async () => {
    await renderSettled()
    fireEvent.press(screen.getByTestId("amount-input"))
    await act(async () => press(LL.FlashcardV2.next()))
    expect(screen.getByTestId("topup-confirm-amount")).toBeTruthy()
    expect(screen.queryByTestId("topup-mint-notice")).toBeNull()
    expect(screen.queryByTestId("topup-till-note")).toBeNull()
  })
})
