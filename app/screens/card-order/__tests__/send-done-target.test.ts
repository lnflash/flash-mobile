import { sendDoneTarget } from "@app/screens/send-bitcoin-screen/send-done-target"

describe("sendDoneTarget", () => {
  it("goes back to the order screen when it is just below the send flow", () => {
    expect(
      sendDoneTarget([
        "Primary",
        "CardOrder",
        "sendBitcoinDetails",
        "sendBitcoinConfirmation",
        "sendBitcoinSuccess",
      ]),
    ).toBe("CardOrder")
  })

  it("goes back to the order screen when it is anywhere below", () => {
    expect(
      sendDoneTarget([
        "Primary",
        "CardOrder",
        "sendBitcoinDestination",
        "sendBitcoinDetails",
        "sendBitcoinSuccess",
      ]),
    ).toBe("CardOrder")
    expect(sendDoneTarget(["CardOrder", "sendBitcoinSuccess"])).toBe("CardOrder")
  })

  it("resets to Primary for every other entry into the send flow", () => {
    expect(
      sendDoneTarget([
        "Primary",
        "scanningQRCode",
        "sendBitcoinDetails",
        "sendBitcoinConfirmation",
        "sendBitcoinSuccess",
      ]),
    ).toBe("Primary")
    expect(
      sendDoneTarget(["Primary", "sendBitcoinDestination", "sendBitcoinSuccess"]),
    ).toBe("Primary")
    expect(sendDoneTarget(["sendBitcoinSuccess"])).toBe("Primary")
    expect(sendDoneTarget([])).toBe("Primary")
  })

  it("matches the route name exactly", () => {
    expect(sendDoneTarget(["Primary", "cardOrder", "CardOrders"])).toBe("Primary")
  })
})
