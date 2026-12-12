import { Key } from "@app/components/amount-input-screen/number-pad-reducer"
import type {
  VirtualCardLoadStatus,
  VirtualCardPurchaseStatus,
  VirtualCardStep,
  VirtualCardTermsKind,
} from "@app/graphql/generated"

/**
 * The subset of the server's `VirtualCardState` the screen consumes. A full
 * generated `VisaCardStateQuery["virtualCard"]` is assignable to this, so the
 * pure view model stays decoupled from Apollo's `__typename` bookkeeping.
 */
export type VisaCardLoad = {
  id: string
  amountCents: number
  status: VirtualCardLoadStatus
  createdAt: number
}

export type VisaCardLoadLimitsView = {
  minCents: number
  maxCents: number
  leftTodayCents: number
  cashCents?: number
}

export type VisaCardViewState = {
  step: VirtualCardStep
  testTools: boolean
  balance?: {
    availableCents: number
    pendingCents: number
  } | null
  card?: {
    expMonth?: number | null
    expYear?: number | null
    last4?: string | null
  } | null
  purchases: ReadonlyArray<{
    id: string
    merchant: string
    amountCents: number
    isCredit: boolean
    createdAt: number
    status: VirtualCardPurchaseStatus
  }>
  lastLoad?: VisaCardLoad | null
  loadLimits?: {
    enabled: boolean
    minCents: number
    maxCents: number
    leftTodayCents: number
    cashCents?: number | null
  } | null
  loads?: ReadonlyArray<VisaCardLoad>
  terms?: {
    version: string
    documents: ReadonlyArray<{ kind: VirtualCardTermsKind; url: string }>
  } | null
}

export type VisaCardScreen =
  | "start"
  | "identity"
  | "checking"
  | "rejected"
  | "making"
  | "card"
  | "off"

export type VisaCardRecentPurchaseStatus = "pending" | "done" | "declined"

export type VisaCardRecentPurchase = {
  id: string
  merchant: string
  amount: string
  credit: boolean
  status: VisaCardRecentPurchaseStatus
}

export type VisaCardTermsLink = {
  kind: VirtualCardTermsKind
  url: string
}

export type VisaCardView = {
  screen: VisaCardScreen
  frozen: boolean
  ready: boolean
  last4?: string
  expiry?: string
  balance?: string
  pendingCents: number
  recent: VisaCardRecentPurchase[]
  waiting: boolean
  testTools: boolean
  termsVersion?: string
  termsLinks: VisaCardTermsLink[]
  load?: VisaCardLoadLimitsView
  lastLoad?: VisaCardLoad
  loads: ReadonlyArray<VisaCardLoad>
}

/**
 * One key from the currency keyboard applied to the amount being typed: digits
 * only, one decimal point, at most two decimals, at most four whole digits,
 * and no leading zeros except a lone "0" before the point. Backspace removes
 * one character. An invalid key leaves the text unchanged.
 */
export const appendAmountKey = (text: string, key: Key): string => {
  if (key === Key.Backspace) return text.slice(0, -1)
  if (key === Key.Decimal) {
    if (text.includes(".")) return text
    return text === "" ? "0." : `${text}.`
  }
  const [whole = "", fraction] = text.split(".")
  if (fraction !== undefined) {
    if (fraction.length >= 2) return text
    return `${whole}.${fraction}${key}`
  }
  if (whole.length >= 4) return text
  if (whole === "0") return key === "0" ? text : key
  return `${whole}${key}`
}

/** The amount text as whole cents; anything unparseable is zero. */
export const centsOf = (text: string): number => {
  const match = /^(\d*)(?:\.(\d*))?$/.exec(text)
  if (!match) return 0
  const whole = match[1] ? Number(match[1]) : 0
  const fraction = (match[2] ?? "").padEnd(2, "0").slice(0, 2)
  return whole * 100 + Number(fraction)
}

export type VisaCardLoadHint =
  | "upTo"
  | "atLeast"
  | "leftToday"
  | "notEnough"
  | "unfreeze"
  | "busy"
  | "checking"

export type VisaCardLoadHintResult = {
  hint: VisaCardLoadHint
  canConfirm: boolean
}

