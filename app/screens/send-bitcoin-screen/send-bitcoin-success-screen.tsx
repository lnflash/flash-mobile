import React, { useEffect, useRef, useState } from "react"
import Rate from "react-native-rate"
import { AccessibilityInfo, StyleSheet, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { sendDoneTarget } from "./send-done-target"

// hooks
import { useApolloClient } from "@apollo/client"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useDisplayCurrency, usePriceConversion } from "@app/hooks"
import { useFeedbackModalShownQuery, WalletCurrency } from "@app/graphql/generated"

// components
import { FlashSuccessMark, SuccessTextAnimation } from "@app/components/success-animation"
import { SUCCESS_RETURN_MS } from "@app/components/success-animation/config"
import { SuccessTitle } from "@app/components/success-animation/success-title"
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { SuggestionModal } from "./suggestion-modal"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { statusBarTintFor } from "@app/utils/status-bar-tint"

// utils
import { testProps } from "../../utils/testProps"
import { Surface } from "@app/components/style-guide/surface"
import { DisplayCurrency, isNonZeroMoneyAmount } from "@app/types/amounts"

type Props = StackScreenProps<RootStackParamList, "sendBitcoinSuccess">

const MARK_SIZE = 104

/** How long the result stays before the screen returns by itself. */
export { SUCCESS_RETURN_MS }

