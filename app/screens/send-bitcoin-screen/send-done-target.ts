export type SendDoneTarget = "CardOrder" | "Primary"

// Where Done on the send success screen goes. Only the payment the eCash Card
// order screen handed off carries cardOrderHandOff (set by useCardOrderPay and
// passed on by the details and confirmation screens); its Done goes back to
// the order screen (navigating to a route already in the stack pops back to it
// and keeps it mounted). Every other payment resets to Primary, as it always
// has, even when an order screen sits lower in the stack.
export const sendDoneTarget = ({
  cardOrderHandOff,
  routeNames,
}: {
  cardOrderHandOff: boolean | undefined
  routeNames: readonly string[]
}): SendDoneTarget =>
  cardOrderHandOff === true && routeNames.includes("CardOrder") ? "CardOrder" : "Primary"