/**
 * What the load sheet says about an amount before it is sent. The checks run
 * in this order and only the last case lets the person confirm.
 */
export const loadHint = ({
  cents,
  limits,
  frozen,
  lastLoad,
}: {
  cents: number
  limits: VisaCardLoadLimitsView
  frozen: boolean
  lastLoad?: { status: VirtualCardLoadStatus } | null
}): VisaCardLoadHintResult => {
  const answer = (hint: VisaCardLoadHint, canConfirm = false) => ({ hint, canConfirm })
  if (lastLoad?.status === "PENDING") return answer("busy")
  if (lastLoad?.status === "CHECKING") return answer("checking")
  if (frozen) return answer("unfreeze")
  if (cents === 0) return answer("upTo")
  if (cents < limits.minCents) return answer("atLeast")
  if (cents > limits.maxCents) return answer("upTo")
  if (cents > limits.leftTodayCents) return answer("leftToday")
  if (limits.cashCents !== undefined && limits.cashCents < cents) {
    return answer("notEnough")
  }
  return answer("upTo", true)
}

export type VisaCardLoadOutcomeHint = "done" | "returned" | "failed" | "checking" | "busy"

/** How a load's server status reads back to the person. */
export const loadOutcomeHint = (
  status: VirtualCardLoadStatus,
): VisaCardLoadOutcomeHint => {
  switch (status) {
    case "DONE":
      return "done"
    case "RETURNED":
      return "returned"
    case "FAILED":
      return "failed"
    case "CHECKING":
      return "checking"
    case "PENDING":
      return "busy"
    default:
      return "busy"
  }
}

export type VisaCardLoadErrorHint =
  | "off"
  | "atLeast"
  | "leftToday"
  | "notEnough"
  | "unfreeze"
  | "busy"
  | "notAllowed"
  | "generic"

/** The server's load error code as the hint the sheet shows. */
export const loadErrorHint = (code?: string | null): VisaCardLoadErrorHint => {
  switch (code) {
    case "VIRTUAL_CARD_LOAD_OFF":
      return "off"
    case "VIRTUAL_CARD_LOAD_TOO_SMALL":
      return "atLeast"
    case "VIRTUAL_CARD_LOAD_OVER_LIMIT":
      return "leftToday"
    case "VIRTUAL_CARD_LOAD_NOT_ENOUGH_CASH":
      return "notEnough"
    case "VIRTUAL_CARD_FROZEN":
      return "unfreeze"
    case "VIRTUAL_CARD_LOAD_BUSY":
      return "busy"
    case "VIRTUAL_CARD_LOAD_NOT_ALLOWED":
      return "notAllowed"
    default:
      return "generic"
  }
}

export type VisaCardActivityRow =
  | (ServerPurchase & { kind: "purchase" })
  | (VisaCardLoad & { kind: "load" })

const byNewest = (a: VisaCardActivityRow, b: VisaCardActivityRow): number => {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt
  if (a.kind !== b.kind) return a.kind === "purchase" ? -1 : 1
  if (a.id === b.id) return 0
  return a.id < b.id ? -1 : 1
}

/**
 * Purchases and loads as one activity list, newest first: every purchase, and
 * each load that is newer than the oldest purchase in hand (or all of them at
 * the end of history). A purchase comes before a load at the same time, then
 * rows sort by id. No row appears twice.
 */
