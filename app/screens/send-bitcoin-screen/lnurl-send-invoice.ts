import { requestInvoice, requestInvoiceWithServiceParams } from "lnurl-pay"
import type { LnUrlPayServiceResponse, Satoshis } from "lnurl-pay/dist/types/types"

type MintLnurlSendInvoiceArgs = {
  lnUrlOrAddress: string
  /** What the receiver's service answered when the destination was checked. */
  params?: LnUrlPayServiceResponse
  tokens: Satoshis
  comment?: string
}

/**
 * The invoice an LNURL send pays.
 *
 * The receiver's service was already asked for its details when the
 * destination was checked, so the invoice is asked for directly: one request
 * instead of two. Should that fail (the details went stale, a one-time
 * callback), the details are asked for again and the invoice after them. The
 * caller checks the invoice's amount either way.
 */
export const mintLnurlSendInvoice = async ({
  lnUrlOrAddress,
  params,
  tokens,
  comment,
}: MintLnurlSendInvoiceArgs): Promise<{ invoice: string }> => {
  const withComment = comment === undefined ? {} : { comment }
  if (params) {
    try {
      return await requestInvoiceWithServiceParams({ params, tokens, ...withComment })
    } catch {
      // Fall through to the full request below; its error is the one reported.
    }
  }
  return requestInvoice({ lnUrlOrAddress, tokens, ...withComment })
}
