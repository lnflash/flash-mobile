import {
  channelForCategory,
  PushChannels,
  routeForPush,
} from "@app/components/push-notification/push-route"

describe("routeForPush", () => {
  it("opens the history for money pushes", () => {
    for (const type of [
      "paid-invoice",
      "intra_ledger_receipt",
      "onchain_receipt",
      "onchain_receipt_pending",
      "onchain_payment",
      "ln_send_succeeded",
      "ln_send_failed",
      "cashout_sent",
      "payment_split_received",
      "bridge_deposit_completed",
      "bridge_withdrawal_failed",
      "fygaro_topup_credited",
    ]) {
      expect(routeForPush({ type, currency: "BTC" })).toEqual({
        name: "history",
        currency: "BTC",
      })
    }
  })

  it("opens the Account screen for sign-in and login-method alerts", () => {
    for (const type of [
      "security_new_sign_in",
      "security_phone_added",
      "security_email_removed",
      "security_totp_disabled",
    ]) {
      expect(routeForPush({ type })).toEqual({ name: "accountScreen" })
    }
  })

  it("opens the matching screen for KYC, card and referral pushes", () => {
    expect(routeForPush({ type: "bridge_kyc_approved" })).toEqual({
      name: "TopupCashout",
    })
    expect(routeForPush({ type: "virtual_card" })).toEqual({ name: "VisaCardHistory" })
    expect(routeForPush({ type: "referral_accepted" })).toEqual({ name: "MyReferrals" })
  })

  it("opens nothing for a missing, odd or unknown type", () => {
    for (const data of [
      undefined,
      {},
      { type: "" },
      { type: 7 },
      { type: "security_account_locked" },
      { type: "something_new" },
    ]) {
      expect(routeForPush(data)).toBeNull()
    }
  })

  it("never follows a link carried in the push", () => {
    expect(routeForPush({ linkTo: "/send?to=attacker" })).toBeNull()
  })
})

describe("channelForCategory", () => {
  it("matches the server's category to channel mapping", () => {
    expect(channelForCategory("Payments")).toBe("payments")
    expect(channelForCategory("Cashout")).toBe("payments")
    expect(channelForCategory("Security")).toBe("security")
    expect(channelForCategory("Account")).toBe("account")
    expect(channelForCategory("AdminPushNotification")).toBe("account")
    expect(channelForCategory("Price")).toBe("price")
    expect(channelForCategory("Marketing")).toBe("marketing")
    expect(channelForCategory(undefined)).toBe("payments")
  })

  it("uses channel ids the server names", () => {
    expect(Object.values(PushChannels).map((c) => c.id)).toEqual([
      "payments",
      "security",
      "account",
      "price",
      "marketing",
    ])
  })
})

describe("push taps reported before the app mounts", () => {
  it("hands queued taps to the first subscriber, then live ones", () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const taps = require("@app/components/push-notification/push-taps")
      const seen: unknown[] = []
      taps.recordPushTap({ type: "a" })
      const stop = taps.subscribePushTaps((d: unknown) => seen.push(d))
      taps.recordPushTap({ type: "b" })
      stop()
      taps.recordPushTap({ type: "c" })
      expect(seen).toEqual([{ type: "a" }, { type: "b" }])
    })
  })
})
