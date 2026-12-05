/**
 * profileProblemMessage — the alert body after Create profile in Social
 * Settings. A key that is not the account's is not a connection problem, so
 * its copy must say what happened and name the real Reconnect path.
 */
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { profileProblemMessage } from "@app/nostr/profile-problem-message"

loadLocale("en")
const LL = i18nObject("en")

describe("profileProblemMessage", () => {
  it("shows nothing when a profile exists or was published", () => {
    expect(profileProblemMessage(LL, "exists")).toBeNull()
    expect(profileProblemMessage(LL, "published")).toBeNull()
  })

  it("explains a key mismatch and names the Reconnect path", () => {
    const message = profileProblemMessage(LL, "not-linked")
    expect(message).toBe(LL.Nostr.profileKeyNotLinked())
    expect(message).toContain("chat key is different from the one on your account")
    expect(message).toContain(
      `Social Settings › ${LL.Nostr.advancedSettings()} › ${LL.Nostr.reconnectProfile()}`,
    )
    expect(message).not.toMatch(/connection/i)
  })

  it("keeps the connection advice for relay failures", () => {
    expect(profileProblemMessage(LL, "unverified")).toBe(LL.Nostr.profileCheckFailed())
    expect(profileProblemMessage(LL, "failed")).toBe(LL.Nostr.profileCheckFailed())
  })

  it("asks for a username first", () => {
    expect(profileProblemMessage(LL, "no-username")).toBe(LL.Nostr.profileNeedsUsername())
  })
})
