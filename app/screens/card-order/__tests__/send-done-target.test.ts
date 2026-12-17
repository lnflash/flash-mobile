import { sendDoneTarget } from "@app/screens/send-bitcoin-screen/send-done-target"

const ORDER_STACK = [
  "Primary",
  "CardOrder",
  "sendBitcoinDetails",
  "sendBitcoinConfirmation",
  "sendBitcoinSuccess",
]

describe("sendDoneTarget", () => {
  it("goes back to the order screen only for the order screen's own hand-off", () => {
    expect(sendDoneTarget({ cardOrderHandOff: true, routeNames: ORDER_STACK })).toBe(
      "CardOrder",
    )
  })

  it("resets to Primary for any other payment, even with an order screen below (B1)", () => {
    // A send flow opened on top of the order screen from a flash:// or
    // lightning: link, a notification or the scanner carries no marker.
    expect(sendDoneTarget({ cardOrderHandOff: undefined, routeNames: ORDER_STACK })).toBe(
      "Primary",
    )
    expect(sendDoneTarget({ cardOrderHandOff: false, routeNames: ORDER_STACK })).toBe(
      "Primary",
    )
    expect(
      sendDoneTarget({
        cardOrderHandOff: undefined,
        routeNames: [
          "Primary",
          "CardOrder",
          "sendBitcoinDetails",
          "sendBitcoinSuccess",
          "scanningQRCode",
          "sendBitcoinDetails",
          "sendBitcoinConfirmation",
          "sendBitcoinSuccess",
        ],
      }),
    ).toBe("Primary")
  })

  it("resets to Primary when the marker is set but no order screen is in the stack", () => {
    expect(
      sendDoneTarget({
        cardOrderHandOff: true,
        routeNames: ["Primary", "sendBitcoinDetails", "sendBitcoinSuccess"],
      }),
    ).toBe("Primary")
    expect(sendDoneTarget({ cardOrderHandOff: true, routeNames: [] })).toBe("Primary")
  })

  it("resets to Primary for every entry into the send flow without the marker", () => {
    expect(
      sendDoneTarget({
        cardOrderHandOff: undefined,
        routeNames: [
          "Primary",
          "scanningQRCode",
          "sendBitcoinDetails",
          "sendBitcoinSuccess",
        ],
      }),
    ).toBe("Primary")
    expect(sendDoneTarget({ cardOrderHandOff: undefined, routeNames: [] })).toBe(
      "Primary",
    )
  })

  it("matches the route name exactly", () => {
    expect(
      sendDoneTarget({
        cardOrderHandOff: true,
        routeNames: ["Primary", "cardOrder", "CardOrders"],
      }),
    ).toBe("Primary")
  })
})
