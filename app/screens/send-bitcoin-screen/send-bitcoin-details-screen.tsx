import React, { useEffect, useState, useCallback, useMemo, useRef } from "react"
import { View, Alert, ActivityIndicator } from "react-native"
import { makeStyles } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { StackScreenProps } from "@react-navigation/stack"
import { getCrashlytics } from "@react-native-firebase/crashlytics"

// components
import { PrimaryBtn } from "@app/components/buttons"
import { SendBitcoinDetailsExtraInfo } from "./send-bitcoin-details-extra-info"
import { Screen } from "@app/components/screen"
import { Fees } from "@app/components/refund-flow"
import {
  ChooseWallet,
  DetailAmountNote,
  DetailDestination,
  OnchainFeeShortfall,
} from "@app/components/send-flow"

// gql
import {
  useSendBitcoinDetailsScreenQuery,
  useSendBitcoinInternalLimitsQuery,
  useSendBitcoinWithdrawalLimitsQuery,
  WalletCurrency,
} from "@app/graphql/generated"
import { decodeInvoiceString, Network as NetworkLibGaloy } from "@galoymoney/client"
import { getCashWallet } from "@app/graphql/wallets-utils"

// hooks
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useLevel } from "@app/graphql/level-context"
import {
  useActivityIndicator,
  useBreez,
  useFormatSats,
  useIbexFee,
  usePriceConversion,
} from "@app/hooks"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { useI18nContext } from "@app/i18n/i18n-react"
import { usePersistentStateContext } from "@app/store/persistent-state"

// types
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { GetFee, PaymentDetail } from "./payment-details/index.types"
import { LnUrlPayServiceResponse, Satoshis } from "lnurl-pay/dist/types/types"

// utils
import {
  BtcMoneyAmount,
  DisplayCurrency,
  MoneyAmount,
  toBtcMoneyAmount,
  toSpendableBalance,
  toUsdMoneyAmount,
  WalletOrDisplayCurrency,
} from "@app/types/amounts"
import {
  cashCentsToDeliverSats,
  cashOnchainMinimumCents,
  isValidAmount,
} from "./payment-details"
import { noteInvoiceFirstSight } from "./invoice-expiry"
import { buildMaxAmountButton } from "./max-amount-button"
import { maxAmountButtonStrings } from "./max-amount-button-strings"
import {
  makeLnurlFeeProbe,
  makeLnurlProbeCache,
  mintProbeInvoice,
} from "./lnurl-fee-probe"
import { mintLnurlSendInvoice } from "./lnurl-send-invoice"
import { MaxAmountButton } from "@app/components/amount-input-screen"
import { utils } from "lnurl-pay"
import {
  fetchBreezFee,
  fetchBreezOnchainFees,
  fetchLnurlPayRequest,
} from "@app/utils/breez-sdk"
import { LnurlLimits, lnurlLimitsFromPayRequest } from "@app/utils/breez-sdk/fee-errors"
import { breezFeeErrorMessage } from "@app/utils/breez-sdk/fee-error-message"
import {
  cashAccountCanPay,
  ONCHAIN_MIN_SEND_SATS,
  ONCHAIN_QUOTE_DEBOUNCE_MS,
  ONCHAIN_SPEEDS,
  OnchainSpeed,
  OnchainSpeedFees,
  planOnchainSpeeds,
  resolveSelectedSpeed,
} from "./onchain-speed-options"
import type { LnurlPayRequestDetails } from "@breeztech/breez-sdk-spark-react-native"

type Props = StackScreenProps<RootStackParamList, "sendBitcoinDetails">

const HOLD_MS = 4000

const network = "mainnet" // data?.globals?.network

