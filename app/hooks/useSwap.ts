import {
  HomeAuthedDocument,
  PaymentSendResult,
  useConversionScreenQuery,
  useLnInvoicePaymentSendMutation,
  useLnUsdInvoiceCreateMutation,
  useLnUsdInvoiceAmountMutation,
  WalletCurrency,
} from "@app/graphql/generated"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { useBreez } from "./useBreez"
import { useAppConfig } from "./use-app-config"
import { readSendVerdict } from "@app/screens/conversion-flow/send-verdict"
import type { SendVerdict } from "@app/screens/conversion-flow/run-swap-parts"
import { usePriceConversion } from "./use-price-conversion"
import {
  DisplayCurrency,
  MoneyAmount,
  toBtcMoneyAmount,
  toSpendableBalance,
  toUsdMoneyAmount,
  WalletOrDisplayCurrency,
} from "@app/types/amounts"
import {
  fetchBreezFee,
  payLightningBreez,
  receivePaymentBreez,
} from "@app/utils/breez-sdk"
import { breezFeeErrorMessage } from "@app/utils/breez-sdk/fee-error-message"
import { CHECK_TRANSACTION_HISTORY_MESSAGE } from "@app/screens/send-bitcoin-screen/payment-details/idempotency-support"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useDisplayCurrency } from "./use-display-currency"
import { useFormatSats } from "./use-format-sats"
import { PaymentType } from "@galoymoney/client"
import { PaymentStatus } from "@breeztech/breez-sdk-spark-react-native"

// A swap that reached the network but has not settled is NOT a success — the
// screens render the two differently.
export type SwapResult = { status: "success" | "pending" }

/** One prepared part of a Cash-to-Bitcoin swap: an invoice ready to be paid. */
export type UsdToBtcPart = {
  lnInvoice: string
  /** The part's planned amount, in Cash wallet cents (progress counts this). */
  cents: number
  /**
   * What IBEX quotes it takes from the Cash wallet for the invoice, before the
   * fee, in cents. Can be a cent or two above `cents`; balance checks use it.
   */
  chargedCents: number
  /** IBEX's fee estimate for paying the invoice, in cents. */
  feeCents: number
  /** The invoice's amount: what the Bitcoin wallet receives. */
  sats: number
}

/**
 * What became of one part's payment from the Cash wallet.
 *
 * - `settled`: the server reports it paid.
 * - `sent`: the server accepted it and it is in flight. It can still fail.
 * - `rejected`: the server answered FAILURE.
 * - `unknown`: anything else, so the payment may or may not have been made.
 *   Never retried, never reported as failed.
 */
export type UsdToBtcPayOutcome =
  | { outcome: "settled" | "sent" | "unknown" }
  | { outcome: "rejected"; message: string }

// App Check loads a native Firebase module when its file is first read.
// useSwap is reached from the hooks index, and so from most of the app, so the
// file is only read when a swap actually asks for the token.
const readAppCheckToken = async (): Promise<string | undefined> => {
  try {
    const { getAppCheckToken } =
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require("@app/screens/get-started-screen/use-device-token") as typeof import("@app/screens/get-started-screen/use-device-token")
    return await getAppCheckToken()
  } catch {
    return undefined
  }
}