export const mergeActivity = ({
  purchases,
  loads,
  reachedEnd,
}: {
  purchases: VisaCardViewState["purchases"]
  loads: ReadonlyArray<VisaCardLoad>
  reachedEnd: boolean
}): VisaCardActivityRow[] => {
  const oldestPurchase =
    purchases.length === 0
      ? undefined
      : purchases.reduce(
          (oldest, purchase) => Math.min(oldest, purchase.createdAt),
          purchases[0].createdAt,
        )

  const rows: VisaCardActivityRow[] = [
    ...purchases.map((purchase) => ({ ...purchase, kind: "purchase" as const })),
    ...loads
      .filter(
        (load) =>
          reachedEnd || oldestPurchase === undefined || load.createdAt > oldestPurchase,
      )
      .map((load) => ({ ...load, kind: "load" as const })),
  ]

  const seen = new Set<string>()
  return rows
    .filter((row) => {
      const key = `${row.kind}:${row.id}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort(byNewest)
}

/** The newest three rows of both kinds together. */
export const recentActivity = (
  purchases: VisaCardViewState["purchases"],
  loads: ReadonlyArray<VisaCardLoad>,
): VisaCardActivityRow[] =>
  mergeActivity({ purchases, loads, reachedEnd: true }).slice(0, 3)

const formatCents = (cents: number): string => {
  const sign = cents < 0 ? "-" : ""
  const absolute = Math.abs(cents)
  const whole = Math.floor(absolute / 100)
  const fraction = String(absolute % 100).padStart(2, "0")
  return `${sign}$${whole}.${fraction}`
}

const toScreen = (step: VirtualCardStep): VisaCardScreen => {
  switch (step) {
    case "OFF":
    case "CLOSED":
      return "off"
    case "NOT_STARTED":
    case "READY":
      return "start"
    case "IDENTITY_NEEDED":
      return "identity"
    case "IDENTITY_PENDING":
      return "checking"
    case "IDENTITY_REJECTED":
      return "rejected"
    case "ISSUING":
      return "making"
    case "ACTIVE":
    case "FROZEN":
      return "card"
    default:
      return "off"
  }
}

const toPurchaseStatus = (
  status: VirtualCardPurchaseStatus,
): VisaCardRecentPurchaseStatus => {
  switch (status) {
    case "PENDING":
      return "pending"
    case "SETTLED":
      return "done"
    case "DECLINED":
    case "VOIDED":
    case "FAILED":
      return "declined"
    default:
      return "declined"
  }
}

type ServerPurchase = VisaCardViewState["purchases"][number]

/** One server purchase as a row draws it. */
export const toVisaCardPurchase = (
  purchase: Omit<ServerPurchase, "createdAt">,
): VisaCardRecentPurchase => ({
  id: purchase.id,
  merchant: purchase.merchant,
  amount: formatCents(purchase.amountCents),
  credit: purchase.isCredit,
  status: toPurchaseStatus(purchase.status),
})

/** A row of the full history keeps its time (seconds) for the day headings. */
export type VisaCardHistoryPurchase = VisaCardRecentPurchase & { createdAt: number }

export const toVisaCardHistoryPurchase = (
  purchase: ServerPurchase,
): VisaCardHistoryPurchase => ({
  ...toVisaCardPurchase(purchase),
  createdAt: purchase.createdAt,
})

const toExpiry = (card: VisaCardViewState["card"]): string | undefined => {
  if (!card || card.expMonth === null || card.expMonth === undefined) {
    return undefined
  }
  if (card.expYear === null || card.expYear === undefined) {
    return undefined
  }
  const month = String(card.expMonth).padStart(2, "0")
  const year = String(card.expYear).slice(-2)
  return `${month}/${year}`
}

/**
 * Turns the server's card state into exactly what the screen renders. Pure:
 * the screen polls only while `waiting` is true, and everything else is read
 * straight from the latest server snapshot.
 */
export const toVisaCardView = (state: VisaCardViewState): VisaCardView => {
  const screen = toScreen(state.step)

  const recent = [...state.purchases]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 3)
    .map(toVisaCardPurchase)

  const termsLinks = state.terms
    ? state.terms.documents.map((document) => ({
        kind: document.kind,
        url: document.url,
      }))
    : []

  const limits = state.loadLimits

  return {
    screen,
    frozen: state.step === "FROZEN",
    ready: state.step === "READY",
    last4: state.card?.last4 ?? undefined,
    expiry: toExpiry(state.card),
    balance: state.balance ? formatCents(state.balance.availableCents) : undefined,
    pendingCents: state.balance?.pendingCents ?? 0,
    recent,
    waiting:
      screen === "making" ||
      screen === "checking" ||
      state.lastLoad?.status === "PENDING",
    testTools: state.testTools,
    termsVersion: state.terms?.version,
    termsLinks,
    load: limits?.enabled
      ? {
          minCents: limits.minCents,
          maxCents: limits.maxCents,
          leftTodayCents: limits.leftTodayCents,
          cashCents: limits.cashCents ?? undefined,
        }
      : undefined,
    lastLoad: state.lastLoad ?? undefined,
    loads: state.loads ?? [],
  }
}
