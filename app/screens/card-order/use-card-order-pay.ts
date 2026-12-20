import { useCallback, useEffect, useMemo, useRef } from "react"
import { Alert } from "react-native"
import { StackNavigationProp } from "@react-navigation/stack"
import { PaymentType } from "@galoymoney/client"

import { LNURL_DOMAINS } from "@app/config"
import {
  useAccountDefaultWalletLazyQuery,
  useScanningQrCodeScreenQuery,
  useSendBitcoinConfirmationScreenQuery,
  WalletCurrency,
} from "@app/graphql/generated"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { MoneyAmount, toUsdMoneyAmount } from "@app/types/amounts"
import { usePriceConversion } from "@app/hooks/use-price-conversion"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { parseDestination } from "@app/screens/send-bitcoin-screen/payment-destination"
import {
  DestinationDirection,
  InvalidDestinationReason,
  ParseDestinationResult,
  PaymentDestination,
} from "@app/screens/send-bitcoin-screen/payment-destination/index.types"

import { isInvoice } from "./card-order-bridge"
import { checkOrderInvoice } from "./card-order-checks"

type CardOrderNavigation = StackNavigationProp<RootStackParamList, "CardOrder">

// Only a Lightning invoice to send, with its own amount, goes on to the send
// flow. Receive links, LNURL, on-chain, usernames and amountless invoices stop.
export const isPayableInvoice = (
  destination: ParseDestinationResult,
): destination is PaymentDestination => {
  if (!destination.valid) return false
  if (destination.destinationDirection !== DestinationDirection.Send) return false
  const parsed = destination.validDestination
  return (
    parsed.paymentType === PaymentType.Lightning &&
    typeof parsed.amount === "number" &&
    parsed.amount > 0
  )
}

// What the order screen does when Done on the send success screen brings the
// person back with { checkOrder: true }: clear the param so it acts once, and
// ask the page to check the order with the order service now. The app claims
// nothing about the order: only the page, from the order service, shows Paid.
// A cancel or a failure in the send flow pops back without the param, so the
// screen just returns. The page is not reloaded.
export const applyPaymentReturn = ({
  checkOrder,
  clearParam,
  poll,
}: {
  checkOrder: boolean | undefined
  clearParam: () => void
  poll: () => void
}): boolean => {
  if (checkOrder !== true) return false
  clearParam()
  poll()
  return true
}