export const useSwap = () => {
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()
  const { appConfig } = useAppConfig()

  const { convertMoneyAmount } = usePriceConversion()
  const { formatDisplayAndWalletAmount } = useDisplayCurrency()
  const formatSats = useFormatSats()

  // The fee probe with IBEX's quote of what the Cash wallet is charged for the
  // invoice (invoiceAmount), not only the fee.
  const [lnUsdInvoiceFeeProbe] = useLnUsdInvoiceAmountMutation()
  const [lnUsdInvoiceCreate] = useLnUsdInvoiceCreateMutation()
  const [lnInvoicePaymentSend] = useLnInvoicePaymentSendMutation({
    refetchQueries: [HomeAuthedDocument],
  })

  const { data } = useConversionScreenQuery({
    fetchPolicy: "cache-first",
    returnPartialData: true,
  })

  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)

  const btcBalance = toBtcMoneyAmount(btcWallet?.balance ?? NaN)
  const usdBalance = toUsdMoneyAmount(usdWallet?.balance ?? NaN)

  // Display-only floored balances — the fee/balance checks below keep the raw
  // amounts (#690)
  const spendableBtcBalance = toSpendableBalance(btcBalance)
  const spendableUsdBalance = toSpendableBalance(usdBalance)

  // @ts-expect-error: convertMoneyAmount is undefined until the realtime price loads
  const convertedBTCBalance = convertMoneyAmount(spendableBtcBalance, DisplayCurrency)
  // @ts-expect-error: convertMoneyAmount is undefined until the realtime price loads
  const convertedUsdBalance = convertMoneyAmount(spendableUsdBalance, DisplayCurrency)

  const formattedBtcBalance = formatDisplayAndWalletAmount({
    displayAmount: convertedBTCBalance,
    walletAmount: spendableBtcBalance,
  })
  const formattedUsdBalance = formatDisplayAndWalletAmount({
    displayAmount: convertedUsdBalance,
    walletAmount: spendableUsdBalance,
  })

  const prepareBtcToUsd = async (
    settlementSendAmount: MoneyAmount<WalletOrDisplayCurrency>,
  ) => {
    if (usdWallet && btcWallet) {
      // fetch ibex(USD) invoice
      // @ts-ignore: Unreachable code error
      const convertedAmount = convertMoneyAmount(settlementSendAmount, "USD")
      const invoiceRes = await lnUsdInvoiceCreate({
        variables: {
          input: {
            walletId: usdWallet.id,
            amount: 0,
            memo: "Swap BTC to USD",
          },
        },
      })

      if (invoiceRes.data?.lnUsdInvoiceCreate.invoice) {
        // get the sending fee probe
        const feeRes = await fetchBreezFee({
          paymentType: PaymentType.Lightning,
          paymentRequest: invoiceRes.data?.lnUsdInvoiceCreate.invoice?.paymentRequest,
          amountSats: settlementSendAmount.amount,
        })
        if (!feeRes.err) {
          // check if (amount + fee) is larger than balance
          if ((feeRes.fee || 0) + settlementSendAmount.amount > btcBalance.amount) {
            return {
              data: null,
              err:
                LL.SendBitcoinScreen.amountExceed({
                  balance: formattedBtcBalance,
                }) + " (amount + fee)",
            }
          } else {
            return {
              data: {
                moneyAmount: settlementSendAmount,
                sendingFee: feeRes.fee || 0,
                receivingFee: 0,
                lnInvoice:
                  invoiceRes.data?.lnUsdInvoiceCreate.invoice?.paymentRequest || "",
              },
              err: null,
            }
          }
        } else {
          return {
            data: null,
            err: breezFeeErrorMessage(feeRes.err, LL, formatSats),
          }
        }
      } else {
        return { data: null, err: invoiceRes.data?.lnUsdInvoiceCreate.errors[0].message }
      }
    } else {
      return { data: null, err: "Something went wrong. Please, try again later." }
    }
  }

  const prepareUsdToBtc = async (
    settlementSendAmount: MoneyAmount<WalletOrDisplayCurrency>,
  ): Promise<{ data: any; err: any }> => {
    if (usdWallet && btcWallet) {
      // fetch breez(BTC) invoice
      // @ts-ignore: Unreachable code error
      const convertedAmount = convertMoneyAmount(settlementSendAmount, "BTC")
      const invoiceRes = await receivePaymentBreez(
        convertedAmount.amount,
        "Swap USD to BTC",
      )
      if (invoiceRes.paymentRequest) {
        // get the sending fee probe
        const feeRes = await lnUsdInvoiceFeeProbe({
          variables: {
            input: {
              paymentRequest: invoiceRes.paymentRequest,
              walletId: usdWallet?.id,
            },
          },
        })
        // A probe that failed used to fall through as fee 0, so the user
        // continued to confirmation on a fee we never obtained and met a
        // generic error at send time instead of the real reason here.
        const probeError = feeRes.data?.lnUsdInvoiceFeeProbe.errors?.[0]?.message
        if (probeError) {
          return { data: null, err: probeError }
        }

        const probedFee = feeRes.data?.lnUsdInvoiceFeeProbe.amount
        if (probedFee === null || probedFee === undefined) {
          return { data: null, err: LL.errors.generic() }
        }
        const sendingFee = probedFee
        // What IBEX takes from Cash for the invoice, which can be a cent or two
        // more than the amount asked for: the invoice is in sats, priced at the
        // app's rate, and IBEX converts back at its own and rounds up.
        const quoted = feeRes.data?.lnUsdInvoiceFeeProbe.invoiceAmount
        const chargedAmount =
          typeof quoted === "number" && Number.isFinite(quoted) && quoted > 0
            ? { ...settlementSendAmount, amount: quoted }
            : settlementSendAmount
        if (sendingFee + chargedAmount.amount > usdBalance.amount) {
          return {
            data: null,
            err:
              LL.SendBitcoinScreen.amountExceed({
                balance: formattedUsdBalance,
              }) + " (amount + fee)",
          }
        } else {
          return {
            data: {
              // Shown on the review as what leaves Cash; the plan uses moneyAmount.
              chargedAmount,
              moneyAmount: settlementSendAmount, // @ts-ignore: Unreachable code error
              sendingFee: convertMoneyAmount(toUsdMoneyAmount(sendingFee), "BTC").amount,
              receivingFee: Number(invoiceRes.fee),
              lnInvoice: invoiceRes.paymentRequest,
            },
            err: null,
          }
        }
      } else {
        return { data: null, err: "Something went wrong. Please, try again later." }
      }
    } else {
      return { data: null, err: "Something went wrong. Please, try again later." }
    }
  }

  const swap = async (
    lnInvoice: string,
    fromWalletCurrency: WalletCurrency,
    amount: number,
  ): Promise<SwapResult> => {
    if (!lnInvoice || !usdWallet) {
      throw new Error(LL.errors.generic())
    }

    if (fromWalletCurrency === "USD" || fromWalletCurrency === "USDT") {
      const res = await lnInvoicePaymentSend({
        variables: {
          input: {
            walletId: usdWallet.id,
            paymentRequest: lnInvoice,
            memo: "Swap USD to BTC",
          },
        },
      })

      const payload = res.data?.lnInvoicePaymentSend
      // Errors are checked before status. The server never pairs an error with
      // a non-failed status today — `lnInvoicePaymentSend` returns
      // `{status: FAILURE, errors: [...]}` or `{status, errors: []}`, never
      // both — so this is defensive: it keeps a future PENDING-with-error
      // response from rendering as an ordinary in-flight conversion.
      const errorMessage = payload?.errors?.[0]?.message
      if (errorMessage) throw new Error(errorMessage)

      switch (payload?.status) {
        case PaymentSendResult.Success:
          return { status: "success" }
        case PaymentSendResult.Pending:
          // NOT success: the payment may still fail. Reporting pending as
          // settled is how a conversion that moved no funds showed a success
          // screen.
          return { status: "pending" }
        case PaymentSendResult.AlreadyPaid:
          throw new Error(LL.ReceiveScreen.invoicePaid())
        case PaymentSendResult.Failure:
          // A failure the server reported without an accompanying error.
          throw new Error(LL.errors.generic())
        default:
          // Missing, or a status this client build does not know about —
          // never assume an unrecognised status means the funds moved.
          throw new Error(LL.errors.generic())
      }
    }

    const res = await payLightningBreez(lnInvoice, amount)
    // ENG-720: sdk.sendPayment itself rejected, so the payment may already
    // have left. The history message, which the confirmation screen disarms
    // Convert on, and never res.error, the SDK's raw message.
    if (res.outcomeUnknown) {
      throw new Error(CHECK_TRANSACTION_HISTORY_MESSAGE)
    }
    // Previously a failed Breez send returned undefined here, which the
    // confirmation screen read as "no result" and silently ignored.
    if (!res.success) {
      throw new Error(res.error || LL.errors.generic())
    }
    if (res.payment?.payment?.status === PaymentStatus.Failed) {
      throw new Error(LL.errors.generic())
    }
    // Anything not explicitly Completed is reported as still in flight rather
    // than assumed settled.
    const settled = res.payment?.payment?.status === PaymentStatus.Completed
    return { status: settled ? "success" : "pending" }
  }

  /**
   * Prepares one part of a Cash-to-Bitcoin swap run: a fresh Bitcoin wallet
   * invoice for `cents` at the current price, and IBEX's fee for paying it.
   *
   * `availableCents` is what the run believes is left in the Cash wallet. When
   * the part plus its fee would not fit, the part is made once more for what
   * does fit: per-part fees round up, so the last part of a "convert it all"
   * swap would otherwise always come up a few cents short. Throws what the
   * Breez invoice call and the fee probe throw; the run catches it.
   */
  const prepareUsdToBtcPart = async ({
    cents,
    availableCents,
  }: {
    cents: number
    availableCents?: number
  }): Promise<{ data: UsdToBtcPart; err: null } | { data: null; err: string }> => {
    if (!usdWallet || !btcWallet || !convertMoneyAmount) {
      return { data: null, err: LL.errors.generic() }
    }

    const attempt = async (
      amountCents: number,
    ): Promise<{ data: UsdToBtcPart; err: null } | { data: null; err: string }> => {
      const sats = convertMoneyAmount(toUsdMoneyAmount(amountCents), "BTC").amount
      if (!(sats > 0)) return { data: null, err: LL.errors.generic() }

      const invoiceRes = await receivePaymentBreez(sats, "Swap USD to BTC")
      if (!invoiceRes.paymentRequest) return { data: null, err: LL.errors.generic() }

      const feeRes = await lnUsdInvoiceFeeProbe({
        variables: {
          input: { paymentRequest: invoiceRes.paymentRequest, walletId: usdWallet.id },
        },
      })
      const probeError = feeRes.data?.lnUsdInvoiceFeeProbe.errors?.[0]?.message
      if (probeError) return { data: null, err: probeError }
      const feeCents = feeRes.data?.lnUsdInvoiceFeeProbe.amount
      if (feeCents === null || feeCents === undefined) {
        return { data: null, err: LL.errors.generic() }
      }

      // What IBEX takes from Cash for this part (see prepareUsdToBtc).
      const quoted = feeRes.data?.lnUsdInvoiceFeeProbe.invoiceAmount
      return {
        data: {
          lnInvoice: invoiceRes.paymentRequest,
          cents: amountCents,
          chargedCents:
            typeof quoted === "number" && Number.isFinite(quoted) && quoted > 0
              ? quoted
              : amountCents,
          feeCents,
          sats,
        },
        err: null,
      }
    }

    const tooMuch = {
      data: null,
      err:
        LL.SendBitcoinScreen.amountExceed({ balance: formattedUsdBalance }) +
        " (amount + fee)",
    }

    const first = await attempt(cents)
    if (!first.data || availableCents === undefined) return first
    if (first.data.chargedCents + first.data.feeCents <= availableCents) return first

    // Leave room for IBEX's quote coming in above the amount asked for, as the
    // first one did.
    const drift = Math.max(0, first.data.chargedCents - first.data.cents)
    const fitting = Math.floor(availableCents - first.data.feeCents - drift)
    if (fitting <= 0) return tooMuch
    const second = await attempt(fitting)
    if (!second.data) return second
    if (second.data.chargedCents + second.data.feeCents > availableCents) return tooMuch
    return second
  }

  /**
   * Pays one prepared part from the Cash wallet and says what is known about
   * it. Never throws: a run has to tell "refused" from "may have been paid"
   * to know what it can claim.
   *
   * Only the server's own FAILURE counts as `rejected`. Everything the phone
   * cannot read as a plain refusal is `unknown`: a lost request or response,
   * a top-level error, a missing or unrecognised status, an error riding on a
   * non-failed status, and ALREADY_PAID, which for an invoice made seconds
   * ago can only mean an earlier request for it got through.
   */
  const payUsdToBtcPart = async (lnInvoice: string): Promise<UsdToBtcPayOutcome> => {
    if (!lnInvoice || !usdWallet) {
      return { outcome: "rejected", message: LL.errors.generic() }
    }

    let payload
    try {
      const res = await lnInvoicePaymentSend({
        variables: {
          input: {
            walletId: usdWallet.id,
            paymentRequest: lnInvoice,
            memo: "Swap USD to BTC",
          },
        },
      })
      payload = res.data?.lnInvoicePaymentSend
    } catch {
      return { outcome: "unknown" }
    }

    const errorMessage = payload?.errors?.[0]?.message
    if (payload?.status === PaymentSendResult.Failure) {
      return { outcome: "rejected", message: errorMessage || LL.errors.generic() }
    }
    if (errorMessage) return { outcome: "unknown" }
    if (payload?.status === PaymentSendResult.Success) return { outcome: "settled" }
    if (payload?.status === PaymentSendResult.Pending) return { outcome: "sent" }
    return { outcome: "unknown" }
  }

  /**
   * What the server says became of a Cash-to-Bitcoin payment it accepted:
   * see send-verdict.ts. "unknown" whenever it cannot be read.
   */
  const readUsdToBtcSendVerdict = async (lnInvoice: string): Promise<SendVerdict> => {
    if (!lnInvoice || !usdWallet) return "unknown"
    return readSendVerdict({
      headers: async () => {
        const appCheckToken = await readAppCheckToken()
        return {
          ...(appConfig.token ? { authorization: `Bearer ${appConfig.token}` } : {}),
          ...(appCheckToken ? { Appcheck: appCheckToken } : {}),
        }
      },
      endpoint: appConfig.galoyInstance.graphqlUri,
      walletId: usdWallet.id,
      paymentRequest: lnInvoice,
    })
  }

  return {
    prepareBtcToUsd,
    prepareUsdToBtc,
    prepareUsdToBtcPart,
    payUsdToBtcPart,
    readUsdToBtcSendVerdict,
    swap,
    /** The Cash wallet's balance in cents, NaN until it has loaded. */
    usdBalanceCents: usdBalance.amount,
  }
}
