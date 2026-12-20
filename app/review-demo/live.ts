import { NativeModules } from "react-native"
import { sha256 } from "js-sha256"
import { Entry } from "./book"
// Use the native device-only activity. Never call the USDT push registration API.
export const localFlightKey = (r: Entry) => sha256("flash:demo:" + r.time + ":" + r.id)
export async function showDemoFlight(r: Entry, _hidden: boolean, ending = false) {
  const p = NativeModules.PaymentFlight
  if (!p?.track || !(await p.isEnabled()))
    throw Error("Lock screen updates are unavailable on this device.")
  const stage = r.phase === "Paid" ? 3 : r.phase === "Payment detected" ? 1 : -1
  const outcome = ending || r.phase === "Canceled" ? 2 : r.phase === "Paid" ? 1 : 0
  await p.track(
    localFlightKey(r),
    {
      direction: 1,
      // ActivityKit attributes are immutable. Never put an amount on this sample lock screen.
      amountText: "Demo payment",
      caption: "Flash Demo · Simulated funds",
      lines: [
        "Awaiting payment",
        "Payment detected",
        "Payment detected",
        "Confirming",
        "Wallet credited",
        "Paid",
        "Canceled",
        "Demo ended",
        "Open the sample receipt",
      ],
      colors: ["#17ad80", "#a8eed8", "#15382e"],
    },
    stage,
    outcome,
    "",
    false,
  )
}
