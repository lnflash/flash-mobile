import AsyncStorage from "@react-native-async-storage/async-storage"
import { NativeModules, Platform } from "react-native"
import notifee from "@notifee/react-native"

import type { TranslationFunctions } from "@app/i18n/i18n-types"
import { checkDeposits } from "@app/live-status/deposit-pass"
import { addPendingChoice } from "@app/live-status/deposit-store"
import { handleDepositEvent } from "@app/live-status/deposit-notifications"
import { readFlights, startFlight } from "@app/live-status/payment-flight"
import {
  claimDeposit,
  claimDepositWithinUsualLimit,
  listUnclaimedDeposits,
} from "@app/utils/breez-sdk"

jest.mock("@app/utils/breez-sdk", () => ({
  listUnclaimedDeposits: jest.fn(),
  claimDeposit: jest.fn(),
  claimDepositWithinUsualLimit: jest.fn(),
}))

jest.mock("@notifee/react-native", () => ({
  __esModule: true,
  default: {
    getNotificationSettings: jest.fn(() => Promise.resolve({ authorizationStatus: 1 })),
    createChannel: jest.fn(() => Promise.resolve("flash_onchain_deposits")),
    displayNotification: jest.fn(() => Promise.resolve("id")),
    cancelNotification: jest.fn(() => Promise.resolve()),
    setNotificationCategories: jest.fn(() => Promise.resolve()),
  },
  AndroidImportance: { HIGH: 4 },
  AndroidVisibility: { PRIVATE: 0 },
  AuthorizationStatus: { AUTHORIZED: 1 },
  EventType: { ACTION_PRESS: 2 },
}))

const strings = new Proxy({}, { get: (_target, name) => () => String(name) })
const LL = { LiveStatus: strings } as unknown as TranslationFunctions

const track = jest.fn(() => Promise.resolve(""))
const isEnabled = jest.fn(() => Promise.resolve(true))
const original = NativeModules.PaymentFlight
const list = listUnclaimedDeposits as jest.Mock
const claim = claimDeposit as jest.Mock
const retry = claimDepositWithinUsualLimit as jest.Mock
const display = notifee.displayNotification as jest.Mock

const feeError = (requiredFeeSats: number) => ({
  tag: "MaxDepositClaimFeeExceeded",
  inner: { requiredFeeSats: BigInt(requiredFeeSats) },
})
const sdkDeposit = (over: Record<string, unknown> = {}) => ({
  txid: "tx1",
  vout: 0,
  amountSats: BigInt(21_554),
  isMature: false,
  claimError: undefined,
  ...over,
})

beforeEach(async () => {
  await AsyncStorage.clear()
  // Not the first pass on this phone (see the first-pass test).
  await AsyncStorage.setItem("flash.deposits.v1", "[]")
  jest.clearAllMocks()
  NativeModules.PaymentFlight = { track, isEnabled }
  Platform.OS = "ios"
})

afterAll(() => {
  NativeModules.PaymentFlight = original
})

