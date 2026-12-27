import * as React from "react"
import { MockedProvider, MockedResponse } from "@apollo/client/testing"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render, waitFor } from "@testing-library/react-native"

import { BridgeKycModal } from "@app/components/topup-cashout-flow"
import { BridgeKycRejectionReasonsDocument } from "@app/graphql/generated"
import { isFieldMissingOnServer } from "@app/graphql/optional-operations"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))

loadLocale("en")
const en = i18nObject("en")

const request = { query: BridgeKycRejectionReasonsDocument }
const asked = jest.fn()

const modal = (props: { visible?: boolean; rejected?: boolean }, answer = {}) => {
  const mock = { request, ...answer } as MockedResponse
  return render(
    <ThemeProvider theme={createTheme({})}>
      <MockedProvider mocks={[mock]}>
        <BridgeKycModal visible onClose={jest.fn()} onSubmit={jest.fn()} {...props} />
      </MockedProvider>
    </ThemeProvider>,
  )
}

const reasons = (bridgeKycRejectionReasons: string[] | null) => ({
  result: () => {
    asked()
    return { data: { bridgeKycRejectionReasons } }
  },
})

beforeEach(() => jest.clearAllMocks())

describe("BridgeKycModal after a rejected check", () => {
  it("says why, above the form", async () => {
    const { getByText, findByText } = modal(
      { rejected: true },
      reasons(["Incorrect ID type selected", "Photo is blurry"]),
    )

    expect(
      await findByText("Reason: Incorrect ID type selected, Photo is blurry"),
    ).toBeTruthy()
    expect(getByText(en.BridgeKyc.rejectedTitle())).toBeTruthy()
    expect(getByText(en.BridgeKyc.submit())).toBeTruthy()
  })

  // forEach rather than it.each: the global `it` is typed without .each here.
  const noReason: [string, object][] = [
    ["the server gives no reason", reasons(null)],
    ["the server does not know the question", { error: new Error("HTTP 400") }],
  ]
  noReason.forEach(([when, answer]) =>
    it(`still gives the advice when ${when}`, async () => {
      const { getByText, queryByText } = modal({ rejected: true }, answer)

      await waitFor(() => expect(getByText(en.BridgeKyc.rejectedAdvice())).toBeTruthy())
      expect(queryByText(/^Reason:/)).toBeNull()
    }),
  )

  const quiet: [string, { visible?: boolean; rejected?: boolean }][] = [
    ["the check was not rejected", { rejected: false }],
    ["the form is closed", { rejected: true, visible: false }],
  ]
  quiet.forEach(([when, props]) =>
    it(`asks nothing when ${when}`, async () => {
      const { queryByTestId } = modal(props, reasons(["Photo is blurry"]))

      await waitFor(() => expect(queryByTestId("bridge-kyc-rejection")).toBeNull())
      expect(asked).not.toHaveBeenCalled()
    }),
  )

  it("fails quietly on a server without the field: no retries, no global toast", () => {
    const [definition] = BridgeKycRejectionReasonsDocument.definitions
    const name = definition.kind === "OperationDefinition" && definition.name?.value
    expect(isFieldMissingOnServer(name as string, { statusCode: 400 })).toBe(true)
    expect(isFieldMissingOnServer(name as string, { statusCode: 502 })).toBe(false)
    expect(isFieldMissingOnServer("BridgeKycStatus", { statusCode: 400 })).toBe(false)
  })
})
