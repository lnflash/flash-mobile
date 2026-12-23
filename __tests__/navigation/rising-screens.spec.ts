// These screens draw from the very top (`<Screen unsafe>`) and have no header,
// so the navigator has to start them below the status bar. Without that their
// close button sits under the clock and battery icons.
import { readFileSync } from "fs"
import path from "path"

const screens = [
  "transactionDetail",
  "breezTransactionDetail",
  "BridgeKycWebView",
  "BridgeExternalAccountWebView",
]

screens.forEach((name) => {
  it(`${name} starts below the status bar`, () => {
    const file = path.join(__dirname, "../../app/navigation/root-navigator.tsx")
    const screen = readFileSync(file, "utf8")
      .split("<RootNavigator.Screen")
      .find((part) => part.includes(`name="${name}"`))
    expect(screen).toContain("options={risingBelowStatusBar(")
  })
})
