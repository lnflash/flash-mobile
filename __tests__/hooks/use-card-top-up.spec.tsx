/**
 * ENG-616: how a top-up's payment answer is read. This mapping decides whether
 * money is treated as paid, failed (nothing left the wallet: a fresh key, and
 * the user is told so) or unknown (never re-sent under a new key; the mint's
 * quote state settles it), so every answer the server can give is pinned
 * here in the server's own shape, codes included (lnflash/flash
 * src/graphql/public/root/mutation/ln-invoice-payment-send.ts,
 * src/graphql/error-map.ts).
 */
import { AppState } from "react-native"
import * as Keychain from "react-native-keychain"
import { act, renderHook, waitFor } from "@testing-library/react-native"

import { PaymentSendResult } from "../../app/graphql/generated"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import {
  TOP_UP_POLL_MS,
  advanceEveryMint,
  nudgeTopUpMinter,
  topUpMint,
  useCardTopUp,
  useTopUpMinter,
  useUnfinishedTopUps,
} from "../../app/hooks/use-card-top-up"
import { cardMintUrl, setCardBridge } from "../../app/utils/cashu-card-bridge"
import type { CardProofSlot } from "../../app/utils/cashu-card"
import {
  PayArgs,
  ReclaimResult,
  reclaimProofKey,
  TopUpError,
  TopUpMintError,
  TopUpRecord,
} from "../../app/utils/cashu-card-topup"

loadLocale("en")

const mockSend = jest.fn()
const mockProbe = jest.fn()
const mockRunCardOperation = jest.fn()
const mockVerifyCardPin = jest.fn()
const mockLoadTopUp = jest.fn()
const mockProofStates = jest.fn()
const mockReclaimVerdicts = jest.fn()
const mockReclaimSpentSlots = jest.fn()
const mockUnfinished = jest.fn()
const mockAdvance = jest.fn()
const mockAdvanceTidies = jest.fn()
const mockCancel = jest.fn()
const mockAllowLoad = jest.fn()
const mockOwnerKeyFor = jest.fn()
const mockSaveOwnerKey = jest.fn()
const mockMarkKeyChanged = jest.fn()
const mockRefreshTipHeader = jest.fn()
const mockLoadHolder3xTap = jest.fn()

jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useCardTopUpInvoicePaymentSendMutation: () => [mockSend],
  useLnUsdInvoiceFeeProbeMutation: () => [mockProbe],
}))
jest.mock("../../app/hooks/useFlashcard", () => ({
  useFlashcard: () => ({ runCardOperation: mockRunCardOperation }),
}))
jest.mock("@app/i18n/i18n-react", () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useI18nContext: () => ({ LL: require("../../app/i18n/i18n-util").i18nObject("en") }),
}))
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  // No navigator here: a focus effect runs once, as on a focused screen.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  useFocusEffect: (effect: () => void) => require("react").useEffect(effect, [effect]),
}))
jest.mock("@app/utils/cashu-card", () => ({
  ...jest.requireActual("@app/utils/cashu-card"),
  verifyCardPin: (...args: unknown[]) => mockVerifyCardPin(...args),
}))
jest.mock("@app/utils/cashu-card-owner", () => ({
  ...jest.requireActual("@app/utils/cashu-card-owner"),
  allowLoad: (...args: unknown[]) => mockAllowLoad(...args),
}))
jest.mock("@app/utils/cashu-card-owner-store", () => ({
  ...jest.requireActual("@app/utils/cashu-card-owner-store"),
  ownerKeyFor: (...args: unknown[]) => mockOwnerKeyFor(...args),
  saveOwnerKey: (...args: unknown[]) => mockSaveOwnerKey(...args),
}))
jest.mock("@app/utils/cashu-card-headers", () => ({
  ...jest.requireActual("@app/utils/cashu-card-headers"),
  refreshTipHeader: (...args: unknown[]) => mockRefreshTipHeader(...args),
}))
jest.mock("@app/utils/cashu-card-topup", () => ({
  ...jest.requireActual("@app/utils/cashu-card-topup"),
  loadTopUp: (...args: unknown[]) => mockLoadTopUp(...args),
  loadHolder3xTap: (...args: unknown[]) => mockLoadHolder3xTap(...args),
  proofStatesForLoad: (...args: unknown[]) => mockProofStates(...args),
  reclaimVerdicts: (...args: unknown[]) => mockReclaimVerdicts(...args),
  reclaimSpentSlots: (...args: unknown[]) => mockReclaimSpentSlots(...args),
  unfinishedTopUps: (...args: unknown[]) => mockUnfinished(...args),
  advanceTopUps: (...args: unknown[]) => mockAdvance(...args),
  advanceTidies: (...args: unknown[]) => mockAdvanceTidies(...args),
  cancelTopUp: (...args: unknown[]) => mockCancel(...args),
  markKeyChanged: (...args: unknown[]) => mockMarkKeyChanged(...args),
}))

const args = (over: Partial<PayArgs> = {}): PayArgs => ({
  walletId: "cash-wallet",
  paymentRequest: "lnbc1000n1mint",
  idempotencyKey: "key-1",
  isRetry: false,
  ...over,
})

const answer = (status: string, errors: { code?: string; message: string }[] = []) =>
  mockSend.mockResolvedValueOnce({ data: { lnInvoicePaymentSend: { status, errors } } })

// The screen hands the hook the card's own mint (ENG-787); here, the app's
// card mint as it is when the hook mounts.
const wallets = [{ id: "cash-wallet" }]
const hook = () =>
  renderHook(() => useCardTopUp(cardMintUrl(), { wallets })).result.current

const KEY_REFUSED = new Error(
  'Variable "$input" got invalid value { walletId: "cash-wallet" }; Field "idempotencyKey" is not defined by type "LnInvoicePaymentInput".',
)

/** What a load tap's reclaim found on a card with no spent slots. */
const NO_RECLAIM: ReclaimResult = { reclaimable: 0, settling: 0, cleared: 0, spent: 0 }
/** A spent slot as the last tap read it. */
const spentSlot = (slot: number): CardProofSlot => ({
  slot,
  status: "spent",
  keysetId: "0059534ce0bfa19a",
  amount: 1,
  // Never all zero: that is a CLEAR_SPENT remnant, not a proof.
  nonce: (slot + 1).toString(16).padStart(64, "0"),
  C: "02" + "ab".repeat(32),
  date: 0,
})
type LoadCard = Parameters<ReturnType<typeof useCardTopUp>["load"]>[1]
/**
 * A card with `spent` spent slots, as the top-up screen hands it to `load`: by
 * default one with no PIN that another phone owns (so it loads with no
 * grant and no PIN).
 */
