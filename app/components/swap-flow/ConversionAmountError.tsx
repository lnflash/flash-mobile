import React, { useEffect } from "react"
import { View } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { AmountInput } from "../amount-input"

// types
import {
  BtcMoneyAmount,
  lessThan,
  MoneyAmount,
  UsdMoneyAmount,
  WalletOrDisplayCurrency,
} from "@app/types/amounts"
import { WalletCurrency } from "@app/graphql/generated"

// hooks
import { usePriceConversion } from "@app/hooks"

type Props = {
  fromWalletCurrency: WalletCurrency
  formattedBtcBalance: string
  formattedUsdBalance: string
  btcBalance: BtcMoneyAmount
  usdBalance: UsdMoneyAmount
  settlementSendAmount: MoneyAmount<WalletCurrency>
  moneyAmount: MoneyAmount<WalletOrDisplayCurrency>
  errorMsg?: string
  setMoneyAmount: (val: MoneyAmount<WalletOrDisplayCurrency>) => void
  setErrorMsg: (val?: string) => void
}

const ConversionAmountError: React.FC<Props> = ({
  fromWalletCurrency,
  formattedBtcBalance,
  formattedUsdBalance,
  btcBalance,
  usdBalance,
  settlementSendAmount,
  moneyAmount,
  errorMsg,
  setMoneyAmount,
  setErrorMsg,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { convertMoneyAmount } = usePriceConversion()

  useEffect(() => {
    checkErrorMessage()
  }, [fromWalletCurrency, settlementSendAmount.amount])

  const checkErrorMessage = () => {
    if (!convertMoneyAmount) return null
    let amountFieldError: string | undefined = undefined

    const fromBalance = fromWalletCurrency === "BTC" ? btcBalance : usdBalance

    if (fromBalance.amount === 0) {
      amountFieldError = LL.ConversionDetailsScreen.emptyWallet({
        walletName:
          fromWalletCurrency === "BTC" ? LL.common.btcAccount() : LL.common.usdAccount(),
      })
    } else if (
      lessThan({
        value: fromBalance,
        lessThan: settlementSendAmount,
      })
    ) {
      amountFieldError = LL.SendBitcoinScreen.amountExceed({
        balance: fromWalletCurrency === "BTC" ? formattedBtcBalance : formattedUsdBalance,
      })
    }
    setErrorMsg(amountFieldError)
  }

  return (
    <View style={styles.fieldContainer}>
      <AmountInput
        unitOfAccountAmount={moneyAmount}
        walletCurrency={fromWalletCurrency}
        setAmount={setMoneyAmount}
        convertMoneyAmount={convertMoneyAmount as keyof typeof convertMoneyAmount}
      />
      {errorMsg && (
        <Text style={styles.errMsg} color={colors.error}>
          {errorMsg}
        </Text>
      )}
    </View>
  )
}

export default ConversionAmountError

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  fieldContainer: {},
  errMsg: {
    marginTop: sg.space.md,
    paddingHorizontal: sg.space.xs,
    fontFamily: sg.font.medium,
    fontSize: sg.type.caption.size,
  },
}))
