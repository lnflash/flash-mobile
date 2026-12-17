export type SendDoneTarget = "CardOrder" | "Primary"

// Where Done on the send success screen goes. When the eCash Card order screen
// is anywhere below in the stack, the payment was started from it, so Done goes
// back to it (navigating to a route already in the stack pops back to it and
// keeps it mounted). Otherwise Done resets to Primary, as it always has.
export const sendDoneTarget = (routeNames: readonly string[]): SendDoneTarget =>
  routeNames.includes("CardOrder") ? "CardOrder" : "Primary"
