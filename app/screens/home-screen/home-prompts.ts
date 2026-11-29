import { AccountLevel } from "@app/graphql/generated"

/**
 * The home screen's one prompt. The old screen's carousel showed up to seven
 * cards at once; the new screen shows the first that applies, in this order:
 * signing in for a signed-out user, then back up, then verify or upgrade,
 * then the rest (brief, "Decided for you").
 */
export const PROMPT_ORDER = [
  "login",
  "backup",
  "upgrade",
  "username",
  "email",
  "currency",
  "btcWallet",
  "socialPost",
  "invite",
] as const

export type PromptKind = (typeof PROMPT_ORDER)[number]

export type UpgradeStatus = "none" | "pending" | "moreInfo"

/** What decides which prompt applies. */
export type PromptState = {
  isAuthed: boolean
  /** The account has loaded, so a missing username is known to be missing. */
  accountLoaded: boolean
  hasUsername: boolean
  hasEmail: boolean
  level?: AccountLevel
  upgradeStatus: UpgradeStatus
  isAdvanceMode: boolean
  backedUpBtcWallet: boolean
  hasRecoveryPhrase: boolean
  currencyChanged: boolean
  chatEnabled: boolean
  hasPostedToNostr: boolean
  referralRewardEnabled: boolean
  /** Prompts the user hid, by kind, as the carousel recorded them. */
  closed: ReadonlyArray<string>
}

/** Whether a prompt applies. The carousel's rules, unchanged, plus sign-in and username. */
export const promptApplies = (kind: PromptKind, s: PromptState): boolean => {
  if (kind === "login") return !s.isAuthed
  // Every other prompt leads to a screen that needs an account.
  if (!s.isAuthed) return false
  if (s.closed.includes(kind)) return false
  switch (kind) {
    case "backup":
      return s.isAdvanceMode && !s.backedUpBtcWallet
    case "upgrade":
      return s.accountLoaded && s.level !== AccountLevel.Three
    case "username":
      return s.accountLoaded && !s.hasUsername
    case "email":
      return s.accountLoaded && s.level !== AccountLevel.Zero && !s.hasEmail
    case "currency":
      return !s.currencyChanged
    case "btcWallet":
      return !s.isAdvanceMode && !s.hasRecoveryPhrase
    case "socialPost":
      return s.chatEnabled && !s.hasPostedToNostr
    case "invite":
      return s.referralRewardEnabled
  }
  return false
}

/** The prompt to show, or none. */
export const pickPrompt = (s: PromptState): PromptKind | undefined =>
  PROMPT_ORDER.find((kind) => promptApplies(kind, s))

/**
 * Whether the user may hide a prompt. Sign-in, back up, username, and an
 * upgrade under review or waiting on the user cannot be hidden.
 */
export const promptDismissable = (kind: PromptKind, s: PromptState): boolean => {
  if (kind === "login" || kind === "backup" || kind === "username") return false
  if (kind === "upgrade") return s.upgradeStatus === "none"
  return true
}
