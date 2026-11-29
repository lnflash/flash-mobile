import React, { useEffect, useState } from "react"
import { makeStyles, Text } from "@rneui/themed"
import { View } from "react-native"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"

// hooks
import { useDisplayCurrency, usePriceConversion } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { WalletCurrency } from "@app/graphql/generated"

// types
import { BtcMoneyAmount, MoneyAmount, WalletOrDisplayCurrency } from "@app/types/amounts"

type Props = {
  unitOfAccountAmount: MoneyAmount<WalletOrDisplayCurrency>
  minWithdrawableSatoshis: BtcMoneyAmount
  maxWithdrawableSatoshis: BtcMoneyAmount
  amountIsFlexible: boolean
  setHasError: (val: boolean) => void
}

const InforError: React.FC<Props> = ({
  unitOfAccountAmount,
  minWithdrawableSatoshis,
  maxWithdrawableSatoshis,
  amountIsFlexible,
  setHasError,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { formatMoneyAmount } = useDisplayCurrency()
  const { convertMoneyAmount } = usePriceConversion()

  const [errorMsg, setErrorMsg] = useState("")

  useEffect(() => {
    fetchLimits()
  }, [unitOfAccountAmount])

  const fetchLimits = async () => {
    if (convertMoneyAmount) {
      const convertedAmount = convertMoneyAmount(unitOfAccountAmount, WalletCurrency.Usd)
      if (convertedAmount.amount < 1) {
        setHasError(true)
        // The threshold is one USD cent, so say so in money rather than
        // handing the string a bare "1" that names no unit.
        setErrorMsg(
          LL.SendBitcoinScreen.minAmountInvoiceError({
            amount: formatMoneyAmount({
              moneyAmount: {
                amount: 1,
                currency: WalletCurrency.Usd,
                currencyCode: "USD",
              },
            }),
          }),
        )
      } else {
        setHasError(false)
        setErrorMsg("")
      }
    }
  }

  return (
    <>
      {amountIsFlexible && (
        <Text style={styles.infoText}>
          {LL.RedeemBitcoinScreen.minMaxRange({
            minimumAmount: formatMoneyAmount({
              moneyAmount: minWithdrawableSatoshis,
            }),
            maximumAmount: formatMoneyAmount({
              moneyAmount: maxWithdrawableSatoshis,
            }),
          })}
        </Text>
      )}
      {Boolean(errorMsg) && (
        <View style={styles.errorRow} accessibilityRole="alert">
          <SgIcon look={sg.row.glyph} name="shield" size={sg.type.label.size} />
          <Text style={styles.withdrawalErrorText}>{errorMsg}</Text>
        </View>
      )}
    </>
  )
}

export default InforError

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  infoText: {
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.rowTitle.size,
    marginTop: sg.space.md,
    textAlign: "center",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: sg.space.tight,
    marginTop: sg.space.md,
  },
  withdrawalErrorText: {
    flexShrink: 1,
    color: colors.error,
    fontFamily: sg.font.medium,
    fontSize: sg.type.rowTitle.size,
  },
}))