const cardWith = (spent: number, over: Partial<LoadCard> = {}): LoadCard => ({
  pubkey: "02ab",
  maxSlots: 32,
  spentSlots: Array.from({ length: spent }, (_, i) => spentSlot(i)),
  pinState: "unset",
  sealed: false,
  hasOwner: false,
  ...over,
})

beforeEach(() => {
  jest.clearAllMocks()
  mockAdvance.mockResolvedValue({ waiting: 0 })
  mockAdvanceTidies.mockResolvedValue({ waiting: 0 })
  mockUnfinished.mockResolvedValue([])
  mockReclaimVerdicts.mockResolvedValue(new Map())
  mockReclaimSpentSlots.mockResolvedValue(NO_RECLAIM)
  mockOwnerKeyFor.mockResolvedValue(undefined)
  mockSaveOwnerKey.mockResolvedValue(undefined)
  mockAllowLoad.mockResolvedValue(undefined)
})

describe("useCardTopUp pay", () => {
  it("pays the mint's invoice from the Cash wallet with the key and a memo", async () => {
    answer(PaymentSendResult.Success)
    await expect(hook().deps.pay(args())).resolves.toEqual({ kind: "paid" })
    expect(mockSend).toHaveBeenCalledWith({
      variables: {
        input: {
          walletId: "cash-wallet",
          paymentRequest: "lnbc1000n1mint",
          memo: "eCash Card top-up",
          idempotencyKey: "key-1",
        },
      },
    })
  })

  // The record outlives a sign-out. The server locks an account that names
  // another account's wallet, so the app must not send it.
  const notOwned: [string, { id: string }[] | undefined][] = [
    ["another account's wallet", [{ id: "other-wallet" }]],
    ["any wallet before the account's are read", undefined],
  ]
  notOwned.forEach(([name, owned]) =>
    it(`never sends a payment from ${name}`, async () => {
      const { deps } = renderHook(() => useCardTopUp(cardMintUrl(), { wallets: owned }))
        .result.current
      await expect(deps.pay(args())).resolves.toMatchObject({ kind: "failed" })
      expect(mockSend).not.toHaveBeenCalled()
    }),
  )

  const outcomes: [string, string, { code?: string; message: string }[], unknown][] = [
    [
      "an invoice already paid is paid",
      PaymentSendResult.AlreadyPaid,
      [],
      { kind: "paid" },
    ],
    ["a pending payment is pending", PaymentSendResult.Pending, [], { kind: "pending" }],
    [
      "IBEX refusing for balance is a failure, with the server's reason",
      PaymentSendResult.Failure,
      [{ code: "INSUFFICIENT_BALANCE", message: "Insufficient balance" }],
      { kind: "failed", message: "Insufficient balance" },
    ],
    [
      "the send guard's limit is a failure: refused before the payment ran",
      PaymentSendResult.Failure,
      [
        {
          code: "TRANSACTION_RESTRICTED",
          message: "Cannot transfer more than $1000.00 in 24 hours",
        },
      ],
      {
        kind: "failed",
        message: "Cannot transfer more than $1000.00 in 24 hours",
      },
    ],
    [
      "the send guard's attempt budget is a failure",
      PaymentSendResult.Failure,
      [
        {
          code: "TOO_MANY_REQUEST",
          message: "Too many payment attempts, please wait for a while and try again.",
        },
      ],
      {
        kind: "failed",
        message: "Too many payment attempts, please wait for a while and try again.",
      },
    ],
    [
      "IBEX's own corroborated verdict, with no error attached, is a failure, and definitive: the server caches it under the key",
      PaymentSendResult.Failure,
      [],
      { kind: "failed", definitive: true },
    ],
    [
      "the busy lock on a same-key request still running is unknown, never a failure",
      PaymentSendResult.Failure,
      // flash maps ResourceAttemptsLockServiceError to UnexpectedClientError
      // (src/graphql/error-map.ts, error.ts): this, word for word.
      [
        {
          code: "UNEXPECTED_CLIENT_ERROR",
          message:
            "Unexpected error occurred, please try again or contact support if it persists (code: ResourceAttemptsLockServiceError: Unknown error)",
        },
      ],
      {
        kind: "unknown",
        message:
          "Unexpected error occurred, please try again or contact support if it persists (code: ResourceAttemptsLockServiceError: Unknown error)",
      },
    ],
    [
      "IBEX's generic error is unknown: IBEX may have debited",
      PaymentSendResult.Failure,
      [{ message: "An unexpected error occurred. Please try again later." }],
      {
        kind: "unknown",
        message: "An unexpected error occurred. Please try again later.",
      },
    ],
    [
      "a lock the server could not take is unknown",
      PaymentSendResult.Failure,
      [
        {
          code: "UNKNOWN_CLIENT_ERROR",
          message: "Unknown error occurred (code: UnknownLockServiceError)",
        },
      ],
      {
        kind: "unknown",
        message: "Unknown error occurred (code: UnknownLockServiceError)",
      },
    ],
    [
      "a failure with a reason and no code is unknown",
      PaymentSendResult.Failure,
      [{ message: "Insufficient balance" }],
      { kind: "unknown", message: "Insufficient balance" },
    ],
    [
      "the server replaying this key for other parameters is unknown, never a failure",
      PaymentSendResult.Failure,
      [
        {
          code: "INVALID_INPUT",
          message:
            "This idempotency key was already used for a different payment. Use a new key for a new payment.",
        },
      ],
      {
        kind: "unknown",
        message:
          "This idempotency key was already used for a different payment. Use a new key for a new payment.",
      },
    ],
  ]
  outcomes.forEach(([name, status, errors, expected]) => {
    it(name, async () => {
      answer(status, errors)
      await expect(hook().deps.pay(args())).resolves.toEqual(expected)
    })
  })

  it("an answer with no status is unknown", async () => {
    mockSend.mockResolvedValueOnce({ data: undefined })
    await expect(hook().deps.pay(args())).resolves.toEqual({ kind: "unknown" })
  })

  it("never sends without the key: a server that refuses the field refused this dispatch before it ran", async () => {
    ;[false, true].forEach(() => mockSend.mockRejectedValueOnce(KEY_REFUSED))

    await expect(hook().deps.pay(args())).resolves.toEqual({
      kind: "failed",
      message: KEY_REFUSED.message,
    })
    // On a retry too: the engine, not the wallet, decides what a refused
    // retry means for the dispatch before it.
    await expect(hook().deps.pay(args({ isRetry: true }))).resolves.toMatchObject({
      kind: "failed",
    })
    expect(mockSend).toHaveBeenCalledTimes(2)
    mockSend.mock.calls.forEach(([call]) =>
      expect(call.variables.input.idempotencyKey).toBe("key-1"),
    )
  })

  it("any other thrown error is left to the engine, which reads it as unknown", async () => {
    mockSend.mockRejectedValueOnce(new Error("Network request failed"))
    await expect(hook().deps.pay(args())).rejects.toThrow("Network request failed")
  })
})

