// What Flash does about each Bitcoin Account deposit that is not yet in the
// wallet: tell the person once when it arrives, follow it on the lock screen,
// and, when the claim fee is over the usual limit, ask once whether to claim
// now (paying that fee) or wait. Pure, so it runs under plain jest; the
// deposit watcher (deposit-watcher.tsx) carries the steps out.
//
// Owner's rule (2026-12-20): keep the SDK's usual fee limit. Past it, ask the
// person, showing the fee. The refund stays on the unclaimed-deposits screen.

/** One unclaimed deposit, as the watcher reads it from the Spark SDK. */
export type DepositSeen = {
  /** "txid:vout" */
  id: string
  sats: number
  isMature: boolean
  /** The claim fee, in sats, when the SDK held back because it is over the limit. */
  feeSats?: number
  /** Any other claim error (a missing UTXO, a generic failure). */
  otherError: boolean
}

export type DepositChoice = "wait" | "claim"

/** What Flash remembers about one deposit, between passes and restarts. */
export type DepositMemo = {
  id: string
  firstSeenAt: number
  /** The live status that follows it, if one could start. */
  flightKey?: string
  /** The over-limit fee last put to the person. */
  askedFeeSats?: number
  choice?: DepositChoice
  /** With choice "claim": the fee the person agreed to pay. */
  agreedFeeSats?: number
  /** With choice "wait": when Flash last tried to claim within the usual limit. */
  lastRetryAt?: number
  /** When the deposit was last seen unclaimed. */
  lastSeenAt: number
}

export type DepositStep =
  /** New deposit: notify once and start its live status. */
  | { kind: "announce"; deposit: DepositSeen }
  /** The fee is over the limit: show it and ask Claim now or Wait. */
  | { kind: "ask-fee"; deposit: DepositSeen; feeSats: number }
  /** The person chose Claim now: claim, paying at most the fee they saw. */
  | { kind: "claim"; deposit: DepositSeen; feeSats: number }
  /** The person chose Wait: try again within the usual limit. */
  | { kind: "retry"; deposit: DepositSeen }

/** While waiting, Flash tries a claim within the usual limit this often. */
export const RETRY_EVERY_MS = 10 * 60 * 1000
/** A deposit gone from the unclaimed list is forgotten after this long. */
export const FORGET_AFTER_MS = 7 * 24 * 60 * 60 * 1000
/** At most this many arrival notifications in one pass. */
export const MAX_ANNOUNCE_PER_PASS = 3

export type DepositPlan = { steps: DepositStep[]; memos: DepositMemo[] }

/** What a fee over the limit calls for now. Updates `memo` in place. */
const feeStep = (
  deposit: DepositSeen,
  memo: DepositMemo,
  now: number,
): DepositStep | undefined => {
  const fee = deposit.feeSats
  if (fee === undefined || deposit.otherError) return undefined
  if (memo.choice === "claim" && memo.agreedFeeSats !== undefined) {
    return { kind: "claim", deposit, feeSats: memo.agreedFeeSats }
  }
  if (memo.choice === "wait") {
    if (memo.lastRetryAt !== undefined && now - memo.lastRetryAt < RETRY_EVERY_MS) {
      return undefined
    }
    memo.lastRetryAt = now
    return { kind: "retry", deposit }
  }
  if (memo.askedFeeSats !== undefined) return undefined
  memo.askedFeeSats = fee
  return { kind: "ask-fee", deposit, feeSats: fee }
}

/**
 * The steps for one pass over the unclaimed deposits, and the memos after
 * it. Each deposit is announced once and asked about once per fee level the
 * person has not answered; a choice is acted on, never asked again.
 *
 * `memos` is null on the first pass Flash ever makes: the deposits already
 * waiting then are recorded, not announced as new, though a fee over the
 * limit is still put to the person. A deposit stuck for another reason is
 * never announced: Flash cannot add it by itself.
 */
export const planDeposits = (
  deposits: DepositSeen[],
  memos: DepositMemo[] | null,
  now: number,
): DepositPlan => {
  const steps: DepositStep[] = []
  const firstPass = memos === null
  const byId = new Map((memos ?? []).map((m) => [m.id, m]))
  const seenIds = new Set(deposits.map((d) => d.id))
  let announced = 0

  const deferred = (deposit: DepositSeen, isNew: boolean): boolean => {
    if (!isNew || firstPass || deposit.otherError) return false
    if (announced >= MAX_ANNOUNCE_PER_PASS) return true
    announced += 1
    steps.push({ kind: "announce", deposit })
    return false
  }

  for (const deposit of deposits) {
    const prev = byId.get(deposit.id)
    // Past the cap, a new deposit waits for the next pass, unrecorded.
    if (!deferred(deposit, !prev)) {
      const memo: DepositMemo = prev
        ? { ...prev, lastSeenAt: now }
        : { id: deposit.id, firstSeenAt: now, lastSeenAt: now }
      const step = feeStep(deposit, memo, now)
      if (step) steps.push(step)
      byId.set(deposit.id, memo)
    }
  }

  const kept = [...byId.values()].filter(
    (m) => seenIds.has(m.id) || now - m.lastSeenAt < FORGET_AFTER_MS,
  )
  return { steps, memos: kept }
}

/** Records the person's answer to the fee question. */
/* eslint-disable max-params -- the memos, which deposit, the answer, and the clock */
export const recordChoice = (
  memos: DepositMemo[],
  id: string,
  choice: DepositChoice,
  now: number,
): DepositMemo[] =>
  memos.map((m) => {
    if (m.id !== id) return m
    if (choice === "claim") {
      // Only the fee the person was shown can be agreed to.
      if (m.askedFeeSats === undefined) return m
      return { ...m, choice, agreedFeeSats: m.askedFeeSats }
    }
    return { ...m, choice, agreedFeeSats: undefined, lastRetryAt: now }
  })
/* eslint-enable max-params */

/**
 * After a Claim now that the SDK refused because the fee rose past what the
 * person agreed to: forget the answer, so the new fee is asked about.
 */
export const feeRoseAfterChoice = (memos: DepositMemo[], id: string): DepositMemo[] =>
  memos.map((m) =>
    m.id === id
      ? { ...m, choice: undefined, agreedFeeSats: undefined, askedFeeSats: undefined }
      : m,
  )

/** After a claim attempt was sent: do not send it again on the next pass. */
export const claimSent = (memos: DepositMemo[], id: string, now: number): DepositMemo[] =>
  memos.map((m) =>
    m.id === id
      ? { ...m, choice: "wait", agreedFeeSats: undefined, lastRetryAt: now }
      : m,
  )

export type DepositLinkAction = { choice: DepositChoice; flightKey: string }

const LINK = /^flash:\/\/deposit\/(claim|wait)\?f=([a-f0-9]{64})$/

/** The lock screen's Claim now / Wait links: flash://deposit/claim?f=<flight key>. */
export const parseDepositLink = (url?: string | null): DepositLinkAction | undefined => {
  const match = url ? LINK.exec(url.trim()) : null
  if (!match) return undefined
  return { choice: match[1] as DepositChoice, flightKey: match[2] }
}

export const isDepositLink = (url?: string | null): boolean =>
  Boolean(url && url.trim().startsWith("flash://deposit/"))