describe("checkDeposits", () => {
  it("does nothing while the SDK is not running", async () => {
    list.mockResolvedValue(undefined)
    await checkDeposits({ LL, unlocked: true, now: 1 })
    expect(track).not.toHaveBeenCalled()
    expect(display).not.toHaveBeenCalled()
  })

  it("announces a new deposit and follows it from seen", async () => {
    list.mockResolvedValue([sdkDeposit()])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    const [flight] = await readFlights()
    expect(flight).toMatchObject({ kind: "btc-deposit", depositId: "tx1:0", stage: 1 })
    expect(track).toHaveBeenCalledWith(
      flight.key,
      expect.objectContaining({ direction: 1, choiceLabels: ["claimNow", "wait"] }),
      1,
      0,
      "",
      false,
    )
    expect(display).toHaveBeenCalledTimes(1)
    expect(display.mock.calls[0][0]).toMatchObject({ title: "depositArrivedTitle" })
    // The next pass changes nothing.
    await checkDeposits({ LL, unlocked: true, now: 2 })
    expect(display).toHaveBeenCalledTimes(1)
    expect(await readFlights()).toHaveLength(1)
  })

  it("starts a mature deposit at in a block", async () => {
    list.mockResolvedValue([sdkDeposit({ isMature: true })])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    expect((await readFlights())[0].stage).toBe(2)
  })

  it("gives a receive the person already follows the deposit, not a second status", async () => {
    await startFlight({
      kind: "btc-receive",
      address: "bc1pmine",
      baseline: [],
      attributes: {
        direction: 1,
        amountText: "",
        caption: "c",
        lines: ["w", "0", "1", "2", "3", "ok", "failed", "late", "stale"],
        colors: ["#007856", "#DC2626", "#F59E0B"],
      },
      ask: false,
      now: 0,
    })
    list.mockResolvedValue([sdkDeposit()])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    const flights = await readFlights()
    expect(flights).toHaveLength(1)
    expect(flights[0]).toMatchObject({ kind: "btc-receive", depositId: "tx1:0" })
  })

  it("over the limit: shows the fee with Claim now / Wait, once", async () => {
    list.mockResolvedValue([sdkDeposit({ isMature: true, claimError: feeError(3_120) })])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    const [flight] = await readFlights()
    expect(flight).toMatchObject({ note: "depositFeeNote", choice: true, outcome: 0 })
    expect(track).toHaveBeenLastCalledWith(
      flight.key,
      expect.anything(),
      2,
      0,
      "depositFeeNote",
      true,
    )
    // Only the question is shown, not an arrival notice as well.
    expect(display).toHaveBeenCalledTimes(1)
    expect(display.mock.calls[0][0]).toMatchObject({
      title: "depositFeeTitle",
      data: { depositId: "tx1:0" },
      ios: { categoryId: "flash-deposit-fee" },
    })
    await checkDeposits({ LL, unlocked: true, now: 2 })
    expect(display).toHaveBeenCalledTimes(1)
  })

  it("Claim now from the notification claims at the fee shown, once unlocked", async () => {
    const over = sdkDeposit({ isMature: true, claimError: feeError(3_120) })
    list.mockResolvedValue([over])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    claim.mockResolvedValue({ success: true })
    await handleDepositEvent({
      type: 2,
      detail: {
        notification: { data: { depositId: "tx1:0" } },
        pressAction: { id: "deposit-claim" },
      },
    })
    await checkDeposits({ LL, unlocked: false, now: 2 })
    expect(claim).not.toHaveBeenCalled()
    await checkDeposits({ LL, unlocked: true, now: 3 })
    expect(claim).toHaveBeenCalledTimes(1)
    expect(claim).toHaveBeenCalledWith(over, BigInt(3_120))
    const [flight] = await readFlights()
    expect(flight.note).toBeUndefined()
    expect(flight.choice).toBe(false)
    await checkDeposits({ LL, unlocked: true, now: 4 })
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it("asks again when the fee rose before the claim went through", async () => {
    list.mockResolvedValue([sdkDeposit({ claimError: feeError(3_120) })])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    claim.mockResolvedValue({
      success: false,
      error:
        "The required fee exceeds the maximum allowed. Please specify a higher maxFeeSats.",
    })
    const [flight] = await readFlights()
    await addPendingChoice({ choice: "claim", flightKey: flight.key })
    list.mockResolvedValue([sdkDeposit({ claimError: feeError(5_000) })])
    await checkDeposits({ LL, unlocked: true, now: 2 })
    await checkDeposits({ LL, unlocked: true, now: 3 })
    const asks = display.mock.calls.filter((c) => c[0].title === "depositFeeTitle")
    expect(asks).toHaveLength(2)
  })

  it("Wait from the lock screen keeps the limit and tries again later", async () => {
    list.mockResolvedValue([sdkDeposit({ claimError: feeError(3_120) })])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    const [flight] = await readFlights()
    await addPendingChoice({ choice: "wait", flightKey: flight.key })
    retry.mockResolvedValue({ success: false, feeExceeded: true })
    await checkDeposits({ LL, unlocked: true, now: 2 })
    expect(claim).not.toHaveBeenCalled()
    expect((await readFlights())[0]).toMatchObject({
      note: "depositWaitingNote",
      choice: false,
    })
    await checkDeposits({ LL, unlocked: true, now: 2 + 10 * 60 * 1000 })
    expect(retry).toHaveBeenCalledWith({ txid: "tx1", vout: 0 })
  })

  it("stays quiet about a deposit stuck for another reason", async () => {
    list.mockResolvedValue([sdkDeposit({ claimError: { tag: "MissingUtxo" } })])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    expect(display).not.toHaveBeenCalled()
    expect(await readFlights()).toEqual([])
  })

  it("on the first pass after the update, does not announce old deposits", async () => {
    await AsyncStorage.removeItem("flash.deposits.v1")
    list.mockResolvedValue([sdkDeposit()])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    expect(display).not.toHaveBeenCalled()
    expect(await readFlights()).toEqual([])
    list.mockResolvedValue([sdkDeposit(), sdkDeposit({ txid: "tx2" })])
    await checkDeposits({ LL, unlocked: true, now: 2 })
    expect(display).toHaveBeenCalledTimes(1)
    expect((await readFlights())[0].depositId).toBe("tx2:0")
  })

  it("keeps an answer given while a pass runs", async () => {
    list.mockResolvedValue([sdkDeposit({ claimError: feeError(3_120) })])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    let release: () => void = () => undefined
    list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve([sdkDeposit({ claimError: feeError(3_120) })])
        }),
    )
    const running = checkDeposits({ LL, unlocked: true, now: 2 })
    await addPendingChoice({ choice: "claim", depositId: "tx1:0" })
    release()
    await running
    claim.mockResolvedValue({ success: true })
    await checkDeposits({ LL, unlocked: true, now: 3 })
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it("stays quiet when notifications are off", async () => {
    ;(notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
      authorizationStatus: 0,
    })
    list.mockResolvedValue([sdkDeposit()])
    await checkDeposits({ LL, unlocked: true, now: 1 })
    expect(display).not.toHaveBeenCalled()
  })
})