describe("useCardTopUp with a development build's card bridge (ENG-634)", () => {
  type Dev = { __DEV__: boolean }
  const setDev = (value: boolean) => {
    ;(globalThis as unknown as Dev).__DEV__ = value
  }
  const BRIDGE = "http://localhost:9876"
  const DEV_MINT = "http://localhost:3338"

  afterEach(() => {
    setDev(true)
    setCardBridge(undefined)
  })

  it("skips the payment, as paid, only with the pay stub on and a dev mint", async () => {
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT, stubPay: true })
    await expect(hook().deps.pay(args())).resolves.toEqual({ kind: "paid" })
    expect(mockSend).not.toHaveBeenCalled()
  })

  it("pays for real with a bridge whose pay stub is off", async () => {
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT, stubPay: false })
    answer(PaymentSendResult.Pending)
    await expect(hook().deps.pay(args())).resolves.toEqual({ kind: "pending" })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("pays for real in a release build, whatever was set", async () => {
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT, stubPay: true })
    setDev(false)
    answer(PaymentSendResult.Pending)
    await expect(hook().deps.pay(args())).resolves.toEqual({ kind: "pending" })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("the stub never pairs with the production mint: such a bridge is refused, and payments stay real", async () => {
    expect(() =>
      setCardBridge({ url: BRIDGE, mintUrl: "https://forge.flashapp.me", stubPay: true }),
    ).toThrow()
    answer(PaymentSendResult.Pending)
    await expect(hook().deps.pay(args())).resolves.toEqual({ kind: "pending" })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("never stubs a production-mint quote when the stub bridge arrives after the screen mounted", async () => {
    const { deps } = hook()
    expect(deps.mint.url).toBe("https://forge.flashapp.me")
    // A dev link sets the stub bridge while the screen is open: its quotes
    // are still forge's, and forge's invoice is paid for real or not at all.
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT, stubPay: true })
    answer(PaymentSendResult.Pending)
    await expect(deps.pay(args())).resolves.toEqual({ kind: "pending" })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("never pays a dev mint's quote for real once the bridge is cleared after the screen mounted", async () => {
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT, stubPay: true })
    const { deps } = hook()
    expect(deps.mint.url).toBe(DEV_MINT)
    setCardBridge(undefined)
    await expect(deps.pay(args())).resolves.toMatchObject({ kind: "failed" })
    expect(mockSend).not.toHaveBeenCalled()
  })

  it("never pays a dev mint's quote for real once the bridge moves to another dev mint", async () => {
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT })
    const { deps } = hook()
    setCardBridge({ url: BRIDGE, mintUrl: "http://localhost:4448", stubPay: true })
    await expect(deps.pay(args())).resolves.toMatchObject({ kind: "failed" })
    expect(mockSend).not.toHaveBeenCalled()
  })

  it("keeps one mint client per mint, and a new one when the dev mint changes", () => {
    const forge = topUpMint(cardMintUrl())
    expect(forge.url).toBe("https://forge.flashapp.me")
    expect(topUpMint(cardMintUrl())).toBe(forge)
    // Two spellings of one mint share its client (ENG-787).
    expect(topUpMint("https://Forge.flashapp.me/")).toBe(forge)
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT })
    const dev = topUpMint(cardMintUrl())
    expect(dev.url).toBe(DEV_MINT)
    expect(topUpMint(cardMintUrl())).toBe(dev)
    setCardBridge(undefined)
    expect(topUpMint(cardMintUrl()).url).toBe("https://forge.flashapp.me")
    // The forge client is still the one it was.
    expect(topUpMint(cardMintUrl())).toBe(forge)
  })

  it("mints at the production mint in a release build, whatever was set", () => {
    setCardBridge({ url: BRIDGE, mintUrl: DEV_MINT })
    setDev(false)
    expect(topUpMint(cardMintUrl()).url).toBe("https://forge.flashapp.me")
    expect(hook().deps.mint.url).toBe("https://forge.flashapp.me")
  })

  // ENG-787: the hook works at the card's own mint, whatever the app's is.
  it("quotes, pays and mints at the card's own mint", () => {
    const { deps } = renderHook(() =>
      useCardTopUp("https://mint.minibits.cash/Bitcoin", { wallets }),
    ).result.current
    expect(deps.mint.url).toBe("https://mint.minibits.cash/Bitcoin")
  })

  it("pays a release build's top-up at a card's own https mint for real: it is no stale dev mint", async () => {
    setDev(false)
    const { deps } = renderHook(() =>
      useCardTopUp("https://mint.minibits.cash/Bitcoin", { wallets }),
    ).result.current
    answer(PaymentSendResult.Pending)
    await expect(deps.pay(args())).resolves.toEqual({ kind: "pending" })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })
})

describe("useCardTopUp feeFor", () => {
  const record = {
    payment: { walletId: "cash-wallet" },
    quote: { request: "lnbc" },
  } as TopUpRecord

  it("returns the Cash wallet's fee for the invoice", async () => {
    mockProbe.mockResolvedValueOnce({
      data: { lnUsdInvoiceFeeProbe: { amount: 0, errors: [] } },
    })
    await expect(hook().feeFor(record)).resolves.toBe(0)
    expect(mockProbe).toHaveBeenCalledWith({
      variables: { input: { walletId: "cash-wallet", paymentRequest: "lnbc" } },
    })
  })

  it("says nothing it cannot back: a probe with errors, or one that throws, gives no fee", async () => {
    mockProbe.mockResolvedValueOnce({
      data: { lnUsdInvoiceFeeProbe: { amount: 3, errors: [{ message: "x" }] } },
    })
    await expect(hook().feeFor(record)).resolves.toBeUndefined()
    mockProbe.mockRejectedValueOnce(new Error("offline"))
    await expect(hook().feeFor(record)).resolves.toBeUndefined()
  })
})

