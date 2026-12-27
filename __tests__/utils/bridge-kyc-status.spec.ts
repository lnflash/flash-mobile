import { isKycInReview, isKycRejected } from "@app/utils/bridge-kyc-status"

// forEach rather than it.each: the global `it` is typed without .each here.
describe("bridge KYC status", () => {
  ;["pending", "under_review", "paused"].forEach((status) =>
    it(`${status} is in review`, () => {
      expect(isKycInReview(status)).toBe(true)
    }),
  )

  // The customer still has something to do for these, or nothing was sent yet.
  ;[
    "open",
    "not_started",
    "incomplete",
    "awaiting_questionnaire",
    "awaiting_ubo",
    "approved",
    "rejected",
    "offboarded",
    null,
    undefined,
  ].forEach((status) =>
    it(`${status} is not in review`, () => {
      expect(isKycInReview(status)).toBe(false)
    }),
  )

  it("only a rejected check is rejected", () => {
    expect(isKycRejected("rejected")).toBe(true)
    expect(isKycRejected("offboarded")).toBe(false)
    expect(isKycRejected(undefined)).toBe(false)
  })
})
