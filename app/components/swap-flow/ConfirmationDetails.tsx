import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// types
import { Wallet, WalletCurrency } from "@app/graphql/generated"
import {
  DisplayCurrency,
  MoneyAmount,
  toBtcMoneyAmount,
  WalletOrDisplayCurrency,
} from "@app/types/amounts"

// hooks
import { SATS_PER_BTC, useDisplayCurrency, usePriceConversion } from "@app/hooks"

type Props = {
  toWallet?: Pick<Wallet, "id" | "walletCurrency" | "balance">
  fromWallet?: Pick<Wallet, "id" | "walletCurrency" | "balance">
  moneyAmount: MoneyAmount<WalletOrDisplayCurrency>
  totalFee: number
}

const ConfirmationDetails: React.FC<Props> = ({
  fromWallet,
  toWallet,
  moneyAmount,
  totalFee,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { formatMoneyAmount, displayCurrency } = useDisplayCurrency()
  const { convertMoneyAmount } = usePriceConversion()

  if (!convertMoneyAmount || !fromWallet || !toWallet) return null

  const fromAmount = convertMoneyAmount(moneyAmount, fromWallet?.walletCurrency)
  const toAmount = convertMoneyAmount(moneyAmount, toWallet?.walletCurrency)
  const convertingAmount = convertMoneyAmount(moneyAmount, DisplayCurrency)
  const rate = convertMoneyAmount(toBtcMoneyAmount(Number(SATS_PER_BTC)), DisplayCurrency)
  const fee = convertMoneyAmount(toBtcMoneyAmount(totalFee), DisplayCurrency)

  return (
    <View style={styles.conversionInfoCard}>
      <Surface look={sg.list.surface} contentStyle={styles.group}>
        <View style={styles.conversionInfoField}>
          <Text style={styles.conversionInfoFieldTitle}>
            {LL.ConversionConfirmationScreen.sendingAccount()}
          </Text>
          <Text style={styles.conversionInfoFieldValue}>
            {toWallet?.walletCurrency === WalletCurrency.Btc
              ? LL.common.usdAccount()
              : LL.common.btcAccount()}
          </Text>
        </View>
        <View style={styles.conversionInfoField}>
          <Text style={styles.conversionInfoFieldTitle}>
            {LL.ConversionConfirmationScreen.receivingAccount()}
          </Text>
          <Text style={styles.conversionInfoFieldValue}>
            {toWallet?.walletCurrency === WalletCurrency.Btc
              ? LL.common.btcAccount()
              : LL.common.usdAccount()}
          </Text>
        </View>
      </Surface>
      <Surface look={sg.list.surface} contentStyle={styles.group}>
        <View style={styles.conversionInfoField}>
          <Text style={styles.conversionInfoFieldTitle}>
            {LL.ConversionConfirmationScreen.youreConverting()}
          </Text>
          <Text style={styles.conversionInfoFieldValue}>
            {formatMoneyAmount({ moneyAmount: fromAmount })}
            {displayCurrency !== fromWallet?.walletCurrency &&
            displayCurrency !== toWallet?.walletCurrency
              ? ` (${formatMoneyAmount({
                  moneyAmount: convertingAmount,
                })})`
              : ""}
          </Text>
        </View>
        <View style={styles.conversionInfoField}>
          <Text style={styles.conversionInfoFieldTitle}>{LL.common.to()}</Text>
          <Text style={styles.conversionInfoFieldValue}>
            {formatMoneyAmount({ moneyAmount: toAmount, isApproximate: true })}
          </Text>
        </View>
      </Surface>
      <Surface look={sg.list.surface} contentStyle={styles.group}>
        <View style={styles.conversionInfoField}>
          <Text style={styles.conversionInfoFieldTitle}>
            {LL.ConversionConfirmationScreen.conversionFee()}
          </Text>
          <Text style={styles.conversionInfoFieldValue}>
            {formatMoneyAmount({
              moneyAmount: toBtcMoneyAmount(totalFee),
            })}
            {` (${formatMoneyAmount({ moneyAmount: fee })})`}
          </Text>
        </View>
        <View style={styles.conversionInfoField}>
          <Text style={styles.conversionInfoFieldTitle}>{LL.common.rate()}</Text>
          <Text style={styles.conversionInfoFieldValue}>
            {formatMoneyAmount({
              moneyAmount: rate,
              isApproximate: true,
            })}{" "}
            / 1 BTC
          </Text>
        </View>
      </Surface>
    </View>
  )
}

export default ConfirmationDetails

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  conversionInfoCard: {
    margin: sg.space.page,
    gap: sg.space.md,
  },
  group: {
    padding: sg.space.xl,
    gap: sg.space.lg,
  },
  conversionInfoField: {
    gap: sg.space.xs,
  },
  conversionInfoFieldTitle: {
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.caption.size,
  },
  conversionInfoFieldValue: {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.label.size,
  },
}))