describe("useCardTopUp load, a 3.x card whose key changed", () => {
  const record3 = {
    id: "t3",
    cardPubkey: "02ab",
    mintUrl: "https://mint.test",
    generation: 3,
    loadKey: "03" + "cd".repeat(32),
    keysetId: "00ad",
  } as TopUpRecord

  it("flags the record, keeps it, and still refuses", async () => {
    mockProofStates.mockResolvedValue(new Map())
    mockMarkKeyChanged.mockResolvedValue(undefined)
    mockRunCardOperation.mockRejectedValueOnce(
      new TopUpError("load-key-changed", "changed"),
    )
    const h = hook()
    jest
      .spyOn(h.deps.mint, "keyset")
      .mockResolvedValue({ id: "00ad", unit: "sat", keys: {} })
    await expect(h.load(record3, cardWith(0), "1234")).rejects.toMatchObject({
      reason: "load-key-changed",
    })
    expect(mockMarkKeyChanged).toHaveBeenCalledWith(expect.anything(), "t3")
    expect(mockCancel).not.toHaveBeenCalled()
  })

  it("any other refusal flags nothing", async () => {
    mockProofStates.mockResolvedValue(new Map())
    mockRunCardOperation.mockRejectedValueOnce(new TopUpError("limit", "over"))
    const h = hook()
    jest
      .spyOn(h.deps.mint, "keyset")
      .mockResolvedValue({ id: "00ad", unit: "sat", keys: {} })
    await expect(h.load(record3, cardWith(0), "1234")).rejects.toMatchObject({
      reason: "limit",
    })
    expect(mockMarkKeyChanged).not.toHaveBeenCalled()
  })
})

describe("useCardTopUp load, a 3.x card: the tip header before the tap", () => {
  const record3 = {
    id: "t3",
    cardPubkey: "02ab",
    mintUrl: "https://mint.test",
    generation: 3,
    loadKey: "03" + "cd".repeat(32),
    keysetId: "00ad",
  } as TopUpRecord
  const HEADER = Array.from({ length: 80 }, (_, i) => i)
  let order: string[]

  beforeEach(() => {
    order = []
    mockRefreshTipHeader.mockReset()
    mockLoadHolder3xTap.mockReset()
    mockProofStates.mockResolvedValue(new Map())
    mockRunCardOperation.mockImplementation(async (op) => {
      order.push("tap")
      return op(jest.fn(), jest.fn(), {
        pubkey: record3.cardPubkey,
        version: [3, 2],
      })
    })
    mockLoadHolder3xTap.mockResolvedValue({
      record: record3,
      reclaim: undefined,
      refresh: "refreshed",
    })
  })

  const load3 = async (card: LoadCard) => {
    const h = hook()
    jest
      .spyOn(h.deps.mint, "keyset")
      .mockResolvedValue({ id: "00ad", unit: "sat", keys: {} })
    return h.load(record3, card, "1234")
  }

  it("a card with no owner: the tip is asked for before the tap, and the load tap gets its header", async () => {
    mockRefreshTipHeader.mockImplementation(async () => {
      order.push("tip")
      return { bytes: HEADER }
    })

    await load3({ ...cardWith(0), hasOwner: false })

    expect(order).toEqual(["tip", "tap"])
    expect(mockLoadHolder3xTap).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ header: HEADER, hasOwner: false }),
    )
  })

  it("an owned card asks for no tip and hands no header", async () => {
    await load3({ ...cardWith(0), hasOwner: true })

    expect(mockRefreshTipHeader).not.toHaveBeenCalled()
    expect(mockLoadHolder3xTap.mock.calls[0][2].header).toBeUndefined()
  })

  it("no source answers: the tap still goes on, with no header", async () => {
    mockRefreshTipHeader.mockResolvedValue(undefined)

    await load3({ ...cardWith(0), hasOwner: false })

    expect(mockRunCardOperation).toHaveBeenCalledTimes(1)
    expect(mockLoadHolder3xTap.mock.calls[0][2].header).toBeUndefined()
  })
})

