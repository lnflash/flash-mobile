import { TranslationFunctions } from "@app/i18n/i18n-types"
import type { EnsureProfileResult } from "@app/nostr/ensure-profile"

/**
 * The alert body after Settings › Nostr › Create profile, or null when a
 * profile now exists. `not-linked` means this phone's key is not the one on
 * the account, which no retry fixes: the copy names the Reconnect path.
 */
export const profileProblemMessage = (
  LL: TranslationFunctions,
  result: EnsureProfileResult,
): string | null => {
  switch (result) {
    // "imported" is never returned for Create profile, the owner's own request.
    case "exists":
    case "published":
    case "imported":
      return null
    case "no-username":
      return LL.Nostr.profileNeedsUsername()
    case "not-linked":
      return LL.Nostr.profileKeyNotLinked()
    case "unverified":
    case "failed":
      return LL.Nostr.profileCheckFailed()
  }
}
