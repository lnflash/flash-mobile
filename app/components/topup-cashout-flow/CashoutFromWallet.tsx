import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"

// assets
import { CashCoin } from "@app/components/style-guide/coins"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useDisplayCurrency, usePriceConversion } from "@app/hooks"

// types
import { DisplayCurrency, toSpendableBalance, UsdMoneyAmount } from "@app/types/amounts"

type Props = {
  usdBalance: UsdMoneyAmount
}

const CashoutFromWallet: React.FC<Props> = ({ usdBalance }) => {
  const styles = useStyles()
  const g = useStyleGuide()
  const { LL } = useI18nContext()
  const { convertMoneyAmount } = usePriceConversion()
  const { formatDisplayAndWalletAmount } = useDisplayCurrency()

  if (!convertMoneyAmount) return null

  // Display-only: floor to whole spendable minor units before conversion (#690)
  const spendableUsdBalance = toSpendableBalance(usdBalance)
  const convertedUsdBalance = convertMoneyAmount(spendableUsdBalance, DisplayCurrency)
  const formattedUsdBalance = formatDisplayAndWalletAmount({
    displayAmount: convertedUsdBalance,
    walletAmount: spendableUsdBalance,
  })

  return (
    <View style={styles.container}>
      <Text type="bl" bold>
        {LL.common.from()}
      </Text>
      <WalletSection style={styles.wallet}>
        <CashCoin size={g.size.rowAvatar} />
        <View style={styles.details}>
          <Text type="p1" bold style={styles.walletName}>
            {LL.common.usdAccount()}
          </Text>
          <Text type="bl" style={styles.balance}>
            {formattedUsdBalance}
          </Text>
        </View>
      </WalletSection>
    </View>
  )
}

export default CashoutFromWallet

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      gap: g.space.tight,
    },
    wallet: {
      flexDirection: "row",
      alignItems: "center",
      padding: g.space.md,
      gap: g.space.sm,
    },
    details: {
      flex: 1,
      gap: g.space.xs,
    },
    walletName: {
      color: g.color.text,
      fontFamily: g.font.semibold,
    },
    balance: {
      color: g.color.textMuted,
      fontVariant: ["tabular-nums" as const],
    },
  }
})
