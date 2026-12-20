// One pass over the Bitcoin Account's unclaimed deposits: announce new ones,
// follow them on the lock screen, ask about a claim fee over the usual limit,
// and act on the person's answer. Run by DepositWatcher (deposit-watcher.tsx);
// apart from the SDK and the notifications, it is plain code the tests run.
import type { DepositInfo } from "@breeztech/breez-sdk-spark-react-native"

import type { TranslationFunctions } from "@app/i18n/i18n-types"
import {
  claimDeposit,
  claimDepositWithinUsualLimit,
  listUnclaimedDeposits,
} from "@app/utils/breez-sdk"

import {
  claimSent,
  feeRoseAfterChoice,
  planDeposits,
  recordChoice,
  type DepositMemo,
  type DepositSeen,
  type DepositStep,
} from "./deposit-alerts"
import {
  clearDepositFeeNotice,
  notifyDepositArrived,
  notifyDepositFee,
} from "./deposit-notifications"
import {
  choiceDepositId,
  readMemos,
  dropPendingChoices,
  peekPendingChoices,
  writeMemos,
  type PendingChoice,
} from "./deposit-store"
import { toDepositView } from "./deposit-view"
import { depositAttributes, satsText } from "./flight-labels"
import {
  bindWaitingReceive,
  readFlights,
  setFlightNote,
  startFlight,
} from "./payment-flight"

const toSeen = (deposit: DepositInfo): DepositSeen => {
  const view = toDepositView(deposit)
  return {
    id: view.id,
    sats: view.sats,
    isMature: view.isMature,
    feeSats: view.feeSats,
    otherError: view.claimFailed,
  }
}

type PassInput = { LL: TranslationFunctions; unlocked: boolean; now?: number }

/** Applies the answers given outside the app since the last pass. */
const applyPendingChoices = async ({
  LL,
  memos,
  pending,
  now,
}: {
  LL: TranslationFunctions
  memos: DepositMemo[] | null
  pending: PendingChoice[]
  now: number
}): Promise<DepositMemo[] | null> => {
  if (memos === null) return null
  let next = memos
  const known = pending
    .map((choice) => ({ choice, id: choiceDepositId(choice, memos) }))
    .filter((entry): entry is { choice: PendingChoice; id: string } => Boolean(entry.id))
  for (const { choice, id } of known) {
    next = recordChoice(next, id, choice.choice, now)
    const memo = next.find((m) => m.id === id)
    await clearDepositFeeNotice(id)
    if (choice.choice === "wait" && memo?.flightKey) {
      await setFlightNote(memo.flightKey, LL.LiveStatus.depositWaitingNote(), false, now)
    }
  }
  return next
}

/** What one pass works with; the steps update `memos`. */
type Pass = {
  LL: TranslationFunctions
  unlocked: boolean
  now: number
  memos: DepositMemo[]
  infoById: Map<string, DepositInfo>
  /** Deposits asked about in this pass: they get no arrival notice as well. */
  asked: Set<string>
}

const keyOf = (pass: Pass, id: string): string | undefined =>
  pass.memos.find((m) => m.id === id)?.flightKey

const note = (pass: Pass, id: string, text: string | undefined) => {
  const key = keyOf(pass, id)
  return key ? setFlightNote(key, text, false, pass.now) : Promise.resolve(undefined)
}

const announce = async (pass: Pass, deposit: DepositSeen): Promise<void> => {
  let key = await bindWaitingReceive(deposit.id)
  if (!key) {
    const result = await startFlight({
      kind: "btc-deposit",
      address: deposit.id,
      depositId: deposit.id,
      sats: deposit.sats,
      stage: deposit.isMature ? 2 : 1,
      attributes: depositAttributes(pass.LL, deposit.sats),
      ask: false,
      now: pass.now,
    })
    if (result === "following") {
      key = (await readFlights()).find((f) => f.depositId === deposit.id)?.key
    }
  }
  if (key) {
    const flightKey = key
    pass.memos = pass.memos.map((m) => (m.id === deposit.id ? { ...m, flightKey } : m))
  }
  if (!pass.asked.has(deposit.id)) await notifyDepositArrived(pass.LL, deposit)
}

const askFee = async (pass: Pass, deposit: DepositSeen, feeSats: number) => {
  const fee = pass.LL.LiveStatus.depositFeeNote({ fee: satsText(pass.LL, feeSats) })
  const key = keyOf(pass, deposit.id)
  if (key) await setFlightNote(key, fee, true, pass.now)
  await notifyDepositFee(pass.LL, deposit, feeSats)
}

/** Claim now: pays at most the fee the person saw. Waits for the PIN or biometric gate. */
const claimAgreed = async (pass: Pass, deposit: DepositSeen, feeSats: number) => {
  const info = pass.infoById.get(deposit.id)
  if (!pass.unlocked || !info) return
  const s = pass.LL.LiveStatus
  await note(pass, deposit.id, s.depositClaimingNote())
  const result = await claimDeposit(info, BigInt(feeSats))
  if (!result.success && result.error?.includes("exceeds the maximum")) {
    // The fee rose past what the person agreed to: ask again.
    pass.memos = feeRoseAfterChoice(pass.memos, deposit.id)
    return
  }
  pass.memos = claimSent(pass.memos, deposit.id, pass.now)
  await note(pass, deposit.id, result.success ? undefined : s.depositClaimFailedNote())
}

/** Wait: try again within the usual limit, so it goes through once fees drop. */
const retryWithinLimit = async (pass: Pass, deposit: DepositSeen) => {
  const [txid, vout] = deposit.id.split(":")
  const result = await claimDepositWithinUsualLimit({ txid, vout: Number(vout) })
  if (result.success) await note(pass, deposit.id, undefined)
}

const runStep = (pass: Pass, step: DepositStep): Promise<void> => {
  switch (step.kind) {
    case "announce":
      return announce(pass, step.deposit)
    case "ask-fee":
      return askFee(pass, step.deposit, step.feeSats)
    case "claim":
      return claimAgreed(pass, step.deposit, step.feeSats)
    default:
      return retryWithinLimit(pass, step.deposit)
  }
}

/** One pass over the unclaimed deposits. */
export const checkDeposits = async ({
  LL,
  unlocked,
  now = Date.now(),
}: PassInput): Promise<void> => {
  const deposits = await listUnclaimedDeposits()
  // The SDK is not running yet: try again on the next pass.
  if (!deposits) return
  const seen = deposits.map(toSeen)
  const pending = await peekPendingChoices()
  const memos = await applyPendingChoices({ LL, memos: await readMemos(), pending, now })
  const plan = planDeposits(seen, memos, now)
  const pass: Pass = {
    LL,
    unlocked,
    now,
    memos: plan.memos,
    infoById: new Map(deposits.map((d, i) => [seen[i].id, d])),
    asked: new Set(
      plan.steps.filter((step) => step.kind === "ask-fee").map((step) => step.deposit.id),
    ),
  }
  for (const step of plan.steps) {
    try {
      await runStep(pass, step)
    } catch {
      // A failed step is tried again on a later pass where the plan allows.
    }
  }
  await writeMemos(pass.memos)
  // Only once the answers are saved in the memos.
  await dropPendingChoices(pending)
}