describe("useCardTopUp load", () => {
  const record = {
    id: "t1",
    cardPubkey: "02ab",
    mintUrl: "https://mint.test",
  } as TopUpRecord
  const tapRuns = () =>
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))

  it("asks the mint about each proof before the tap, then runs VERIFY_PIN, the reclaim and the load in the one card session", async () => {
    const order: string[] = []
    const states = new Map([["n1", "SPENT"]])
    mockProofStates.mockImplementation(async () => {
      order.push("mint")
      return states
    })
    mockVerifyCardPin.mockImplementation(async () => order.push("verify"))
    mockReclaimSpentSlots.mockImplementation(async () => {
      order.push("reclaim")
      return NO_RECLAIM
    })
    mockLoadTopUp.mockImplementation(async () => {
      order.push("load")
      return { state: "loaded" }
    })
    mockRunCardOperation.mockImplementation(async (op) => {
      order.push("tap")
      return op("transceive")
    })
    const card = cardWith(0, { pinState: "set" })

    const result = await hook().load(record, card, "1234")

    expect(mockProofStates).toHaveBeenCalledWith(expect.anything(), "t1")
    // A slot-changing tap: the card's last payment is relayed first (ENG-820).
    expect(mockRunCardOperation).toHaveBeenCalledWith(expect.any(Function), "02ab", {
      changesSlots: true,
    })
    expect(mockVerifyCardPin).toHaveBeenCalledWith("transceive", "1234", {
      sealed: false,
      cardPubkey: "02ab",
    })
    expect(mockReclaimSpentSlots).toHaveBeenCalledWith("transceive", {
      maxSlots: 32,
      cardPubkey: record.cardPubkey,
      mintUrl: record.mintUrl,
      verdicts: new Map(),
    })
    expect(mockLoadTopUp).toHaveBeenCalledWith(expect.anything(), {
      id: "t1",
      transceive: "transceive",
      card,
      mintStates: states,
    })
    expect(order).toEqual(["mint", "tap", "verify", "reclaim", "load"])
    expect(result).toEqual({ record: { state: "loaded" }, reclaim: NO_RECLAIM })
  })

  it("hands the reclaim's read of the card to the load, so the tap reads no slot twice", async () => {
    mockProofStates.mockResolvedValue(undefined)
    const inventory = {
      statuses: ["spent", "unspent", ...new Array(30).fill("empty")],
      spent: [spentSlot(0)],
    }
    mockReclaimSpentSlots.mockResolvedValue({
      ...NO_RECLAIM,
      settling: 1,
      spent: 1,
      inventory,
    })
    mockLoadTopUp.mockResolvedValue({ state: "loaded" })
    tapRuns()

    await hook().load(record, cardWith(1))

    expect(mockLoadTopUp).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "t1", transceive: "transceive", inventory }),
    )
  })

  it("sends no VERIFY_PIN to a card without a PIN", async () => {
    mockProofStates.mockResolvedValue(undefined)
    mockLoadTopUp.mockResolvedValue({ state: "loaded" })
    tapRuns()

    await hook().load(record, cardWith(0))
    expect(mockVerifyCardPin).not.toHaveBeenCalled()
  })

  it("a card with no spent slots costs no mint call for the reclaim", async () => {
    mockProofStates.mockResolvedValue(undefined)
    mockLoadTopUp.mockResolvedValue({ state: "loaded" })
    tapRuns()

    await hook().load(record, cardWith(0))
    await hook().load(record, cardWith(0, { spentSlots: undefined }))
    expect(mockReclaimVerdicts).not.toHaveBeenCalled()
    expect(mockReclaimSpentSlots).toHaveBeenCalledTimes(2)
  })

  it("asks the mint about the card's spent slots before the tap, and hands the verdicts to the reclaim", async () => {
    const order: string[] = []
    const verdicts = new Map([[spentSlot(0).nonce, "SPENT"]])
    mockProofStates.mockResolvedValue(undefined)
    mockReclaimVerdicts.mockImplementation(async () => {
      order.push("verdicts")
      return verdicts
    })
    mockReclaimSpentSlots.mockResolvedValue({ ...NO_RECLAIM, cleared: 2, spent: 2 })
    mockLoadTopUp.mockResolvedValue({ state: "loaded" })
    mockRunCardOperation.mockImplementation(async (op) => {
      order.push("tap")
      return op("transceive")
    })
    const card = cardWith(2)

    const result = await hook().load(record, card)

    expect(mockReclaimVerdicts).toHaveBeenCalledWith(
      expect.anything(),
      "02ab",
      card.spentSlots,
    )
    expect(mockReclaimSpentSlots).toHaveBeenCalledWith("transceive", {
      maxSlots: 32,
      cardPubkey: record.cardPubkey,
      mintUrl: record.mintUrl,
      verdicts,
    })
    expect(order).toEqual(["verdicts", "tap"])
    expect(result.reclaim).toEqual({ ...NO_RECLAIM, cleared: 2, spent: 2 })
  })

  it("a mint that cannot say which spent slots are settled costs no tap: the reclaim runs without verdicts, and says what is still settling", async () => {
    mockProofStates.mockResolvedValue(undefined)
    mockReclaimVerdicts.mockRejectedValue(new Error("Network request failed"))
    mockReclaimSpentSlots.mockResolvedValue({ ...NO_RECLAIM, settling: 2, spent: 2 })
    mockLoadTopUp.mockResolvedValue({ state: "loaded" })
    tapRuns()

    const result = await hook().load(record, cardWith(2))

    expect(mockRunCardOperation).toHaveBeenCalledTimes(1)
    expect(mockReclaimSpentSlots).toHaveBeenCalledWith("transceive", {
      maxSlots: 32,
      cardPubkey: record.cardPubkey,
      mintUrl: record.mintUrl,
      verdicts: undefined,
    })
    expect(mockLoadTopUp).toHaveBeenCalledTimes(1)
    expect(result.reclaim).toEqual({ ...NO_RECLAIM, settling: 2, spent: 2 })
  })

  it("a load the engine refuses after the reclaim keeps its reason and carries what the reclaim found", async () => {
    mockProofStates.mockResolvedValue(undefined)
    const reclaim = { ...NO_RECLAIM, settling: 3, spent: 3 }
    mockReclaimSpentSlots.mockResolvedValue(reclaim)
    mockLoadTopUp.mockRejectedValue(new TopUpError("slots", "no room"))
    tapRuns()

    await expect(hook().load(record, cardWith(3))).rejects.toMatchObject({
      reason: "slots",
      message: "no room",
      reclaim,
    })
  })

  it("rethrows the engine's own error, so its stack still names the check that refused", async () => {
    mockProofStates.mockResolvedValue(undefined)
    const reclaim = { ...NO_RECLAIM, settling: 3, spent: 3 }
    mockReclaimSpentSlots.mockResolvedValue(reclaim)
    const refused = new TopUpError("slots", "no room")
    mockLoadTopUp.mockRejectedValue(refused)
    tapRuns()

    await expect(hook().load(record, cardWith(3))).rejects.toBe(refused)
    expect(refused.reclaim).toBe(reclaim)
  })

  it("anything else the tap throws is left as it is", async () => {
    mockProofStates.mockResolvedValue(undefined)
    mockLoadTopUp.mockRejectedValue(new Error("Tag was lost"))
    tapRuns()

    await expect(hook().load(record, cardWith(3))).rejects.toThrow("Tag was lost")
  })

  it("no tap when the mint cannot be asked about a resumed load's proofs, and the failure says the mint, not the card", async () => {
    const failures = [
      new Error("Network request failed"),
      new TopUpMintError("the mint gave no known state for proof 02ab"),
    ]
    for (const failure of failures) {
      mockProofStates.mockRejectedValueOnce(failure)
      await expect(hook().load(record, cardWith(2))).rejects.toMatchObject({
        reason: "mint-unreachable",
      })
    }
    expect(mockRunCardOperation).not.toHaveBeenCalled()
    // The spent slots were never asked about: that question comes after.
    expect(mockReclaimVerdicts).not.toHaveBeenCalled()
  })

  it("keeps the engine's own refusal before the tap as it is", async () => {
    mockProofStates.mockRejectedValueOnce(
      new TopUpError("not-found", "top-up t1 is not saved"),
    )

    await expect(hook().load(record, cardWith(0))).rejects.toMatchObject({
      reason: "not-found",
    })
    expect(mockRunCardOperation).not.toHaveBeenCalled()
  })
})

