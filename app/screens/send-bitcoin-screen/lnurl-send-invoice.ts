import { requestInvoice, requestInvoiceWithServiceParams } from "lnurl-pay"
import type { LnUrlPayServiceResponse, Satoshis } from "lnurl-pay/dist/types/types"

type MintLnurlSendInvoiceArgs = {
  lnUrlOrAddress: string
  /** What the receiver's service answered when the destination was checked. */
  params?: LnUrlPayServiceResponse
  tokens: Satoshis
  comment?: string
}

/** How long the direct request may take before the full one is made instead. */
export const DIRECT_MINT_TIMEOUT_MS = 8000

const mintDirectly = async (
  args: Parameters<typeof requestInvoiceWithServiceParams>[0],
): Promise<{ invoice: string } | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), DIRECT_MINT_TIMEOUT_MS)
  })
  try {
    const minted = await Promise.race([requestInvoiceWithServiceParams(args), timedOut])
    return minted?.hasValidAmount ? minted : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The invoice an LNURL send pays.
 *
 * The receiver's service was already asked for its details when the
 * destination was checked, so the invoice is asked for directly: one request
 * instead of two. Should that fail, hang or answer with another amount (the
 * details went stale, a callback good for one invoice), the details are asked
 * for again and the invoice after them, and that answer or error is the one the
 * caller gets. The caller checks the invoice's amount either way.
 */
export const mintLnurlSendInvoice = async ({
  lnUrlOrAddress,
  params,
  tokens,
  comment,
}: MintLnurlSendInvoiceArgs): Promise<{ invoice: string }> => {
  const withComment = comment === undefined ? {} : { comment }
  if (params) {
    const minted = await mintDirectly({ params, tokens, ...withComment })
    if (minted) return minted
  }
  return requestInvoice({ lnUrlOrAddress, tokens, ...withComment })
}