// Hands the order's invoice to the app's existing send flow, exactly as a
// scanned invoice: parseDestination, then the details screen, where the person
// sees the amount and confirms. This hook never pays anything itself.
//
// A second payment of an invoice that is already paid is refused by the
// wallet back end (PaymentSendStatus.AlreadyPaid, shown by the confirmation
// screen as an error), but a new invoice for the same order is not. So for
// the life of the order screen the hook remembers each order whose hand-off
// came back through Done (markHandOffPaid) and refuses a later pay for it.
// The confirmation screen reaches the success screen, and so Done, on
// SUCCESS or PENDING, so a pending payment also counts as paid here: refusing
// a second payment while the first may still settle is the safe choice. If a
// pending payment later fails, the person can pay again after leaving and
// reopening the order screen. This is only a local guard: the app still
// shows no paid state of its own; only the page, from the order service, does.
// An order whose hand-off was backed out of, or failed, can still be paid.
// It also stops a second hand-off while one is in flight.
export const useCardOrderPay = (
  navigation: CardOrderNavigation,
  { basicAuth }: { basicAuth?: { username: string; password: string } } = {},
) => {
  const { LL } = useI18nContext()
  const [accountDefaultWalletQuery] = useAccountDefaultWalletLazyQuery({
    fetchPolicy: "no-cache",
  })
  const isAuthed = useIsAuthed()
  const { data } = useScanningQrCodeScreenQuery({ skip: !isAuthed })
  // The Cash wallet and its balance, for paying straight from the confirm screen.
  const { data: confirmData } = useSendBitcoinConfirmationScreenQuery({ skip: !isAuthed })
  const { convertMoneyAmount } = usePriceConversion()
  const cashWallet = getCashWallet(confirmData?.me?.defaultAccount?.wallets)
  // The account's own wallets with a known balance; undefined until loaded.
  const confirmWallets = confirmData?.me?.defaultAccount?.wallets
  const ownWallets = useMemo(
    () => confirmWallets?.filter((wallet) => !wallet.isExternal),
    [confirmWallets],
  )
  const wallets = data?.me?.defaultAccount.wallets
  const bitcoinNetwork = data?.globals?.network

  // Guard against a second hand-off: set when one starts, cleared when this
  // screen is focused again (the person came back from the send flow).
  const inFlight = useRef(false)
  // The order of the latest hand-off, and the orders whose hand-off ended in
  // Done on the success screen.
  const handOffOrder = useRef<string | undefined>(undefined)
  const paidOrders = useRef(new Set<string>())

  useEffect(
    () =>
      navigation.addListener("focus", () => {
        inFlight.current = false
      }),
    [navigation],
  )

  const releaseHandOff = useCallback(() => {
    inFlight.current = false
  }, [])

  const cannotPay = useCallback(() => {
    Alert.alert(LL.CardOrderScreen.cannotPay())
  }, [LL])

  // Called when Done on the success screen brings the person back here: the
  // latest hand-off's order counts as paid from now on.
  const markHandOffPaid = useCallback(() => {
    if (handOffOrder.current !== undefined) {
      paidOrders.current.add(handOffOrder.current)
    }
    handOffOrder.current = undefined
  }, [])

  const onPay = useCallback(
    async (invoice: string, orderId?: string): Promise<void> => {
      if (inFlight.current) return
      if (orderId !== undefined && paidOrders.current.has(orderId)) {
        cannotPay()
        return
      }
      if (!isInvoice(invoice) || !wallets || !bitcoinNetwork) {
        cannotPay()
        return
      }

      inFlight.current = true
      let destination: ParseDestinationResult
      try {
        destination = await parseDestination({
          rawInput: invoice,
          myWalletIds: wallets.map((wallet) => wallet.id),
          bitcoinNetwork,
          lnurlDomains: LNURL_DOMAINS,
          accountDefaultWalletQuery,
        })
      } catch {
        releaseHandOff()
        cannotPay()
        return
      }

      if (isPayableInvoice(destination)) {
        // The person left the order screen while the invoice was read.
        if (!navigation.isFocused()) {
          releaseHandOff()
          return
        }
        // An order's invoice is paid only once the order service, asked over
        // the app's own connection, says it is that order's open invoice.
        // The order's own dollar total, shown on the confirm screen for a
        // Cash payment instead of the invoice's sats converted at the app's price.
        let orderTotal: MoneyAmount<WalletCurrency> | undefined
        if (orderId !== undefined) {
          const checked = await checkOrderInvoice({ orderId, invoice, basicAuth })
          if (!checked) {
            releaseHandOff()
            cannotPay()
            return
          }
          if (!navigation.isFocused()) {
            releaseHandOff()
            return
          }
          // Shown only when it agrees with the invoice itself (its sats at the
          // app's price, within a few cents or 1%), so a wrong total from the
          // order service can never hide what the invoice actually asks for.
          if (checked.totalCents !== undefined && cashWallet && convertMoneyAmount) {
            const estimate = destination.createPaymentDetail({
              convertMoneyAmount,
              sendingWalletDescriptor: {
                id: cashWallet.id,
                currency: cashWallet.walletCurrency,
              },
            }).settlementAmount.amount
            const tolerance = Math.max(5, Math.ceil(checked.totalCents * 0.01))
            if (estimate > 0 && Math.abs(checked.totalCents - estimate) <= tolerance) {
              orderTotal = toUsdMoneyAmount(
                checked.totalCents,
              ) as MoneyAmount<WalletCurrency>
            }
          }
        }
        // A checked order with enough in the Cash wallet goes straight to the
        // confirm screen, paid from Cash. The amount there is the invoice's own.
        // When the balances are known and no wallet covers the order, nothing
        // opens: the send flow could only say the amount exceeds the balance,
        // and would hide the page's QR and Copy, which another wallet can pay.
        // Without a checked order, a price or known balances, or when another
        // wallet covers it, the details screen opens as before, where a wallet
        // can be chosen.
        if (orderId !== undefined && convertMoneyAmount && ownWallets) {
          const payDestination = destination
          const covers = (wallet: {
            id: string
            walletCurrency: WalletCurrency
            balance?: number | null
          }) => {
            const paymentDetail = payDestination.createPaymentDetail({
              convertMoneyAmount,
              sendingWalletDescriptor: {
                id: wallet.id,
                currency: wallet.walletCurrency,
              },
            })
            // For Cash, the larger of the estimate and the order's own total:
            // the confirm screen shows the total, so the balance must cover it.
            const needed =
              wallet.id === cashWallet?.id && orderTotal
                ? Math.max(paymentDetail.settlementAmount.amount, orderTotal.amount)
                : paymentDetail.settlementAmount.amount
            const ok =
              Boolean(paymentDetail.sendPaymentMutation) &&
              needed > 0 &&
              typeof wallet.balance === "number" &&
              needed <= wallet.balance
            return ok ? paymentDetail : undefined
          }
          const fromCash = cashWallet ? covers(cashWallet) : undefined
          if (fromCash) {
            handOffOrder.current = orderId
            navigation.navigate("sendBitcoinConfirmation", {
              paymentDetail: fromCash,
              ...(orderTotal ? { invoiceAmount: orderTotal } : {}),
              cardOrderHandOff: true,
            })
            return
          }
          const anyCovers = ownWallets.some(
            (wallet) => wallet.id !== cashWallet?.id && covers(wallet) !== undefined,
          )
          if (!anyCovers) {
            releaseHandOff()
            Alert.alert(LL.CardOrderScreen.notEnoughBalance())
            return
          }
        }
        handOffOrder.current = orderId
        // The marker rides through details, confirmation and success, so only
        // this payment's Done comes back here (sendDoneTarget).
        navigation.navigate("sendBitcoinDetails", {
          paymentDestination: destination,
          ...(orderTotal ? { invoiceAmount: orderTotal } : {}),
          cardOrderHandOff: true,
        })
        return
      }

      releaseHandOff()
      if (
        !destination.valid &&
        destination.invalidReason === InvalidDestinationReason.InvoiceExpired
      ) {
        Alert.alert(
          LL.ScanningQRCodeScreen.invalidTitle(),
          LL.ScanningQRCodeScreen.expiredContent({ found: invoice }),
        )
        return
      }
      cannotPay()
    },
    [
      LL,
      accountDefaultWalletQuery,
      bitcoinNetwork,
      releaseHandOff,
      cannotPay,
      navigation,
      wallets,
      cashWallet,
      ownWallets,
      convertMoneyAmount,
      basicAuth,
    ],
  )

  return { onPay, markHandOffPaid }
}
