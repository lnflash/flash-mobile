import { useCallback, useEffect, useRef } from "react"
import { Alert } from "react-native"
import { StackNavigationProp } from "@react-navigation/stack"
import { PaymentType } from "@galoymoney/client"

import { LNURL_DOMAINS } from "@app/config"
import {
  useAccountDefaultWalletLazyQuery,
  useScanningQrCodeScreenQuery,
} from "@app/graphql/generated"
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

// What the order screen does when the send flow comes back with { paid: true }:
// mark the handed-off invoice paid, clear the param so it acts once, and ask
// the page to check the order now. The page is not reloaded.
export const applyPaidReturn = ({
  paid,
  markPaid,
  clearParam,
  poll,
}: {
  paid: boolean | undefined
  markPaid: () => void
  clearParam: () => void
  poll: () => void
}): boolean => {
  if (paid !== true) return false
  markPaid()
  clearParam()
  poll()
  return true
}

// Hands the order's invoice to the app's existing send flow, exactly as a
// scanned invoice: parseDestination, then the details screen, where the person
// sees the amount and confirms. This hook never pays anything itself.
export const useCardOrderPay = (navigation: CardOrderNavigation) => {
  const { LL } = useI18nContext()
  const [accountDefaultWalletQuery] = useAccountDefaultWalletLazyQuery({
    fetchPolicy: "no-cache",
  })
  const { data } = useScanningQrCodeScreenQuery({ skip: !useIsAuthed() })
  const wallets = data?.me?.defaultAccount.wallets
  const bitcoinNetwork = data?.globals?.network

  // Guard against a second hand-off: set when one starts, cleared when this
  // screen is focused again (the person came back from the send flow).
  const inFlight = useRef(false)
  const lastInvoice = useRef<string | null>(null)
  const paidInvoices = useRef(new Set<string>())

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

  const alreadyPaid = useCallback(() => {
    Alert.alert(LL.CardOrderScreen.alreadyPaid())
  }, [LL])

  const onPay = useCallback(
    async (invoice: string): Promise<void> => {
      if (inFlight.current) return
      if (paidInvoices.current.has(invoice)) {
        alreadyPaid()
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

      // The paid mark may have landed while the invoice was being read.
      if (paidInvoices.current.has(invoice)) {
        releaseHandOff()
        alreadyPaid()
        return
      }

      if (isPayableInvoice(destination)) {
        // The person left the order screen while the invoice was read.
        if (!navigation.isFocused()) {
          releaseHandOff()
          return
        }
        lastInvoice.current = invoice
        navigation.navigate("sendBitcoinDetails", { paymentDestination: destination })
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
      alreadyPaid,
      bitcoinNetwork,
      releaseHandOff,
      cannotPay,
      navigation,
      wallets,
    ],
  )

  const markPaid = useCallback(() => {
    if (lastInvoice.current) paidInvoices.current.add(lastInvoice.current)
  }, [])

  return { onPay, markPaid }
}
