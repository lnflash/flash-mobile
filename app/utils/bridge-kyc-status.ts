// The server passes Bridge's own status on. "pending" is what older servers
// said for all of these. A customer who still has to do something (incomplete,
// awaiting_questionnaire, awaiting_ubo) is not in review: they need the link.
const IN_REVIEW_STATUSES = ["pending", "under_review", "paused"]

type Status = string | null | undefined

export const isKycInReview = (status: Status): boolean =>
  Boolean(status) && IN_REVIEW_STATUSES.includes(status as string)

export const isKycRejected = (status: Status): boolean => status === "rejected"