const SendBitcoinDetailsScreen: React.FC<Props> = ({ navigation, route }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { currentLevel } = useLevel()
  const { btcWallet } = useBreez()
  const { persistentState } = usePersistentStateContext()
  const { convertMoneyAmount: _convertMoneyAmount } = usePriceConversion()
  const {
    zeroDisplayAmount,
    formatDisplayAndWalletAmount,
    moneyAmountToDisplayCurrencyString,
  } = useDisplayCurrency()
  const { toggleActivityIndicator } = useActivityIndicator()
  const getIbexFee = useIbexFee()

  const {
    paymentDestination,
    flashUserAddress,
    isFromFlashcard,
    invoiceAmount,
    cardOrderHandOff,
  } = route.params

  const [isLoadingLnurl, setIsLoadingLnurl] = useState(false)
  const [paymentDetail, setPaymentDetail] = useState<PaymentDetail<WalletCurrency>>()
  const [receiverLimits, setReceiverLimits] = useState<LnurlLimits | null>(null)
  const [receiverPayRequest, setReceiverPayRequest] =
    useState<LnurlPayRequestDetails | null>(null)
  const [asyncErrorMessage, setAsyncErrorMessage] = useState("")
  const [selectedFeeType, setSelectedFeeType] = useState<"fast" | "medium" | "slow">()
  // The Bitcoin Account onchain quote for every speed, with the amount and
  // destination it was asked for, so a quote is only ever read against them.
  const [onchainQuote, setOnchainQuote] = useState<{
    destination: string
    amountSats: number
    fees: OnchainSpeedFees
  } | null>(null)
  const onchainQuoteRequestId = useRef(0)
  const [isProcessing, setIsProcessing] = useState(false)
  // What the LNURL probe already asked the receiver, for the life of this
  // screen: completed prices and outstanding invoice mints. Every probe that
  // reaches the receiver mints a real invoice, so the memo is what keeps
  // repeated MAX taps from orphaning invoices and tripping rate limits.
  const lnurlProbeCache = useRef(makeLnurlProbeCache())
  const { data } = useSendBitcoinDetailsScreenQuery({
    fetchPolicy: "cache-first",
    returnPartialData: true,
    skip: !useIsAuthed(),
  })
  const { data: withdrawalLimitsData } = useSendBitcoinWithdrawalLimitsQuery({
    fetchPolicy: "no-cache",
    skip:
      !useIsAuthed() ||
      !paymentDetail?.paymentType ||
      paymentDetail.paymentType === "intraledger",
  })
  const { data: intraledgerLimitsData } = useSendBitcoinInternalLimitsQuery({
    fetchPolicy: "no-cache",
    skip:
      !useIsAuthed() ||
      !paymentDetail?.paymentType ||
      paymentDetail.paymentType !== "intraledger",
  })

  const defaultWallet = persistentState.defaultWallet

  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)
  const usdBalanceMoneyAmount = toUsdMoneyAmount(usdWallet?.balance)
  const btcBalanceMoneyAmount = toBtcMoneyAmount(btcWallet.balance || btcWallet?.balance)

  useEffect(() => {
    // we are caching the _convertMoneyAmount when the screen loads.
    // this is because the _convertMoneyAmount can change while the user is on this screen
    // and we don't want to update the payment detail with a new convertMoneyAmount
    if (_convertMoneyAmount) {
      setPaymentDetail(
        (paymentDetail) =>
          paymentDetail && paymentDetail.setConvertMoneyAmount(_convertMoneyAmount),
      )
    }
  }, [_convertMoneyAmount])

  // we set the default values when the screen loads
  // this only run once (doesn't re-run after paymentDetail is set)
  useEffect(() => {
    if (!(paymentDetail || !defaultWallet || !_convertMoneyAmount)) {
      let initialPaymentDetail = paymentDestination.createPaymentDetail({
        convertMoneyAmount: _convertMoneyAmount,
        sendingWalletDescriptor: {
          id: defaultWallet.id,
          currency: defaultWallet.walletCurrency,
        },
      })

      // Start with usd as the unit of account
      if (initialPaymentDetail.canSetAmount) {
        initialPaymentDetail = initialPaymentDetail.setAmount(zeroDisplayAmount)
      }

      setPaymentDetail(initialPaymentDetail)
    }
  }, [
    paymentDestination,
    _convertMoneyAmount,
    paymentDetail,
    defaultWallet,
    zeroDisplayAmount,
  ])

  // Backstop reading of the expiry clock, not the primary one. A scanned or
  // pasted bolt11 has already been registered at parse time, one instant after
  // it was certified alive (payment-destination/lightning.ts) — and that is
  // the reading that matters, since the pause on the destination screen and in
  // ConfirmDestinationModal happens before this screen ever mounts (ENG-555).
  //
  // This call exists for anything holding a bolt11 that did not arrive through
  // that path, and because the time spent HERE picking a wallet and typing an
  // amount is itself unbounded, while the confirm screen's own reading starts
  // at its mount and would see zero elapsed time.
  //
  // Registration is idempotent and keyed by the bolt11 itself, so both the
  // parse-time reading and the confirm screen's identical call resolve to the
  // earliest sighting. LNURL details have no invoice until Next mints one, so
  // nothing is recorded for them here — which is correct: their first sighting
  // really is on the confirm screen.
  useEffect(() => {
    if (paymentDetail?.paymentRequest) {
      noteInvoiceFirstSight(paymentDetail.paymentRequest, Math.floor(Date.now() / 1000))
    }
  }, [paymentDetail?.paymentRequest])

  // Resolve the receiver's LNURL-pay limits once per destination so the
  // amount can be validated as the user types (BTC wallet pays Flash
  // addresses and LNURL destinations through LNURL-pay).
  useEffect(() => {
    if (!paymentDetail) return
    if (paymentDetail.sendingWalletDescriptor.currency !== "BTC") {
      setReceiverLimits(null)
      setReceiverPayRequest(null)
      return
    }
    const { paymentType } = paymentDetail
    if (paymentType !== "intraledger" && paymentType !== "lnurl") {
      setReceiverLimits(null)
      setReceiverPayRequest(null)
      return
    }

    if (paymentType === "lnurl" && paymentDetail.lnurlParams) {
      setReceiverLimits({
        minSats: paymentDetail.lnurlParams.min,
        maxSats: paymentDetail.lnurlParams.max,
      })
      return
    }

    let cancelled = false
    fetchLnurlPayRequest(flashUserAddress || paymentDetail.destination).then(
      (payRequest) => {
        if (cancelled) return
        setReceiverPayRequest(payRequest)
        setReceiverLimits(lnurlLimitsFromPayRequest(payRequest ?? undefined))
      },
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    paymentDetail?.paymentType,
    paymentDetail?.sendingWalletDescriptor.currency,
    paymentDetail?.destination,
    flashUserAddress,
  ])

  const formatSats = useFormatSats()

  const fetchSendingFee = async (pd: PaymentDetail<WalletCurrency>) => {
    if (pd) {
      if (pd?.sendingWalletDescriptor.currency === "BTC") {
        const { fee, err } = await fetchBreezFee({
          paymentType: pd.paymentType,
          paymentRequest: flashUserAddress || pd.destination,
          amountSats: pd.settlementAmount.amount,
          selectedFeeType,
          knownPayRequest: receiverPayRequest ?? undefined,
        })
        if (fee === null && err) {
          setAsyncErrorMessage(breezFeeErrorMessage(err, LL, formatSats))
          return false
        }
        if (
          _convertMoneyAmount &&
          fee !== null &&
          pd.settlementAmount.amount + fee > btcWallet.balance
        ) {
          // Display-only: floor the balance shown in the error message (#690)
          const spendableBalance = toSpendableBalance(btcBalanceMoneyAmount)
          const amount = formatDisplayAndWalletAmount({
            displayAmount: _convertMoneyAmount(spendableBalance, DisplayCurrency),
            walletAmount: spendableBalance,
          })
          // Formatted as the confirm screen shows the Bitcoin Account fee.
          const feeAmount = toBtcMoneyAmount(fee)
          setAsyncErrorMessage(
            LL.SendBitcoinScreen.amountPlusFeeExceed({
              fee: formatDisplayAndWalletAmount({
                displayAmount: _convertMoneyAmount(feeAmount, DisplayCurrency),
                walletAmount: feeAmount,
              }),
              balance: amount,
            }),
          )
          return false
        }
      } else {
        const estimatedFee = await getIbexFee(pd.getFee)
        if (
          _convertMoneyAmount &&
          estimatedFee &&
          pd.settlementAmount.amount + estimatedFee?.amount > usdBalanceMoneyAmount.amount
        ) {
          // Display-only: floor the balance shown in the error message (#690)
          const spendableBalance = toSpendableBalance(usdBalanceMoneyAmount)
          const amount = formatDisplayAndWalletAmount({
            displayAmount: _convertMoneyAmount(spendableBalance, DisplayCurrency),
            walletAmount: spendableBalance,
          })
          // In USD like the balance beside it: a USDT fee would otherwise
          // print its figure twice under a USD display currency.
          const feeAmount = toUsdMoneyAmount(estimatedFee.amount)
          setAsyncErrorMessage(
            LL.SendBitcoinScreen.amountPlusFeeExceed({
              fee: formatDisplayAndWalletAmount({
                displayAmount: _convertMoneyAmount(feeAmount, DisplayCurrency),
                walletAmount: feeAmount,
              }),
              balance: amount,
            }),
          )
          return false
        }
      }
      return true
    }
  }

  // Add timeout wrapper for operations
  const withTimeout = useCallback(
    <T,>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
      return Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          setTimeout(
            () => reject(new Error(`Operation timed out after ${timeoutMs}ms`)),
            timeoutMs,
          )
        }),
      ])
    },
    [],
  )

  // Safe error handler that prevents app freezing
  const handleCriticalError = useCallback(
    (error: any, context: string) => {
      console.error(`Critical error in ${context}:`, error)
      getCrashlytics().recordError(
        error instanceof Error ? error : new Error(String(error)),
      )

      // Show user-friendly error and offer to reload
      Alert.alert(
        "Something went wrong",
        `There was an issue processing your request. Would you like to try again or go back?`,
        [
          {
            text: "Go Back",
            onPress: () => navigation.goBack(),
            style: "cancel",
          },
          {
            text: "Try Again",
            onPress: () => {
              setAsyncErrorMessage("")
              setIsProcessing(false)
              setIsLoadingLnurl(false)
              toggleActivityIndicator(false)
            },
          },
        ],
      )
    },
    [navigation, toggleActivityIndicator],
  )

  const goToNextScreen =
    (paymentDetail?.sendPaymentMutation ||
      (paymentDetail?.paymentType === "lnurl" && paymentDetail?.unitOfAccountAmount)) &&
    (async () => {
      if (isProcessing) return

      try {
        setIsProcessing(true)
        toggleActivityIndicator(true)
        let paymentDetailForConfirmation: PaymentDetail<WalletCurrency> = paymentDetail

        if (paymentDetail.paymentType === "lnurl") {
          const lnurlParams = paymentDetail?.lnurlParams
          try {
            setIsLoadingLnurl(true)

            const btcAmount = paymentDetail.convertMoneyAmount(
              paymentDetail.unitOfAccountAmount,
              "BTC",
            )

            const requestInvoiceParams: {
              lnUrlOrAddress: string
              params?: LnUrlPayServiceResponse
              tokens: Satoshis
              comment?: string
            } = {
              lnUrlOrAddress: paymentDetail.destination,
              // A card's service may round the amount, which the direct
              // request would take for a wrong invoice.
              params: isFromFlashcard ? undefined : lnurlParams,
              tokens: utils.toSats(btcAmount.amount),
            }

            if (lnurlParams?.commentAllowed) {
              requestInvoiceParams.comment = paymentDetail.memo
            }

            // Add timeout to LNURL request (30 seconds)
            const result = await withTimeout(
              mintLnurlSendInvoice(requestInvoiceParams),
              30000,
            )

            setIsLoadingLnurl(false)
            const invoice = result.invoice
            const decodedInvoice = decodeInvoiceString(
              invoice,
              network as NetworkLibGaloy,
            )

            const invoiceAmountSats = Math.round(
              Number(decodedInvoice.millisatoshis) / 1000,
            )
            const requestedAmountSats = btcAmount.amount
            const amountDifference = Math.abs(invoiceAmountSats - requestedAmountSats)

            // For flashcard reloads, allow small rounding differences (up to 15 sats)
            // This accommodates flashcard servers that may round amounts
            if (isFromFlashcard) {
              if (amountDifference > 15) {
                setAsyncErrorMessage(
                  `Flashcard server returned ${invoiceAmountSats} sats but you requested ${requestedAmountSats} sats. Please try a different amount.`,
                )
                return
              }
              // Use the amount from the invoice for flashcard reloads to handle rounding
              const adjustedBtcAmount = toBtcMoneyAmount(invoiceAmountSats)
              paymentDetailForConfirmation = paymentDetail.setInvoice({
                paymentRequest: invoice,
                paymentRequestAmount: adjustedBtcAmount,
              })
            } else {
              // For regular LNURL payments, maintain strict validation
              if (invoiceAmountSats !== requestedAmountSats) {
                setAsyncErrorMessage(LL.SendBitcoinScreen.lnurlInvoiceIncorrectAmount())
                return
              }
              paymentDetailForConfirmation = paymentDetail.setInvoice({
                paymentRequest: invoice,
                paymentRequestAmount: btcAmount,
              })
            }
          } catch (error) {
            setIsLoadingLnurl(false)
            if (error instanceof Error) {
              getCrashlytics().recordError(error)
              if (error.message.includes("timed out")) {
                setAsyncErrorMessage(
                  "Request timed out. Please check your connection and try again.",
                )
              } else {
                setAsyncErrorMessage(LL.SendBitcoinScreen.failedToFetchLnurlInvoice())
              }
            } else {
              setAsyncErrorMessage("An unexpected error occurred. Please try again.")
            }
            return
          }
        }

        const res = await withTimeout(
          fetchSendingFee(paymentDetailForConfirmation),
          15000,
        )

        if (res && paymentDetailForConfirmation.sendPaymentMutation) {
          navigation.navigate("sendBitcoinConfirmation", {
            paymentDetail: paymentDetailForConfirmation,
            flashUserAddress,
            selectedFeeType,
            invoiceAmount,
            // Only the eCash Card order screen's hand-off carries this marker.
            ...(cardOrderHandOff === true ? { cardOrderHandOff: true } : {}),
          })
        }
      } catch (error) {
        handleCriticalError(error, "goToNextScreen")
      } finally {
        setIsProcessing(false)
        toggleActivityIndicator(false)
        setIsLoadingLnurl(false)
      }
    })

  // MAX chip on the amount screen (issue #512). Payment knowledge stays here
  // in the send flow — the amount screen just renders the chip and applies
  // the computed amount. The glue itself lives in the dependency-injected
  // factory (max-amount-button.ts) so it is unit-testable; this only binds
  // the screen's hooks and payment detail into it.
  const buildMaxButtonForPaymentDetail = (): MaxAmountButton | undefined => {
    if (!paymentDetail) {
      return undefined
    }
    const pd = paymentDetail
    const walletCurrency = pd.sendingWalletDescriptor.currency
    const isBtcWallet = walletCurrency === WalletCurrency.Btc

    // Price an LNURL destination by minting a throwaway invoice for the probe
    // amount. An LNURL payment detail has no `getFee` until an invoice is
    // attached, so without this the IBEX probe returns nothing and MAX has no
    // basis for a number (ENG-554). This invoice is only ever priced, never
    // paid — pressing Next mints a fresh one for the actual send, which
    // matters because these expire in 60s.
    const probeLnurlFee = makeLnurlFeeProbe<
      MoneyAmount<WalletOrDisplayCurrency>,
      BtcMoneyAmount,
      GetFee<WalletCurrency> | null,
      LnUrlPayServiceResponse
    >({
      detail: pd,
      destination: pd.destination,
      walletCurrency,
      balanceMoneyAmount: isBtcWallet ? btcBalanceMoneyAmount : usdBalanceMoneyAmount,
      // Uses the params-taking lnurl-pay call (pd.lnurlParams is already
      // resolved, so one round-trip to the receiver's callback rather than
      // two) and enforces whole sats before the Satoshis cast.
      requestInvoice: mintProbeInvoice,
      getIbexFee,
      cache: lnurlProbeCache.current,
    })

    return buildMaxAmountButton({
      canSetAmount: pd.canSetAmount,
      paymentType: pd.paymentType,
      walletCurrency: isBtcWallet ? ("BTC" as const) : ("USD" as const),
      balanceMoneyAmount: isBtcWallet ? btcBalanceMoneyAmount : usdBalanceMoneyAmount,
      destination: pd.destination,
      flashUserAddress,
      selectedFeeType,
      knownPayRequest: receiverPayRequest ?? undefined,
      receiverMaxSats: receiverLimits?.maxSats ?? null,
      lnurlParamsMaxSats: pd.paymentType === "lnurl" ? pd.lnurlParams?.max ?? null : null,
      // receiverLimits is resolved for the BTC wallet only; the USD LNURL
      // path reads the same bound straight off the detail's resolved params
      // (mirroring lnurlParamsMaxSats above), and that is the path where the
      // minimum has no other way to reach the user.
      receiverMinSats:
        receiverLimits?.minSats ??
        (pd.paymentType === "lnurl" ? pd.lnurlParams?.min ?? null : null),
      convertSatsToWallet: (sats) =>
        pd.convertMoneyAmount(toBtcMoneyAmount(sats), walletCurrency).amount,
      fetchBreezFee,
      setAmount: pd.setAmount,
      getIbexFee,
      probeLnurlFee,
      formatDisplayAmount: (moneyAmount) =>
        moneyAmountToDisplayCurrencyString({ moneyAmount }),
      // Bound to the same formatSats the fee-error banner uses, so the
      // receiver's minimum reads identically wherever it surfaces.
      strings: maxAmountButtonStrings(LL, formatSats),
    })
  }
  const maxAmountButton = buildMaxButtonForPaymentDetail()

  const amountStatus = isValidAmount({
    paymentDetail,
    usdWalletAmount: usdBalanceMoneyAmount,
    btcWalletAmount: btcBalanceMoneyAmount,
    intraledgerLimits: intraledgerLimitsData?.me?.defaultAccount?.limits?.internalSend,
    withdrawalLimits: withdrawalLimitsData?.me?.defaultAccount?.limits?.withdrawal,
    isFromFlashcard,
  })

  const isDisabled =
    !amountStatus.validAmount ||
    Boolean(asyncErrorMessage) ||
    isProcessing ||
    isLoadingLnurl ||
    (paymentDetail?.sendingWalletDescriptor.currency === "BTC" &&
      paymentDetail.paymentType === "onchain" &&
      !selectedFeeType)

  // Two ways to reach Confirm without pressing Next. (1) The keypad that opened
  // by itself has just set the first amount: its button is the last press.
  // (2) A bolt11 with an amount fixed in it has nothing to edit here. Both wait
  // for the payment detail to settle, and for Next to be usable, so every check
  // Next makes still runs. Back from Confirm lands here without advancing again.
  const advanceAfterAmount = useRef(false)
  const [amountSetCount, setAmountSetCount] = useState(0)
  // While one of these jumps is under way the form stays out of sight, so the
  // person sees one spinner and then Confirm, not this screen flashing past.
  // It never holds longer than HOLD_MS: a send that cannot go on (a balance too
  // low, an error) must show the form and its message.
  const [fixedInvoiceDone, setFixedInvoiceDone] = useState(false)
  const [jumping, setJumping] = useState(false)
  const [holdExpired, setHoldExpired] = useState(false)
  const isFixedInvoice =
    paymentDetail !== undefined &&
    !paymentDetail.canSetAmount &&
    paymentDetail.paymentType === "lightning"
  const holdingForm = !holdExpired && (jumping || (isFixedInvoice && !fixedInvoiceDone))

  const jumpToConfirm = () => {
    if (!goToNextScreen) return
    setJumping(true)
    goToNextScreen()
      .catch(() => undefined)
      .finally(() => {
        if (navigation.isFocused?.() ?? true) setJumping(false)
      })
  }

  useEffect(() => {
    if (!holdingForm) return undefined
    const timer = setTimeout(() => setHoldExpired(true), HOLD_MS)
    return () => clearTimeout(timer)
  }, [holdingForm])

  useEffect(() => {
    // Back from Confirm shows the form again, to change the wallet.
    let left = false
    const offBlur = navigation.addListener?.("blur", () => {
      left = true
    })
    const offFocus = navigation.addListener?.("focus", () => {
      if (!left) return
      setJumping(false)
      setHoldExpired(true)
    })
    return () => {
      offBlur?.()
      offFocus?.()
    }
  }, [navigation])

  useEffect(() => {
    if (!paymentDetail || !goToNextScreen || isDisabled) return
    if (advanceAfterAmount.current) {
      advanceAfterAmount.current = false
      jumpToConfirm()
      return
    }
    if (isFixedInvoice && !fixedInvoiceDone) {
      setFixedInvoiceDone(true)
      jumpToConfirm()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentDetail, isDisabled, amountSetCount])

  // Bitcoin Account onchain: price all three speeds once the destination and a
  // valid amount are known, so each speed shows its fee and the ones the
  // balance cannot cover are dimmed. The quote waits for the amount to settle,
  // and a response for an amount the user has since changed is dropped. On
  // failure the picker looks as it did before, and the check on Next applies.
  const isBtcOnchain =
    paymentDetail?.sendingWalletDescriptor.currency === WalletCurrency.Btc &&
    paymentDetail.paymentType === "onchain"
  const onchainQuoteDestination = flashUserAddress || paymentDetail?.destination || ""
  const onchainQuoteAmountSats =
    isBtcOnchain && amountStatus.validAmount
      ? paymentDetail?.settlementAmount.amount ?? 0
      : 0

  useEffect(() => {
    onchainQuoteRequestId.current += 1
    const requestId = onchainQuoteRequestId.current
    setOnchainQuote(null)
    if (!onchainQuoteDestination || onchainQuoteAmountSats <= 0) return
    const timer = setTimeout(async () => {
      const { fees } = await fetchBreezOnchainFees({
        paymentRequest: onchainQuoteDestination,
        amountSats: onchainQuoteAmountSats,
      })
      if (requestId !== onchainQuoteRequestId.current || !fees) return
      setOnchainQuote({
        destination: onchainQuoteDestination,
        amountSats: onchainQuoteAmountSats,
        fees,
      })
    }, ONCHAIN_QUOTE_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      onchainQuoteRequestId.current += 1
    }
  }, [onchainQuoteDestination, onchainQuoteAmountSats])

  const onchainSpeedPlan = useMemo(
    () =>
      onchainQuote &&
      onchainQuote.destination === onchainQuoteDestination &&
      onchainQuote.amountSats === onchainQuoteAmountSats
        ? planOnchainSpeeds({
            fees: onchainQuote.fees,
            amountSats: onchainQuote.amountSats,
            balanceSats: btcWallet.balance,
            minSendSats: ONCHAIN_MIN_SEND_SATS,
          })
        : null,
    [onchainQuote, onchainQuoteDestination, onchainQuoteAmountSats, btcWallet.balance],
  )

  // Keep the selection on a speed the balance covers: Medium by default, the
  // fastest that fits when the current one stops fitting, none when none fits.
  useEffect(() => {
    if (!onchainSpeedPlan) return
    const speed = resolveSelectedSpeed(onchainSpeedPlan, selectedFeeType)
    if (speed !== selectedFeeType) setSelectedFeeType(speed)
  }, [onchainSpeedPlan, selectedFeeType])

  const onSelectFee = (speed: OnchainSpeed) => {
    setSelectedFeeType(speed)
    // An amount-plus-fee error from Next was about the previous speed. Left in
    // place it would keep Next disabled under a speed that may fit.
    if (speed !== selectedFeeType) setAsyncErrorMessage("")
  }

  // Formatted as the confirm screen shows the Bitcoin Account fee, so the two
  // screens agree.
  const formatBtcSats = (sats: number): string => {
    const walletAmount = toBtcMoneyAmount(sats)
    if (!paymentDetail) return formatSats(sats)
    return formatDisplayAndWalletAmount({
      displayAmount: paymentDetail.convertMoneyAmount(walletAmount, DisplayCurrency),
      walletAmount,
    })
  }

  const sendOnchainMax = () => {
    if (!paymentDetail?.setAmount || !onchainSpeedPlan) return
    setAsyncErrorMessage("")
    // Exact sats rather than display currency: a converted amount can round
    // back up past what the cheapest fee leaves room for.
    setPaymentDetail(
      paymentDetail.setAmount(toBtcMoneyAmount(onchainSpeedPlan.maxSendSats)),
    )
  }

  // The same switch ChooseWallet makes, amount kept in display currency.
  const payFromCashAccount = () => {
    if (!paymentDetail || !usdWallet) return
    let updatedPaymentDetail = paymentDetail.setSendingWalletDescriptor({
      id: usdWallet.id,
      currency: usdWallet.walletCurrency,
    })
    if (updatedPaymentDetail.canSetAmount) {
      updatedPaymentDetail = updatedPaymentDetail.setAmount(
        updatedPaymentDetail.convertMoneyAmount(
          paymentDetail.unitOfAccountAmount,
          DisplayCurrency,
        ),
      )
    }
    setAsyncErrorMessage("")
    setPaymentDetail(updatedPaymentDetail)
  }

  const renderOnchainFeeShortfall = () => {
    if (!paymentDetail || !onchainSpeedPlan?.noSpeedFits) return null
    const fee = formatBtcSats(onchainSpeedPlan.cheapestFeeSats)
    const max = formatBtcSats(onchainSpeedPlan.maxSendSats)
    const midRateCents = paymentDetail.convertMoneyAmount(
      paymentDetail.settlementAmount,
      WalletCurrency.Usd,
    ).amount
    const cashCanPay = cashAccountCanPay({
      amountSats: paymentDetail.settlementAmount.amount,
      // A request that fixes its sats costs the Cash Account the server's
      // margin too, as the payment detail it switches to prices it.
      amountCents: paymentDetail.destinationSpecifiedAmount
        ? cashCentsToDeliverSats(midRateCents)
        : midRateCents,
      balanceCents: usdWallet ? usdBalanceMoneyAmount.amount : undefined,
      // The floor the Cash screen holds the amount to: the sats of a request
      // that fixes them, else what 5,500 sats are worth in cents.
      hasFixedSats: Boolean(paymentDetail.destinationSpecifiedAmount),
      minimumCents: cashOnchainMinimumCents(paymentDetail.convertMoneyAmount),
    })
    return (
      <OnchainFeeShortfall
        message={
          onchainSpeedPlan.canSendMax && paymentDetail.canSetAmount
            ? LL.SendBitcoinScreen.onchainFeeTooHigh({ fee, max })
            : LL.SendBitcoinScreen.onchainFeeTooHighNoMax({ fee })
        }
        sendMax={
          onchainSpeedPlan.canSendMax && paymentDetail.canSetAmount
            ? {
                label: LL.SendBitcoinScreen.sendMaxAmount({ amount: max }),
                onPress: sendOnchainMax,
              }
            : undefined
        }
        payFromCash={
          cashCanPay
            ? {
                label: LL.SendBitcoinScreen.payFromAccount({
                  account: LL.common.usdAccount(),
                }),
                onPress: payFromCashAccount,
              }
            : undefined
        }
      />
    )
  }

  if (paymentDetail && holdingForm) {
    return (
      <Screen preset="fixed" backgroundColor={sg.color.page}>
        <View style={styles.holding}>{!isProcessing && <ActivityIndicator />}</View>
      </Screen>
    )
  }

  if (paymentDetail) {
    return (
      <Screen
        preset="scroll"
        style={styles.screenStyle}
        backgroundColor={sg.color.page}
        keyboardOffset="navigationHeader"
        keyboardShouldPersistTaps="handled"
        footer={
          <View style={styles.footer}>
            <PrimaryBtn
              onPress={goToNextScreen || undefined}
              loading={isLoadingLnurl}
              disabled={isDisabled}
              label={LL.common.next()}
            />
          </View>
        }
      >
        <DetailAmountNote
          selectedFeeType={selectedFeeType}
          usdWallet={usdWallet}
          paymentDetail={paymentDetail}
          setPaymentDetail={setPaymentDetail}
          setAsyncErrorMessage={setAsyncErrorMessage}
          invoiceAmount={invoiceAmount}
          receiverLimits={receiverLimits}
          maxAmountButton={maxAmountButton}
          onFirstAmountSet={() => {
            advanceAfterAmount.current = true
            setJumping(true)
            setAmountSetCount((n) => n + 1)
          }}
        />
        <DetailDestination
          flashUserAddress={flashUserAddress}
          paymentDetail={paymentDetail}
        />
        <ChooseWallet
          usdWallet={usdWallet}
          wallets={usdWallet ? [usdWallet] : []}
          paymentDetail={paymentDetail}
          setPaymentDetail={setPaymentDetail}
        />
        {paymentDetail.sendingWalletDescriptor.currency === "BTC" &&
          paymentDetail.paymentType === "onchain" && (
            <Fees
              wrapperStyle={{ marginTop: 0 }}
              selectedFeeType={selectedFeeType}
              onSelectFee={onSelectFee}
              feeLabels={
                onchainSpeedPlan
                  ? {
                      fast: formatBtcSats(onchainSpeedPlan.options.fast.feeSats),
                      medium: formatBtcSats(onchainSpeedPlan.options.medium.feeSats),
                      slow: formatBtcSats(onchainSpeedPlan.options.slow.feeSats),
                    }
                  : undefined
              }
              disabledFeeTypes={
                onchainSpeedPlan
                  ? ONCHAIN_SPEEDS.filter(
                      (speed) => !onchainSpeedPlan.options[speed].fits,
                    )
                  : undefined
              }
            />
          )}
        {isBtcOnchain && renderOnchainFeeShortfall()}
        <SendBitcoinDetailsExtraInfo
          errorMessage={asyncErrorMessage}
          amountStatus={amountStatus}
          currentLevel={currentLevel}
        />
      </Screen>
    )
  }
  return null
}
export default SendBitcoinDetailsScreen

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  screenStyle: {
    padding: sg.space.page,
    // Grow, never `flex: 1`: this is the scroll content, and pinning it to the
    // viewport hid the Next button below the fold with nothing to scroll.
    flexGrow: 1,
  },
  // Pinned under the scrolling content, so Next stays in view with the
  // keyboard up.
  holding: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    paddingHorizontal: sg.space.page,
    paddingTop: sg.space.lg,
    paddingBottom: sg.space.page,
  },
}))
