import React from "react"
import { AmountInvalidReason, AmountStatus } from "./payment-details"
import { GaloyErrorBox } from "@app/components/atomic/galoy-error-box"
import { Text, makeStyles } from "@rneui/themed"
import { AccountLevel } from "@app/graphql/level-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { useNavigation } from "@react-navigation/native"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { StackNavigationProp } from "@react-navigation/stack"
import { toSpendableBalance } from "@app/types/amounts"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export type SendBitcoinDetailsExtraInfoProps = {
  errorMessage?: string
  amountStatus: AmountStatus
  currentLevel: AccountLevel
}

export const SendBitcoinDetailsExtraInfo = ({
  errorMessage,
  amountStatus,
  currentLevel,
}: SendBitcoinDetailsExtraInfoProps) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { formatMoneyAmount } = useDisplayCurrency()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()

  const onAccountUpgrade = () => navigation.navigate("AccountType")

  if (errorMessage) {
    return <GaloyErrorBox errorMessage={errorMessage} />
  }

  if (amountStatus.validAmount) {
    return null
  }

  switch (amountStatus.invalidReason) {
    case AmountInvalidReason.InsufficientLimit:
      return (
        <>
          <GaloyErrorBox
            errorMessage={LL.SendBitcoinScreen.amountExceedsLimit({
              limit: formatMoneyAmount({
                moneyAmount: amountStatus.remainingLimit,
              }),
            })}
          />
          {currentLevel !== AccountLevel.Three && (
            <Text type="p2" style={styles.upgradeAccountText} onPress={onAccountUpgrade}>
              {LL.SendBitcoinScreen.upgradeAccountToIncreaseLimit()}
            </Text>
          )}
        </>
      )
    case AmountInvalidReason.InsufficientBalance:
      return (
        <GaloyErrorBox
          errorMessage={LL.SendBitcoinScreen.amountExceed({
            // Display-only: floor the balance shown in the error message (#690)
            balance: formatMoneyAmount({
              moneyAmount: toSpendableBalance(amountStatus.balance),
            }),
          })}
        />
      )
    case AmountInvalidReason.MinOnChainLimit:
      return (
        <GaloyErrorBox
          errorMessage={`${LL.SendBitcoinScreen.MinOnChainCashLimit({
            amount: formatMoneyAmount({ moneyAmount: amountStatus.minimum }),
          })} ${LL.SendBitcoinScreen.onchainSmallPaymentHint()}`}
        />
      )
    case AmountInvalidReason.MinOnChainSatLimit:
      return (
        <GaloyErrorBox
          errorMessage={`${LL.SendBitcoinScreen.MinOnChainSatLimit()} ${LL.SendBitcoinScreen.onchainSmallPaymentHint()}`}
        />
      )
    case AmountInvalidReason.MinFlashcardLimit:
      return <GaloyErrorBox errorMessage={LL.SendBitcoinScreen.MinFlashcardLimit()} />
    default:
      return null
  }
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => {
  return {
    upgradeAccountText: {
      marginTop: sg.space.xs,
      color: sg.color.accent,
      fontFamily: sg.font.medium,
      fontSize: sg.type.caption.size,
      textDecorationLine: "underline",
    },
  }
})
