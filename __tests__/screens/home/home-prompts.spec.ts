// The home screen's one prompt: which applies, in which order, and which the
// user may hide. The carousel's seven cards keep their rules.
import { AccountLevel } from "../../../app/graphql/generated"
import {
  pickPrompt,
  promptApplies,
  promptDismissable,
  PromptState,
} from "../../../app/screens/home-screen/home-prompts"

/** A signed-in level-one user for whom nothing applies. */
const settled: PromptState = {
  isAuthed: true,
  accountLoaded: true,
  hasUsername: true,
  hasEmail: true,
  level: AccountLevel.Three,
  upgradeStatus: "none",
  isAdvanceMode: true,
  backedUpBtcWallet: true,
  hasRecoveryPhrase: true,
  currencyChanged: true,
  chatEnabled: false,
  hasPostedToNostr: false,
  referralRewardEnabled: false,
  closed: [],
}

describe("pickPrompt", () => {
  it("shows nothing when nothing applies", () => {
    expect(pickPrompt(settled)).toBeUndefined()
  })

  it("asks a signed-out user to sign in, and nothing else", () => {
    expect(
      pickPrompt({
        ...settled,
        isAuthed: false,
        backedUpBtcWallet: false,
        currencyChanged: false,
      }),
    ).toBe("login")
  })

  it("puts back up first, then verify or upgrade, then the rest", () => {
    const all: PromptState = {
      ...settled,
      level: AccountLevel.One,
      hasUsername: false,
      hasEmail: false,
      backedUpBtcWallet: false,
      currencyChanged: false,
      chatEnabled: true,
      referralRewardEnabled: true,
    }
    expect(pickPrompt(all)).toBe("backup")
    expect(pickPrompt({ ...all, backedUpBtcWallet: true })).toBe("upgrade")
    expect(
      pickPrompt({ ...all, backedUpBtcWallet: true, level: AccountLevel.Three }),
    ).toBe("username")
    expect(
      pickPrompt({
        ...all,
        backedUpBtcWallet: true,
        level: AccountLevel.Three,
        hasUsername: true,
      }),
    ).toBe("email")
  })

  it("skips a prompt the user hid", () => {
    const s = { ...settled, level: AccountLevel.One, currencyChanged: false }
    expect(pickPrompt(s)).toBe("upgrade")
    expect(pickPrompt({ ...s, closed: ["upgrade"] })).toBe("currency")
    expect(pickPrompt({ ...s, closed: ["upgrade", "currency"] })).toBeUndefined()
  })

  it("does not ask for a username before the account has loaded", () => {
    expect(
      pickPrompt({ ...settled, hasUsername: false, accountLoaded: false }),
    ).toBeUndefined()
    expect(pickPrompt({ ...settled, hasUsername: false })).toBe("username")
  })

  it("does not ask for an upgrade or an email before the account has loaded", () => {
    const loading: PromptState = {
      ...settled,
      accountLoaded: false,
      level: undefined,
      hasEmail: false,
    }
    expect(promptApplies("upgrade", loading)).toBe(false)
    expect(promptApplies("email", loading)).toBe(false)
    expect(pickPrompt(loading)).toBeUndefined()
    expect(promptApplies("upgrade", { ...loading, accountLoaded: true })).toBe(true)
  })
})

describe("promptApplies: the carousel's rules", () => {
  it("back up applies only in advanced mode, until the wallet is backed up", () => {
    expect(promptApplies("backup", { ...settled, backedUpBtcWallet: false })).toBe(true)
    expect(
      promptApplies("backup", {
        ...settled,
        backedUpBtcWallet: false,
        isAdvanceMode: false,
      }),
    ).toBe(false)
  })

  it("upgrade applies below level three, email above level zero without an email", () => {
    expect(promptApplies("upgrade", { ...settled, level: AccountLevel.Two })).toBe(true)
    expect(
      promptApplies("email", { ...settled, level: AccountLevel.One, hasEmail: false }),
    ).toBe(true)
    expect(
      promptApplies("email", { ...settled, level: AccountLevel.Zero, hasEmail: false }),
    ).toBe(false)
  })

  it("the Bitcoin wallet prompt applies outside advanced mode with no recovery phrase", () => {
    const s = { ...settled, isAdvanceMode: false, hasRecoveryPhrase: false }
    expect(promptApplies("btcWallet", s)).toBe(true)
    expect(promptApplies("btcWallet", { ...s, hasRecoveryPhrase: true })).toBe(false)
  })

  it("the post prompt needs chat on and no post yet; invite needs referral rewards on", () => {
    expect(promptApplies("socialPost", { ...settled, chatEnabled: true })).toBe(true)
    expect(
      promptApplies("socialPost", {
        ...settled,
        chatEnabled: true,
        hasPostedToNostr: true,
      }),
    ).toBe(false)
    expect(promptApplies("invite", { ...settled, referralRewardEnabled: true })).toBe(
      true,
    )
  })
})

describe("promptDismissable", () => {
  it("lets the user hide the optional prompts, not sign-in, back up, username or an upgrade under way", () => {
    expect(promptDismissable("currency", settled)).toBe(true)
    expect(promptDismissable("upgrade", settled)).toBe(true)
    expect(promptDismissable("upgrade", { ...settled, upgradeStatus: "pending" })).toBe(
      false,
    )
    expect(promptDismissable("upgrade", { ...settled, upgradeStatus: "moreInfo" })).toBe(
      false,
    )
    expect(promptDismissable("login", settled)).toBe(false)
    expect(promptDismissable("backup", settled)).toBe(false)
    expect(promptDismissable("username", settled)).toBe(false)
  })
})
