import { useCallback, useRef } from "react"

import {
  useLnUsdInvoiceAmountMutation,
  useSendBitcoinConfirmationScreenQuery,
  WalletCurrency,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { MoneyAmount, toUsdMoneyAmount } from "@app/types/amounts"
import {
  DestinationDirection,
  ParseDestinationResult,
} from "@app/screens/send-bitcoin-screen/payment-destination/index.types"
import { createKeyedAsyncMemo } from "@app/utils/keyed-async-memo"

/**
 * What paying a Lightning invoice from the Cash wallet takes from it, before
 * the fee, as IBEX quotes it (lnUsdInvoiceFeeProbe's invoiceAmount).
 *
 * An invoice names its amount in sats. Converting those at the app's own price
 * feed gives an estimate that can be a few cents off what IBEX actually
 * charges, because IBEX converts at its own rate and rounds up to the cent.
 * The send screens show this quote instead whenever the Cash wallet pays.
 *
 * Undefined for anything that is not a Lightning invoice to send with an
 * amount, when the Cash wallet is not loaded, or when the quote fails: the
 * screens then fall back to the converted estimate, as before.
 */
/** How long a screen waits for the quote before it goes on with the estimate. */
export const CASH_QUOTE_TIMEOUT_MS = 4000

/**
 * How old a quote may be when a screen takes it. Long enough to ask while the
 * first-payment warning is being read, short enough that the amount on Confirm
 * is still what IBEX charges; past it the quote is asked for again.
 */
export const CASH_QUOTE_REUSE_MS = 10_000

export const useCashInvoiceAmount = () => {
  const isAuthed = useIsAuthed()
  const { data } = useSendBitcoinConfirmationScreenQuery({ skip: !isAuthed })
  const cashWallet = getCashWallet(data?.me?.defaultAccount?.wallets)
  const [lnUsdInvoiceAmount] = useLnUsdInvoiceAmountMutation()

  const quotes = useRef(
    createKeyedAsyncMemo<MoneyAmount<WalletCurrency> | undefined>({
      keepMs: CASH_QUOTE_REUSE_MS,
      isUsable: (quote) => quote !== undefined,
    }),
  )

  return useCallback(
    async (
      destination: ParseDestinationResult,
    ): Promise<MoneyAmount<WalletCurrency> | undefined> => {
      if (!cashWallet) return undefined
      if (!destination.valid) return undefined
      if (destination.destinationDirection !== DestinationDirection.Send) return undefined
      const parsed = destination.validDestination
      if (parsed.paymentType !== "lightning") return undefined
      if (!(typeof parsed.amount === "number" && parsed.amount > 0)) return undefined
      const { paymentRequest } = parsed
      const ask = async (): Promise<MoneyAmount<WalletCurrency> | undefined> => {
        try {
          let timer: ReturnType<typeof setTimeout> | undefined
          const timedOut = new Promise<undefined>((resolve) => {
            timer = setTimeout(() => resolve(undefined), CASH_QUOTE_TIMEOUT_MS)
          })
          const answer = await Promise.race([
            lnUsdInvoiceAmount({
              variables: {
                input: { paymentRequest, walletId: cashWallet.id },
              },
            }),
            timedOut,
          ]).finally(() => clearTimeout(timer))
          if (!answer) return undefined
          const res = answer.data
          const cents = res?.lnUsdInvoiceFeeProbe.invoiceAmount
          if (res?.lnUsdInvoiceFeeProbe.errors?.length) return undefined
          if (typeof cents !== "number" || !Number.isFinite(cents) || cents <= 0) {
            return undefined
          }
          return toUsdMoneyAmount(cents) as MoneyAmount<WalletCurrency>
        } catch {
          return undefined
        }
      }
      return quotes.current(`${cashWallet.id}:${paymentRequest}`, ask)
    },
    [cashWallet, lnUsdInvoiceAmount],
  )
}