describe("useCardTopUp load, card protocol 2.0: the owner's grant (ENG-675)", () => {
  const record = {
    id: "t1",
    cardPubkey: "02ab",
    mintUrl: "https://mint.test",
  } as TopUpRecord
  const OWNER = { privateKey: "42".repeat(32), source: "seed", saved: false }

  beforeEach(() => {
    mockProofStates.mockResolvedValue(undefined)
    mockLoadTopUp.mockResolvedValue({ state: "loaded" })
  })

  it("the owner's phone sends ALLOW_LOAD, then the reclaim and the load, all in the one tap, and no PIN", async () => {
    const order: string[] = []
    mockOwnerKeyFor.mockImplementation(async () => {
      order.push("key")
      return OWNER
    })
    mockAllowLoad.mockImplementation(async () => order.push("grant"))
    mockReclaimSpentSlots.mockImplementation(async () => {
      order.push("reclaim")
      return NO_RECLAIM
    })
    mockLoadTopUp.mockImplementation(async () => {
      order.push("load")
      return { state: "loaded" }
    })
    mockRunCardOperation.mockImplementation(async (op) => {
      order.push("tap")
      return op("transceive")
    })

    await hook().load(record, cardWith(0, { hasOwner: true, pinState: "set" }), "1234")

    // The key is found before the tap (a seed's derivation takes a moment);
    // the grant is per tap, so it and the load share one.
    expect(order).toEqual(["key", "tap", "grant", "reclaim", "load"])
    expect(mockRunCardOperation).toHaveBeenCalledTimes(1)
    expect(mockAllowLoad).toHaveBeenCalledWith("transceive", expect.any(Function))
    expect(mockVerifyCardPin).not.toHaveBeenCalled()
    expect(mockOwnerKeyFor).toHaveBeenCalledWith("02ab")
    // A seed-derived key the card took is saved for next time.
    expect(mockSaveOwnerKey).toHaveBeenCalledWith("02ab", OWNER)
  })

  it("a grant refused (6A91: not this phone's card) falls back to the PIN in the same tap", async () => {
    mockOwnerKeyFor.mockResolvedValue(OWNER)
    const { CardError } = jest.requireActual("@app/utils/cashu-card")
    mockAllowLoad.mockRejectedValue(new CardError(0x6a91, "ALLOW_LOAD"))
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))

    await hook().load(record, cardWith(0, { hasOwner: true, pinState: "set" }), "1234")

    expect(mockVerifyCardPin).toHaveBeenCalledWith(
      "transceive",
      "1234",
      expect.anything(),
    )
    expect(mockLoadTopUp).toHaveBeenCalledTimes(1)
    expect(mockSaveOwnerKey).not.toHaveBeenCalled()
  })

  it("a grant refused with no PIN to fall back to stops before any load APDU: the screen asks for the PIN", async () => {
    mockOwnerKeyFor.mockResolvedValue(OWNER)
    const { CardError } = jest.requireActual("@app/utils/cashu-card")
    mockAllowLoad.mockRejectedValue(new CardError(0x6a91, "ALLOW_LOAD"))
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))

    await expect(
      hook().load(record, cardWith(0, { hasOwner: true, pinState: "set" })),
    ).rejects.toMatchObject({ reason: "not-owner" })
    expect(mockReclaimSpentSlots).not.toHaveBeenCalled()
    expect(mockLoadTopUp).not.toHaveBeenCalled()
  })

  it("a card with no PIN that another phone owns loads with no grant and no PIN", async () => {
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))
    await hook().load(record, cardWith(0, { hasOwner: true, pinState: "unset" }))
    expect(mockAllowLoad).not.toHaveBeenCalled()
    expect(mockVerifyCardPin).not.toHaveBeenCalled()
    expect(mockLoadTopUp).toHaveBeenCalledTimes(1)
  })

  it("a card that leaves during ALLOW_LOAD is a lost tap: no PIN fallback, nothing loaded", async () => {
    mockOwnerKeyFor.mockResolvedValue(OWNER)
    mockAllowLoad.mockRejectedValue(new Error("Tag was lost"))
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))

    await expect(
      hook().load(record, cardWith(0, { hasOwner: true, pinState: "set" }), "1234"),
    ).rejects.toThrow("Tag was lost")
    expect(mockVerifyCardPin).not.toHaveBeenCalled()
    expect(mockLoadTopUp).not.toHaveBeenCalled()
  })

  it("never retries a load: a load that fails is thrown, once", async () => {
    mockOwnerKeyFor.mockResolvedValue(OWNER)
    mockLoadTopUp.mockRejectedValue(new Error("Tag was lost"))
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))

    await expect(hook().load(record, cardWith(0, { hasOwner: true }))).rejects.toThrow(
      "Tag was lost",
    )
    expect(mockLoadTopUp).toHaveBeenCalledTimes(1)
    expect(mockRunCardOperation).toHaveBeenCalledTimes(1)
  })

  it("asks for no owner key for a card with no owner", async () => {
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))
    await hook().load(record, cardWith(0))
    expect(mockOwnerKeyFor).not.toHaveBeenCalled()
  })

  it("checkPin sends VERIFY_PIN in the form the card takes", async () => {
    mockRunCardOperation.mockImplementation(async (op) => op("transceive"))
    await hook().checkPin({ pubkey: "02ab", sealed: true }, "1234")
    expect(mockVerifyCardPin).toHaveBeenCalledWith("transceive", "1234", {
      sealed: true,
      cardPubkey: "02ab",
    })
    // Before anything is paid, a card whose last payment cannot be settled
    // takes no top-up (ENG-820).
    expect(mockRunCardOperation).toHaveBeenCalledWith(expect.any(Function), "02ab", {
      changesSlots: true,
    })
  })
})

