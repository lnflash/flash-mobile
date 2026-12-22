import { AxiosError } from "axios"
import { errorSummary } from "@app/utils/error-summary"

describe("errorSummary", () => {
  it("names the failure and its status, and nothing the request carried", () => {
    const err = new AxiosError("Request failed for ada@example.com")
    err.response = { status: 401, data: { code: "123456" } } as AxiosError["response"]
    expect(errorSummary(err)).toBe("AxiosError 401")
  })

  it("handles plain errors and other thrown values", () => {
    expect(errorSummary(new TypeError("secret"))).toBe("TypeError")
    expect(errorSummary("secret")).toBe("unknown error")
  })
})
