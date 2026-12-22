import { requestInvoice, requestInvoiceWithServiceParams } from "lnurl-pay"
import type { LnUrlPayServiceResponse, Satoshis } from "lnurl-pay/dist/types/types"

import {
  DIRECT_MINT_TIMEOUT_MS,
  mintLnurlSendInvoice,
} from "@app/screens/send-bitcoin-screen/lnurl-send-invoice"

jest.mock("lnurl-pay", () => ({
  requestInvoice: jest.fn(),
  requestInvoiceWithServiceParams: jest.fn(),
}))

const full = requestInvoice as jest.Mock
const direct = requestInvoiceWithServiceParams as jest.Mock

const params = { callback: "https://pay.example/cb" } as LnUrlPayServiceResponse
const tokens = 100 as Satoshis
const lnUrlOrAddress = "someone@pay.example"

beforeEach(() => {
  full.mockReset().mockResolvedValue({ invoice: "full" })
  direct.mockReset().mockResolvedValue({ invoice: "direct", hasValidAmount: true })
})

describe("mintLnurlSendInvoice", () => {
  it("asks for the invoice directly when the service was already resolved", async () => {
    await expect(
      mintLnurlSendInvoice({ lnUrlOrAddress, params, tokens, comment: "hi" }),
    ).resolves.toMatchObject({ invoice: "direct" })
    expect(direct).toHaveBeenCalledWith({ params, tokens, comment: "hi" })
    expect(full).not.toHaveBeenCalled()
  })

  it("resolves the service again when the direct request fails", async () => {
    direct.mockRejectedValue(new Error("stale callback"))
    await expect(
      mintLnurlSendInvoice({ lnUrlOrAddress, params, tokens }),
    ).resolves.toEqual({ invoice: "full" })
    expect(full).toHaveBeenCalledWith({ lnUrlOrAddress, tokens })
  })

  it("resolves the service again when the invoice is for another amount", async () => {
    direct.mockResolvedValue({ invoice: "earlier one", hasValidAmount: false })
    await expect(
      mintLnurlSendInvoice({ lnUrlOrAddress, params, tokens }),
    ).resolves.toEqual({ invoice: "full" })
  })

  it("resolves the service again when the direct request hangs", async () => {
    jest.useFakeTimers()
    direct.mockReturnValue(
      new Promise(() => {
        // never answers
      }),
    )
    const minted = mintLnurlSendInvoice({ lnUrlOrAddress, params, tokens })
    jest.advanceTimersByTime(DIRECT_MINT_TIMEOUT_MS)
    await expect(minted).resolves.toEqual({ invoice: "full" })
    jest.useRealTimers()
  })

  it("reports the full request's error when both fail", async () => {
    direct.mockRejectedValue(new Error("first"))
    full.mockRejectedValue(new Error("second"))
    await expect(
      mintLnurlSendInvoice({ lnUrlOrAddress, params, tokens }),
    ).rejects.toThrow("second")
  })

  it("makes the full request when nothing was resolved", async () => {
    await expect(mintLnurlSendInvoice({ lnUrlOrAddress, tokens })).resolves.toEqual({
      invoice: "full",
    })
    expect(direct).not.toHaveBeenCalled()
  })
})