const SendBitcoinSuccessScreen: React.FC<Props> = ({ navigation, route }) => {
  const client = useApolloClient()
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { bottom } = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const { convertMoneyAmount } = usePriceConversion()
  const { formatMoneyAmount, getSecondaryAmountIfCurrencyIsDifferent } =
    useDisplayCurrency()

  const [showSuggestionModal, setShowSuggestionModal] = useState(false)

  const feedbackShownData = useFeedbackModalShownQuery()
  const feedbackModalShown = feedbackShownData?.data?.feedbackModalShown

  // The screen leaves by itself, as the swap, receive and redeem results do;
  // Done goes at once. A screen reader gets no timer: the announcement of the
  // result must not be cut off by the next screen's.
  const doneRef = useRef<() => void>(() => undefined)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let left = false
    AccessibilityInfo.isScreenReaderEnabled()
      .catch(() => false)
      .then((reading) => {
        if (left || reading) return
        timer = setTimeout(() => {
          if (navigation.isFocused()) doneRef.current()
        }, SUCCESS_RETURN_MS)
      })
    return () => {
      left = true
      if (timer) clearTimeout(timer)
    }
  }, [navigation])

  if (!convertMoneyAmount) return null

  // useEffect(() => {
  // if (!feedbackModalShown) {
  //   const feedbackTimeout = setTimeout(() => {
  //     requestFeedback()
  //   }, 3000)
  //   return () => {
  //     clearTimeout(feedbackTimeout)
  //   }
  // }
  // }, [client, feedbackModalShown, LL])

  // const dismiss = () => {
  //   logAppFeedback({
  //     isEnjoingApp: false,
  //   })
  //   setShowSuggestionModal(true)
  // }

  // const rateUs = () => {
  //   logAppFeedback({
  //     isEnjoingApp: true,
  //   })
  //   Rate.rate(ratingOptions, (success, errorMessage) => {
  //     if (success) {
  //       getCrashlytics().log("User went to the review page")
  //     }
  //     if (errorMessage) {
  //       getCrashlytics().recordError(new Error(errorMessage))
  //     }
  //   })
  // }

  // const requestFeedback = useCallback(() => {
  //   Alert.alert(
  //     "",
  //     LL.support.enjoyingApp(),
  //     [
  //       {
  //         text: LL.common.No(),
  //         onPress: () => dismiss(),
  //       },
  //       {
  //         text: LL.common.yes(),
  //         onPress: () => rateUs(),
  //       },
  //     ],
  //     {
  //       cancelable: true,
  //       onDismiss: () => dismiss(),
  //     },
  //   )
  //   setFeedbackModalShown(client, true)
  // }, [LL, client])

  let formattedPrimaryAmount = undefined
  let formattedSecondaryAmount = undefined
  const {
    walletCurrency,
    unitOfAccountAmount,
    cashDebitAmount,
    onSuccessAddContact,
    cardOrderHandOff,
  } = route.params

  useEffect(() => {
    // After the success screen has drawn; `timeout` caps the wait on a busy thread.
    const task = requestIdleCallback(() => onSuccessAddContact?.(), { timeout: 1000 })
    return () => cancelIdleCallback(task)
  }, [])

  if (isNonZeroMoneyAmount(unitOfAccountAmount)) {
    const isBtcDenominatedCashWalletAmount =
      (walletCurrency === WalletCurrency.Usd || walletCurrency === WalletCurrency.Usdt) &&
      unitOfAccountAmount.currency === WalletCurrency.Btc

    // A Cash Account that paid an amount fixed in sats shows what it was
    // debited, as the confirm screen did (AmountInput, cashDebitAmount).
    const shownAmount =
      isBtcDenominatedCashWalletAmount && cashDebitAmount
        ? cashDebitAmount
        : unitOfAccountAmount

    const primaryAmount = convertMoneyAmount(shownAmount, DisplayCurrency)

    formattedPrimaryAmount = formatMoneyAmount({
      moneyAmount: primaryAmount,
    })

    const secondaryAmount = getSecondaryAmountIfCurrencyIsDifferent({
      primaryAmount,
      walletAmount: convertMoneyAmount(shownAmount, walletCurrency),
      displayAmount: convertMoneyAmount(shownAmount, DisplayCurrency),
    })

    formattedPrimaryAmount = formatMoneyAmount({
      moneyAmount: primaryAmount,
      isApproximate: isBtcDenominatedCashWalletAmount && !secondaryAmount,
    })

    formattedSecondaryAmount =
      secondaryAmount &&
      formatMoneyAmount({
        moneyAmount: secondaryAmount,
        isApproximate:
          isBtcDenominatedCashWalletAmount &&
          (secondaryAmount.currency === WalletCurrency.Usd ||
            secondaryAmount.currency === WalletCurrency.Usdt),
      })
  }

  const onPressDone = () => {
    const routeNames = navigation.getState().routes.map((r) => r.name)
    if (sendDoneTarget({ cardOrderHandOff, routeNames }) === "CardOrder") {
      navigation.navigate("CardOrder", { checkOrder: true })
      return
    }
    navigation.reset({
      index: 0,
      routes: [{ name: "Primary" }],
    })
  }

  doneRef.current = onPressDone

  return (
    <Screen
      preset="scroll"
      backgroundColor={sg.color.page}
      statusBar={statusBarTintFor(sg.color.page)}
      style={{ ...paymentLayout.grow1, padding: sg.space.page }}
    >
      <View style={styles.container}>
        <Surface
          look={sg.list.surface}
          style={paymentLayout.width100}
          contentStyle={{
            ...paymentLayout.alignCenter,
            padding: sg.space.page,
            gap: sg.space.lg,
          }}
        >
          <FlashSuccessMark
            size={MARK_SIZE}
            accessibilityLabel={LL.SendBitcoinScreen.success()}
          />
          <SuccessTextAnimation>
            <SuccessTitle {...testProps("Success Text")} style={styles.title}>
              {LL.SendBitcoinScreen.success()}
            </SuccessTitle>
            <Text
              {...testProps("Success Text")}
              type="h03"
              style={[styles.successText, styles.heroAmount]}
            >
              {formattedPrimaryAmount}
            </Text>
            <Text
              {...testProps("Success Text")}
              type="h01"
              style={[styles.successText, styles.supportingAmount]}
            >
              {formattedSecondaryAmount}
            </Text>
          </SuccessTextAnimation>
        </Surface>
      </View>
      <PrimaryBtn
        label="Done"
        onPress={onPressDone}
        btnStyle={{ marginBottom: bottom ? sg.space.xs : sg.space.lg }}
      />
      <SuggestionModal
        navigation={navigation}
        showSuggestionModal={showSuggestionModal}
        setShowSuggestionModal={setShowSuggestionModal}
      />
    </Screen>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: sg.space.page,
  },
  successText: {
    textAlign: "center",
    color: sg.color.text,
    marginBottom: sg.space.sm,
  },
  title: {
    marginTop: sg.space.sm,
    marginBottom: sg.space.xl,
    fontFamily: sg.font.semibold,
  },
  heroAmount: {
    fontFamily: sg.font.bold,
    fontSize: sg.type.balance.size,
    lineHeight: sg.type.balance.size + sg.space.md,
    fontVariant: ["tabular-nums" as const],
  },
  supportingAmount: {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    lineHeight: sg.type.label.size + sg.space.sm,
    fontVariant: ["tabular-nums" as const],
  },
}))

export default SendBitcoinSuccessScreen

const paymentLayout = StyleSheet.create({
  grow1: { flexGrow: 1 },
  width100: { width: "100%" },
  alignCenter: { alignItems: "center" },
})
