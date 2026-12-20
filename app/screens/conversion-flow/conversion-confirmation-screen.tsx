import React, { useMemo, useRef, useState } from "react"
import { ScrollView, Text } from "react-native"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { StackScreenProps } from "@react-navigation/stack"
import { CommonActions } from "@react-navigation/native"
import { makeStyles } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { ConfirmationDetails } from "@app/components/swap-flow"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useConversionScreenQuery } from "@app/graphql/generated"
import { useActivityIndicator, useBreez, useSwap } from "@app/hooks"

// utils
import { toastShow } from "@app/utils/toast"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { readSwapSplitSettings } from "@app/config/swap-split-config"
import { planSwapParts } from "@app/utils/swap-split"
import { CHECK_TRANSACTION_HISTORY_MESSAGE } from "@app/screens/send-bitcoin-screen/payment-details/idempotency-support"

// types
import { RootStackParamList } from "@app/navigation/stack-param-lists"

type Props = StackScreenProps<RootStackParamList, "conversionConfirmation">

export const ConversionConfirmationScreen: React.FC<Props> = ({ navigation, route }) => {
  const {
    moneyAmount,
    chargedAmount,
    sendingFee,
    receivingFee,
    lnInvoice,
    fromWalletCurrency,
    parts: plannedParts,
  } = route.params

  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()

  const { toggleActivityIndicator } = useActivityIndicator()
  const { swap } = useSwap()

  const [errorMessage, setErrorMessage] = useState<string | undefined>()
  // ENG-720: set when the swap's payment may already have left, which useSwap
  // reports with the history message. Convert stays disabled from then on, so
  // the next tap cannot pay the invoice a second time.
  const [disarmed, setDisarmed] = useState(false)

  const { data } = useConversionScreenQuery({
    fetchPolicy: "cache-first",
    returnPartialData: true,
  })

  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)

  // Cash to Bitcoin runs on its own screen, which stays until the Bitcoin
  // wallet has the money and sends a large amount in several payments when
  // Remote Config says to. The details screen's plan is the one that runs, so
  // the fee estimate it made and the count shown here describe the same swap;
  // planned here, once, only when a caller did not plan.
  const fromCash = fromWalletCurrency !== "BTC"
  const parts = useMemo(() => {
    if (!fromCash) return []
    if (plannedParts && plannedParts.length > 0) return plannedParts
    return planSwapParts(moneyAmount.amount, readSwapSplitSettings())
  }, [fromCash, plannedParts, moneyAmount.amount])

  // Set when the swap has been handed to the progress screen. A second tap
  // landing before this screen is gone would open a second run on the same
  // invoice, so the hand-over happens once.
  const handedOver = useRef(false)

  const convertHandler = async () => {
    if (disarmed || handedOver.current) return
    if (fromCash && lnInvoice && parts.length > 0) {
      handedOver.current = true
      navigation.dispatch((state) => {
        const routes = [
          { name: "Primary" },
          {
            name: "conversionProgress",
            params: {
              parts,
              prepared: { lnInvoice, cents: moneyAmount.amount, feeCents: 0 },
            },
          },
        ]
        return CommonActions.reset({ ...state, routes, index: routes.length - 1 })
      })
      return
    }
    // No `if (lnInvoice)` guard: an empty invoice used to make this button a
    // silent dead tap. `swap()` throws on a missing invoice and the catch below
    // surfaces it.
    try {
      toggleActivityIndicator(true)
      const res = await swap(lnInvoice, fromWalletCurrency, moneyAmount.amount)
      handlePaymentComplete(res.status === "pending")
    } catch (err) {
      // A non-Error rejection (an Apollo link or a Breez binding throwing a
      // string) used to leave the spinner up forever with no message. Wrap it
      // rather than branching: the least diagnosable failure is the one that
      // most needs a Crashlytics record, and it carries the raw value so the
      // report is not just the generic copy.
      const error =
        err instanceof Error ? err : new Error(`Non-Error thrown: ${String(err)}`)
      getCrashlytics().recordError(error)
      // ENG-720: the shared constant, never a copy of its text, so a change to
      // the message cannot quietly re-arm Convert.
      if (err instanceof Error && err.message === CHECK_TRANSACTION_HISTORY_MESSAGE) {
        setDisarmed(true)
      }
      handlePaymentError(err instanceof Error ? error : new Error(LL.errors.generic()))
    }
  }

  const handlePaymentError = (error: Error) => {
    toggleActivityIndicator(false)
    setErrorMessage(error.message)
    toastShow({ message: error.message })
  }

  const handlePaymentComplete = (pending: boolean) => {
    toggleActivityIndicator(false)
    navigation.dispatch((state) => {
      const routes = [
        { name: "Primary" },
        { name: "conversionSuccess", params: { pending } },
      ]
      return CommonActions.reset({
        ...state,
        routes,
        index: routes.length - 1,
      })
    })
  }

  return (
    <Screen backgroundColor={sg.color.page}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <ConfirmationDetails
          fromWallet={fromWalletCurrency === "BTC" ? btcWallet : usdWallet}
          toWallet={fromWalletCurrency === "BTC" ? usdWallet : btcWallet}
          moneyAmount={chargedAmount ?? moneyAmount}
          totalFee={sendingFee + receivingFee}
        />
        {parts.length > 1 && (
          <Text style={styles.splitNotice}>
            {LL.ConversionConfirmationScreen.splitNotice({ count: parts.length })}
          </Text>
        )}
        {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}
      </ScrollView>
      <PrimaryBtn
        label={LL.common.convert()}
        btnStyle={styles.btnStyls}
        onPress={convertHandler}
        disabled={disarmed}
      />
    </Screen>
  )
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  scrollContent: {
    paddingHorizontal: sg.space.page,
    paddingTop: sg.space.lg,
    paddingBottom: sg.space.xl,
    gap: sg.space.lg,
  },
  reviewContent: {
    padding: sg.space.lg,
    gap: sg.space.md,
  },
  btnStyls: {
    marginHorizontal: sg.space.page,
    marginBottom: sg.space.page,
  },
  splitNotice: {
    color: sg.color.textMuted,
    textAlign: "center",
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
    paddingHorizontal: sg.space.sm,
  },
  errorText: {
    color: colors.error,
    textAlign: "center",
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    paddingHorizontal: sg.space.sm,
  },
}))
