import React, { useEffect, useState } from "react"
import { ScrollView } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { StackScreenProps } from "@react-navigation/stack"

// components
import {
  ConversionAmountError,
  PercentageAmount,
  SwapWallets,
} from "@app/components/swap-flow"
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// hooks
import {
  useBreez,
  usePriceConversion,
  useDisplayCurrency,
  useActivityIndicator,
  useSwap,
} from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"

// types & utils
import {
  DisplayCurrency,
  MoneyAmount,
  percentageOfBalance,
  toBtcMoneyAmount,
  toSpendableBalance,
  toUsdMoneyAmount,
  toWalletAmount,
  WalletOrDisplayCurrency,
} from "@app/types/amounts"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { readSwapSplitSettings } from "@app/config/swap-split-config"
import { planSwapParts } from "@app/utils/swap-split"

// gql
import {
  useConversionScreenQuery,
  useRealtimePriceQuery,
  WalletCurrency,
} from "@app/graphql/generated"

type Props = StackScreenProps<RootStackParamList, "conversionDetails">

export const ConversionDetailsScreen: React.FC<Props> = ({ navigation }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()
  const { zeroDisplayAmount } = useDisplayCurrency()

  const { convertMoneyAmount } = usePriceConversion()
  const { formatDisplayAndWalletAmount } = useDisplayCurrency()
  const { toggleActivityIndicator } = useActivityIndicator()
  const { prepareBtcToUsd, prepareUsdToBtc, prepareUsdToBtcPart } = useSwap()

  const [errorMsg, setErrorMsg] = useState<string>()
  // Kept separate from `errorMsg`: only the amount-validation error may gate the
  // Next button. `ConversionAmountError` clears `errorMsg` from an effect keyed
  // on the amount, so a submit-time error parked there would grey the button out
  // until the user happened to nudge the amount.
  const [submitErrorMsg, setSubmitErrorMsg] = useState<string>()
  const [fromWalletCurrency, setFromWalletCurrency] = useState<WalletCurrency>("BTC")
  const [moneyAmount, setMoneyAmount] =
    useState<MoneyAmount<WalletOrDisplayCurrency>>(zeroDisplayAmount)

  // A submit error describes one specific prepare request. Flipping the
  // direction or editing the amount invalidates it, so drop it on the same keys
  // `ConversionAmountError` re-validates on — otherwise "An error occurred"
  // stays pinned under inputs it no longer refers to. Keyed on `moneyAmount`
  // rather than the derived `settlementSendAmount` only because the latter is
  // computed after this component's early return.
  useEffect(() => {
    setSubmitErrorMsg(undefined)
  }, [fromWalletCurrency, moneyAmount.amount])

  useRealtimePriceQuery({
    fetchPolicy: "network-only",
  })
  const { data } = useConversionScreenQuery({
    fetchPolicy: "cache-first",
    returnPartialData: true,
  })

  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)

  const btcBalance = toBtcMoneyAmount(btcWallet?.balance ?? NaN)
  const usdBalance = toUsdMoneyAmount(usdWallet?.balance ?? NaN)

  if (!convertMoneyAmount) return null

  // Display-only floored balances — validation below keeps the raw amounts (#690)
  const spendableBtcBalance = toSpendableBalance(btcBalance)
  const spendableUsdBalance = toSpendableBalance(usdBalance)

  const convertedBTCBalance = convertMoneyAmount(spendableBtcBalance, DisplayCurrency)
  const convertedUsdBalance = convertMoneyAmount(spendableUsdBalance, DisplayCurrency)
  const settlementSendAmount = convertMoneyAmount(moneyAmount, fromWalletCurrency)

  const formattedBtcBalance = formatDisplayAndWalletAmount({
    displayAmount: convertedBTCBalance,
    walletAmount: spendableBtcBalance,
  })
  const formattedUsdBalance = formatDisplayAndWalletAmount({
    displayAmount: convertedUsdBalance,
    walletAmount: spendableUsdBalance,
  })

  const fromWalletBalance = fromWalletCurrency === "BTC" ? btcBalance : usdBalance

  const isValidAmount =
    settlementSendAmount.amount > 0 &&
    settlementSendAmount.amount <= fromWalletBalance.amount

  const canToggleWallet =
    fromWalletCurrency === "BTC" ? usdBalance.amount > 0 : btcBalance.amount > 0

  const setAmountToBalancePercentage = (percentage: number) => {
    const fromBalance =
      fromWalletCurrency === WalletCurrency.Btc ? btcBalance.amount : usdBalance.amount

    setMoneyAmount(
      toWalletAmount({
        // Floor to the spendable balance — the raw balance can hold fractional
        // cents, and rounding it up filled an amount the swap can't fill (#696).
        amount: percentageOfBalance(fromBalance, percentage),
        currency: fromWalletCurrency,
      }),
    )
  }

  const moveToNextScreen = async () => {
    setSubmitErrorMsg(undefined)
    toggleActivityIndicator(true)
    try {
      const fromCash = fromWalletCurrency === "USD" || fromWalletCurrency === "USDT"
      const parts = fromCash
        ? planSwapParts(settlementSendAmount.amount, readSwapSplitSettings())
        : []

      if (parts.length > 1) {
        // A split swap never pays a whole-amount invoice, so it must not
        // depend on IBEX quoting one: the amounts that get split are the ones
        // IBEX has trouble routing. The first part is quoted instead and its
        // fee, times the number of parts, is the estimate the review shows.
        const first = await prepareUsdToBtcPart({ cents: parts[0] })
        if (first.data) {
          navigation.navigate("conversionConfirmation", {
            moneyAmount: settlementSendAmount,
            sendingFee: convertMoneyAmount(
              toUsdMoneyAmount(first.data.feeCents * parts.length),
              WalletCurrency.Btc,
            ).amount,
            receivingFee: 0,
            lnInvoice: first.data.lnInvoice,
            fromWalletCurrency,
            parts,
          })
        } else {
          setSubmitErrorMsg(first.err || LL.errors.generic())
        }
        return
      }

      const { data, err } = fromCash
        ? await prepareUsdToBtc(settlementSendAmount)
        : await prepareBtcToUsd(settlementSendAmount)

      if (data) {
        navigation.navigate("conversionConfirmation", {
          ...data,
          fromWalletCurrency,
        })
      } else {
        setSubmitErrorMsg(err || LL.errors.generic())
      }
    } catch (err) {
      // Neither prepare* function is total: the Breez invoice call and the
      // Apollo fee probe both reject on a network failure. Without this the
      // spinner stayed up forever on the most common probe failure.
      // Report it too — swallowing it into on-screen text alone would make the
      // probe failure rate invisible in the field.
      getCrashlytics().recordError(err instanceof Error ? err : new Error(String(err)))
      setSubmitErrorMsg(err instanceof Error ? err.message : LL.errors.generic())
    } finally {
      toggleActivityIndicator(false)
    }
  }

  return (
    <Screen preset="fixed" backgroundColor={sg.color.page}>
      <ScrollView
        style={styles.scrollViewContainer}
        contentContainerStyle={styles.scrollContent}
      >
        <SwapWallets
          fromWalletCurrency={fromWalletCurrency}
          formattedBtcBalance={formattedBtcBalance}
          formattedUsdBalance={formattedUsdBalance}
          canToggleWallet={canToggleWallet}
          setFromWalletCurrency={setFromWalletCurrency}
        />
        <ConversionAmountError
          fromWalletCurrency={fromWalletCurrency}
          formattedBtcBalance={formattedBtcBalance}
          formattedUsdBalance={formattedUsdBalance}
          btcBalance={btcBalance}
          usdBalance={usdBalance}
          settlementSendAmount={settlementSendAmount}
          moneyAmount={moneyAmount}
          errorMsg={errorMsg}
          setMoneyAmount={setMoneyAmount}
          setErrorMsg={setErrorMsg}
        />
        <Surface look={sg.list.surface} contentStyle={styles.chipsContent}>
          <PercentageAmount
            fromWalletCurrency={fromWalletCurrency}
            setAmountToBalancePercentage={setAmountToBalancePercentage}
          />
        </Surface>
        {submitErrorMsg && <Text style={styles.submitErrMsg}>{submitErrorMsg}</Text>}
      </ScrollView>
      <PrimaryBtn
        label={LL.common.next()}
        btnStyle={styles.btnStyle}
        disabled={!isValidAmount || Boolean(errorMsg)}
        onPress={moveToNextScreen}
      />
    </Screen>
  )
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  scrollViewContainer: {
    flex: 1,
  },
  scrollContent: {
    padding: sg.space.page,
    gap: sg.space.lg,
  },
  chipsContent: {
    padding: sg.space.md,
  },
  btnStyle: {
    marginHorizontal: sg.space.page,
    marginBottom: sg.space.page,
  },
  submitErrMsg: {
    color: colors.error,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    textAlign: "center",
  },
}))