describe("useCardTopUp reclaimPlanFor", () => {
  it("plans nothing for a card with no spent slots, without asking the mint", async () => {
    await expect(hook().reclaimPlanFor(cardWith(0))).resolves.toEqual({
      reclaimable: 0,
      settling: 0,
    })
    await expect(
      hook().reclaimPlanFor({ pubkey: "02ab", spentSlots: undefined }),
    ).resolves.toEqual({ reclaimable: 0, settling: 0 })
    expect(mockReclaimVerdicts).not.toHaveBeenCalled()
  })

  it("asks the mint about the spent slots and counts every one as room only when all are settled", async () => {
    const card = cardWith(2)
    const [a, b] = card.spentSlots ?? []
    mockReclaimVerdicts.mockResolvedValueOnce(
      new Map([
        [reclaimProofKey(hook().deps.mint.url, "02ab", a), "SPENT"],
        [reclaimProofKey(hook().deps.mint.url, "02ab", b), "SPENT"],
      ]),
    )
    await expect(hook().reclaimPlanFor(card)).resolves.toEqual({
      reclaimable: 2,
      settling: 0,
    })
    expect(mockReclaimVerdicts).toHaveBeenCalledWith(
      expect.anything(),
      "02ab",
      card.spentSlots,
    )

    mockReclaimVerdicts.mockResolvedValueOnce(
      new Map([
        [reclaimProofKey(hook().deps.mint.url, "02ab", a), "SPENT"],
        [reclaimProofKey(hook().deps.mint.url, "02ab", b), "PENDING"],
      ]),
    )
    await expect(hook().reclaimPlanFor(card)).resolves.toEqual({
      reclaimable: 0,
      settling: 1,
    })
  })

  it("a mint that cannot be asked leaves every spent slot settling", async () => {
    mockReclaimVerdicts.mockRejectedValueOnce(new Error("Network request failed"))
    await expect(hook().reclaimPlanFor(cardWith(3))).resolves.toEqual({
      reclaimable: 0,
      settling: 3,
    })
  })
})

describe("useUnfinishedTopUps", () => {
  const saved = { id: "t1", cardPubkey: "02ab" } as TopUpRecord

  it("lists at once, lets the mint have its say (mint what landed, drop what never can), then lists again", async () => {
    mockUnfinished.mockResolvedValueOnce([saved]).mockResolvedValueOnce([])
    const { result } = renderHook(() => useUnfinishedTopUps("02ab"))

    await waitFor(() => expect(mockUnfinished).toHaveBeenCalledTimes(2))
    expect(mockAdvance).toHaveBeenCalledTimes(1)
    expect(mockAdvance.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockUnfinished.mock.invocationCallOrder[0],
    )
    await waitFor(() => expect(result.current.records).toEqual([]))
  })

  it("dismiss drops a top-up only through cancelTopUp, which asks the mint", async () => {
    mockUnfinished.mockResolvedValue([saved])
    mockCancel.mockResolvedValueOnce(undefined)
    const { result } = renderHook(() => useUnfinishedTopUps("02ab"))
    await waitFor(() => expect(result.current.records).toEqual([saved]))

    await act(async () => result.current.dismiss("t1"))

    expect(mockCancel).toHaveBeenCalledWith(expect.anything(), "t1")
    expect(result.current.records).toEqual([])
  })

  it("a dismiss the engine refuses keeps the top-up, and reads the top-ups again the same way", async () => {
    mockUnfinished.mockResolvedValue([saved])
    const { result } = renderHook(() => useUnfinishedTopUps("02ab"))
    await waitFor(() => expect(mockUnfinished).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.records).toEqual([saved]))
    // The mint holds its payment: the engine saved it as paid on the way.
    const paid = { ...saved, state: "paid" } as TopUpRecord
    mockUnfinished.mockResolvedValue([paid])
    mockCancel.mockRejectedValueOnce(new Error("the mint holds this top-up's payment"))

    await act(async () => {
      await expect(result.current.dismiss("t1")).rejects.toThrow("the mint holds")
    })

    await waitFor(() => expect(result.current.records).toEqual([paid]))
    expect(mockUnfinished).toHaveBeenCalledTimes(4)
    expect(mockAdvance).toHaveBeenCalledTimes(2)
  })
})

describe("useTopUpMinter", () => {
  it("asks the mint at launch, on a nudge and on a return to the foreground, and not after unmount", async () => {
    let onChange: ((state: string) => void) | undefined
    const remove = jest.fn()
    const listen = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_event, handler) => {
        onChange = handler as (state: string) => void
        return { remove } as unknown as ReturnType<typeof AppState.addEventListener>
      })
    try {
      const { unmount } = renderHook(() => useTopUpMinter())
      await waitFor(() => expect(mockAdvance).toHaveBeenCalledTimes(1))

      nudgeTopUpMinter()
      await waitFor(() => expect(mockAdvance).toHaveBeenCalledTimes(2))

      act(() => onChange?.("active"))
      await waitFor(() => expect(mockAdvance).toHaveBeenCalledTimes(3))

      unmount()
      expect(remove).toHaveBeenCalled()
      nudgeTopUpMinter()
      await Promise.resolve()
      expect(mockAdvance).toHaveBeenCalledTimes(3)
    } finally {
      listen.mockRestore()
    }
  })

  it("swaps a card tidy the card signed beside the top-ups, without the card (ENG-702), and a tidy that fails stops nothing", async () => {
    mockAdvance.mockResolvedValue({ waiting: 0 })
    mockAdvanceTidies.mockRejectedValueOnce(new Error("Network request failed"))
    const listen = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation(
        () =>
          ({ remove: jest.fn() } as unknown as ReturnType<
            typeof AppState.addEventListener
          >),
      )
    try {
      const { unmount } = renderHook(() => useTopUpMinter())
      await waitFor(() => expect(mockAdvanceTidies).toHaveBeenCalledTimes(1))
      expect(mockAdvanceTidies.mock.calls[0][0]).toMatchObject({
        mint: expect.anything(),
        store: expect.anything(),
      })
      nudgeTopUpMinter()
      await waitFor(() => expect(mockAdvanceTidies).toHaveBeenCalledTimes(2))
      expect(mockAdvance).toHaveBeenCalledTimes(2)
      unmount()
    } finally {
      listen.mockRestore()
    }
  })

  it("keeps the poll armed while a card tidy stays signed, with no top-up waiting: its swap is still owed (ENG-702)", async () => {
    jest.useFakeTimers()
    // In the foreground: the poll is armed only there.
    const foreground = Object.getOwnPropertyDescriptor(AppState, "currentState")
    Object.defineProperty(AppState, "currentState", {
      configurable: true,
      get: () => "active",
    })
    const listen = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation(
        () =>
          ({ remove: jest.fn() } as unknown as ReturnType<
            typeof AppState.addEventListener
          >),
      )
    // No top-up waits; the tidy's swap is refused by the network once, so it
    // is still signed after the first pass, and swapped by the second.
    mockAdvance.mockResolvedValue({ waiting: 0 })
    mockAdvanceTidies
      .mockResolvedValueOnce({ waiting: 1 })
      .mockResolvedValue({ waiting: 0 })
    const settle = () =>
      act(async () => {
        for (let i = 0; i < 10; i += 1) await Promise.resolve()
      })
    try {
      const { unmount } = renderHook(() => useTopUpMinter())
      await settle()
      expect(mockAdvanceTidies).toHaveBeenCalledTimes(1)

      // The signed tidy armed the poll: the next pass comes without a nudge.
      act(() => {
        jest.advanceTimersByTime(TOP_UP_POLL_MS)
      })
      await settle()
      expect(mockAdvanceTidies).toHaveBeenCalledTimes(2)

      // Swapped: nothing waits, and the poll stops.
      act(() => {
        jest.advanceTimersByTime(TOP_UP_POLL_MS * 3)
      })
      await settle()
      expect(mockAdvanceTidies).toHaveBeenCalledTimes(2)
      unmount()
    } finally {
      listen.mockRestore()
      if (foreground) Object.defineProperty(AppState, "currentState", foreground)
      jest.useRealTimers()
    }
  })
})

