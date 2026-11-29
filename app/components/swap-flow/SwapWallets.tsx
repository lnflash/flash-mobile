import React from "react"
import { Platform, TouchableOpacity, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// types
import { WalletCurrency } from "@app/graphql/generated"

// assets
import SwitchButton from "@app/assets/icons-redesign/transfer.svg"

type Props = {
  fromWalletCurrency: WalletCurrency
  formattedBtcBalance: string
  formattedUsdBalance: string
  canToggleWallet: boolean
  setFromWalletCurrency: (val: WalletCurrency) => void
}

const SwapWallets: React.FC<Props> = ({
  fromWalletCurrency,
  formattedBtcBalance,
  formattedUsdBalance,
  canToggleWallet,
  setFromWalletCurrency,
}) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  const toggleWallet = () => {
    setFromWalletCurrency(fromWalletCurrency === "BTC" ? "USD" : "BTC")
  }

  return (
    <Surface
      look={sg.list.surface}
      style={styles.walletSelectorContainer}
      contentStyle={styles.walletsContainer}
    >
      <View style={styles.fromFieldContainer}>
        <View style={styles.walletSelectorInfoContainer}>
          {fromWalletCurrency === WalletCurrency.Btc ? (
            <Text
              style={styles.walletCurrencyText}
            >{`${LL.common.from()} ${LL.common.btcAccount()}`}</Text>
          ) : (
            <Text
              style={styles.walletCurrencyText}
            >{`${LL.common.from()} ${LL.common.usdAccount()}`}</Text>
          )}
          <View style={styles.walletSelectorBalanceContainer}>
            <Text style={styles.balanceText}>
              {fromWalletCurrency === WalletCurrency.Btc
                ? formattedBtcBalance
                : formattedUsdBalance}
            </Text>
          </View>
        </View>
      </View>
      <View style={styles.walletSeparator}>
        <View style={styles.line}></View>
        <TouchableOpacity
          style={styles.switchButton}
          disabled={!canToggleWallet}
          onPress={toggleWallet}
        >
          <SwitchButton color={sg.color.accent} />
        </TouchableOpacity>
      </View>
      <View style={styles.toFieldContainer}>
        <View style={styles.walletSelectorInfoContainer}>
          {fromWalletCurrency === WalletCurrency.Btc ? (
            <Text
              style={styles.walletCurrencyText}
            >{`${LL.common.to()} ${LL.common.usdAccount()}`}</Text>
          ) : (
            <Text
              style={styles.walletCurrencyText}
            >{`${LL.common.to()} ${LL.common.btcAccount()}`}</Text>
          )}
          <View style={styles.walletSelectorBalanceContainer}>
            <Text style={styles.balanceText}>
              {fromWalletCurrency === WalletCurrency.Btc
                ? formattedUsdBalance
                : formattedBtcBalance}
            </Text>
          </View>
        </View>
      </View>
    </Surface>
  )
}

export default SwapWallets

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  toFieldContainer: {
    flexDirection: "row",
    marginTop: sg.space.lg,
    marginRight: sg.size.headerButton + sg.space.xl,
  },
  walletSelectorContainer: {},
  walletsContainer: {
    padding: sg.space.lg,
  },
  walletSeparator: {
    flexDirection: "row",
    height: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  line: {
    backgroundColor: sg.color.divider,
    height: 1,
    flex: 1,
  },
  switchButton: {
    height: sg.size.headerButton,
    width: sg.size.headerButton,
    borderRadius: sg.size.headerButton / 2,
    elevation: Platform.OS === "android" ? 50 : 0,
    backgroundColor: sg.color.page,
    borderWidth: 1,
    borderColor: sg.color.divider,
    justifyContent: "center",
    alignItems: "center",
  },
  fromFieldContainer: {
    flexDirection: "row",
    marginRight: sg.size.headerButton + sg.space.xl,
  },
  walletSelectorInfoContainer: {
    flex: 1,
    flexDirection: "column",
  },
  walletCurrencyText: {
    fontFamily: sg.font.medium,
    fontSize: sg.type.caption.size,
    color: sg.color.textMuted,
  },
  walletSelectorBalanceContainer: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: sg.space.xs,
  },
  balanceText: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.button.size,
    color: sg.color.text,
  },
}))
