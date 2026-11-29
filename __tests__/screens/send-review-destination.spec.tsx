import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render } from "@testing-library/react-native"

import ConfirmationDestinationAmountNote from "@app/components/send-flow/ConfirmationDestinationAmountNote"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({
    appConfig: { galoyInstance: { lnAddressHostname: "example.invalid" } },
  }),
}))
jest.mock("@app/components/amount-input", () => ({ AmountInput: () => null }))

beforeAll(() => loadLocale("en"))

type Detail = React.ComponentProps<
  typeof ConfirmationDestinationAmountNote
>["paymentDetail"]
;(["light", "dark"] as const).forEach((mode) =>
  describe(`Send review in ${mode}`, () => {
    const show = (paymentType: Detail["paymentType"], destination: string) => {
      const detail = {
        sendingWalletDescriptor: { currency: "BTC" },
        paymentType,
        destination,
      } as Detail
      return render(
        <ThemeProvider theme={createTheme({ mode })}>
          <ConfirmationDestinationAmountNote paymentDetail={detail} />
        </ThemeProvider>,
      )
    }

    it("shows the complete on-chain destination", () => {
      const destination = "local-onchain-review-fixture-that-is-deliberately-long"
      const view = show("onchain", destination)
      expect(view.getByLabelText(destination)).toBeTruthy()
      expect(view.getByText("Destination")).toBeTruthy()
    })

    it("keeps the account hostname on intraledger recipients", () => {
      const view = show("intraledger", "merchant")
      expect(view.getByText("merchant@example.invalid")).toBeTruthy()
    })

    it("keeps the raw Lightning invoice out of the receipt fields", () => {
      const invoice = "local-opaque-invoice-fixture"
      const view = show("lightning", invoice)
      expect(view.queryByText(invoice)).toBeNull()
      expect(view.queryByLabelText(invoice)).toBeNull()
    })
  }),
)
