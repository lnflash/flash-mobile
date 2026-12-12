import type {
  VirtualCardPurchaseStatus,
  VirtualCardStep,
  VirtualCardTermsKind,
} from "@app/graphql/generated"

/**
 * The subset of the server's `VirtualCardState` the screen consumes. A full
 * generated `VisaCardStateQuery["virtualCard"]` is assignable to this, so the
 * pure view model stays decoupled from Apollo's `__typename` bookkeeping.
 */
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
}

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

  return {
    screen,
    frozen: state.step === "FROZEN",
    ready: state.step === "READY",
    last4: state.card?.last4 ?? undefined,
    expiry: toExpiry(state.card),
    balance: state.balance ? formatCents(state.balance.availableCents) : undefined,
    pendingCents: state.balance?.pendingCents ?? 0,
    recent,
    waiting: screen === "making" || screen === "checking",
    testTools: state.testTools,
    termsVersion: state.terms?.version,
    termsLinks,
  }
}