// ENG-787: each card's top-ups and tidies live at its own mint.
describe("advanceEveryMint", () => {
  const MINIBITS = "https://mint.minibits.cash/Bitcoin"
  const MACADAMIA = "https://mint.macadamia.cash"
  const saved = (id: string, mintUrl: string, state: TopUpRecord["state"]) =>
    ({
      version: 2,
      cardFormat: 4,
      id,
      cardPubkey: "02ab",
      mintUrl,
      unit: "sat",
      amount: 100,
      keysetId: "0059534ce0bfa19a",
      quote: { id: `q-${id}`, request: "lnbc", expiry: null, quotedAt: 1, lifeMs: null },
      outputs: [],
      payment: {
        walletId: "cash",
        idempotencyKey: id,
        dispatched: true,
        everDispatched: true,
      },
      loadStarted: false,
      state,
      createdAt: 1,
      updatedAt: 1,
    } as unknown as TopUpRecord)
  const signedTidy = (id: string, mintUrl: string) => ({
    kind: "tidy",
    version: 1,
    id,
    cardPubkey: "02ab",
    mintUrl,
    keysetId: "0059534ce0bfa19a",
    fee: 0,
    inputs: [],
    outputs: [{ amount: 1 }],
    signature: "33".repeat(64),
    loadStarted: false,
    state: "signed",
    createdAt: 1,
    updatedAt: 1,
  })
  const seed = (records: unknown[]) =>
    Keychain.setInternetCredentials(
      "flashcard-v2-topups",
      "topups",
      JSON.stringify({ format: 3, records }),
    )
  const mintsAsked = (mock: jest.Mock) =>
    mock.mock.calls.map(([deps]) => (deps as { mint: { url: string } }).mint.url)

  afterEach(async () => {
    await Keychain.resetInternetCredentials({ server: "flashcard-v2-topups" })
  })

  it("asks every mint with work, each through its own client, and forge always", async () => {
    await seed([
      saved("a", MINIBITS, "paid"),
      saved("b", `${MINIBITS}/`, "quoted"),
      saved("c", "https://forge.flashapp.me", "loaded"),
      signedTidy("t", MACADAMIA),
    ])
    mockAdvance.mockResolvedValue({ waiting: 1 })
    mockAdvanceTidies.mockResolvedValue({ waiting: 0 })

    await expect(advanceEveryMint()).resolves.toEqual({ waiting: 3 })

    expect(mintsAsked(mockAdvance).sort()).toEqual(
      ["https://forge.flashapp.me", MACADAMIA, MINIBITS].sort(),
    )
    expect(mintsAsked(mockAdvanceTidies).sort()).toEqual(
      ["https://forge.flashapp.me", MACADAMIA, MINIBITS].sort(),
    )
  })

  it("a mint that throws holds up no other mint", async () => {
    await seed([saved("a", MINIBITS, "paid"), saved("b", MACADAMIA, "paid")])
    mockAdvance.mockImplementation(async (deps: { mint: { url: string } }) => {
      if (deps.mint.url === MINIBITS) throw new Error("Network request failed")
      return { waiting: 1 }
    })
    mockAdvanceTidies.mockImplementation(async (deps: { mint: { url: string } }) => {
      if (deps.mint.url === MINIBITS) throw new Error("Network request failed")
      return { waiting: 0 }
    })

    await expect(advanceEveryMint()).resolves.toEqual({ waiting: 2 })
    expect(mintsAsked(mockAdvance)).toContain(MACADAMIA)
    expect(mintsAsked(mockAdvanceTidies)).toContain(MACADAMIA)
  })

  it("still mints a paid top-up at a mint off the fund list: the fence gates starting one, never finishing", async () => {
    await seed([saved("a", MACADAMIA, "paid")])
    await advanceEveryMint()
    expect(mintsAsked(mockAdvance)).toContain(MACADAMIA)
  })

  it("rejects when the store cannot be read, asking no mint", async () => {
    await Keychain.setInternetCredentials("flashcard-v2-topups", "topups", "not json")
    await expect(advanceEveryMint()).rejects.toThrow()
    expect(mockAdvance).not.toHaveBeenCalled()
  })

  it("is what the app's minter runs on each pass", async () => {
    await seed([saved("a", MINIBITS, "paid")])
    const listen = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation(
        () =>
          ({ remove: jest.fn() } as unknown as ReturnType<
            typeof AppState.addEventListener
          >),
      )
    try {
      const { unmount } = renderHook(() => useTopUpMinter())
      await waitFor(() => expect(mintsAsked(mockAdvance)).toContain(MINIBITS))
      unmount()
    } finally {
      listen.mockRestore()
    }
  })
})

describe("useUnfinishedTopUps at the card's own mint (ENG-787)", () => {
  it("dismisses through the mint that issued the top-up", async () => {
    const atMinibits = {
      id: "t1",
      cardPubkey: "02ab",
      mintUrl: "https://mint.minibits.cash/Bitcoin",
    } as TopUpRecord
    mockUnfinished.mockResolvedValue([atMinibits])
    mockCancel.mockResolvedValueOnce(undefined)
    const { result } = renderHook(() => useUnfinishedTopUps("02ab"))
    await waitFor(() => expect(result.current.records).toEqual([atMinibits]))

    await act(async () => result.current.dismiss("t1"))

    expect(mockCancel).toHaveBeenCalledWith(
      expect.objectContaining({
        mint: expect.objectContaining({ url: "https://mint.minibits.cash/Bitcoin" }),
      }),
      "t1",
    )
  })
})
