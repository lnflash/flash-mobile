import React, { useMemo } from "react"
import { TouchableOpacity, View } from "react-native"
import { Text, makeStyles } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useWalletOverviewScreenQuery, WalletCurrency } from "@app/graphql/generated"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"

// components
import { GaloyErrorBox } from "../atomic/galoy-error-box"
import { CurrencyKeyboard } from "../currency-keyboard"
import { Key } from "./number-pad-reducer"
import { PrimaryBtn } from "../buttons"

// hooks
import { useBreez, useDisplayCurrency } from "@app/hooks"

// utils
import {
  toBtcMoneyAmount,
  toSpendableBalance,
  toUsdMoneyAmount,
} from "@app/types/amounts"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { testProps } from "@app/utils/testProps"

export type MaxChipState = "available" | "computing" | "active" | "disabled"

export type AmountInputScreenUIProps = {
  walletCurrency: WalletCurrency
  /** The wallet whose balance the header shows; defaults to `walletCurrency`. */
  balanceWalletCurrency?: WalletCurrency
  primaryCurrencySymbol?: string
  primaryCurrencyFormattedAmount?: string
  primaryCurrencyCode: string
  secondaryCurrencySymbol?: string
  secondaryCurrencyFormattedAmount?: string
  secondaryCurrencyCode?: string
  errorMessage?: string
  infoMessage?: string
  setAmountDisabled?: boolean
  maxChipState?: MaxChipState
  onMaxPress?: () => void
  onKeyPress: (key: Key) => void
  onToggleCurrency?: () => void
  onClearAmount: () => void
  onSetAmountPress?: () => void
  goBack: () => void
}

export const AmountInputScreenUI: React.FC<AmountInputScreenUIProps> = ({
  walletCurrency,
  balanceWalletCurrency = walletCurrency,
  primaryCurrencySymbol,
  primaryCurrencyFormattedAmount,
  primaryCurrencyCode,
  secondaryCurrencySymbol,
  secondaryCurrencyFormattedAmount,
  secondaryCurrencyCode,
  errorMessage,
  infoMessage,
  onKeyPress,
  onToggleCurrency,
  onSetAmountPress,
  setAmountDisabled,
  maxChipState,
  onMaxPress,
  goBack,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { bottom } = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()
  const { moneyAmountToDisplayCurrencyString } = useDisplayCurrency()

  const { data } = useWalletOverviewScreenQuery({ fetchPolicy: "cache-only" })

  const balanceText = useMemo(() => {
    // Floor to whole spendable minor units before display conversion so the
    // header never shows a balance the user can't actually send (#690).
    if (balanceWalletCurrency === WalletCurrency.Btc) {
      return moneyAmountToDisplayCurrencyString({
        moneyAmount: toSpendableBalance(toBtcMoneyAmount(btcWallet?.balance ?? 0)),
      })
    }
    const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)
    return moneyAmountToDisplayCurrencyString({
      moneyAmount: toSpendableBalance(toUsdMoneyAmount(usdWallet?.balance ?? 0)),
    })
  }, [
    balanceWalletCurrency,
    btcWallet?.balance,
    data,
    moneyAmountToDisplayCurrencyString,
  ])

  return (
    <View
      style={[
        styles.amountInputScreenContainer,
        { marginBottom: !bottom ? sg.space.page : sg.space.md },
      ]}
    >
      <View style={styles.topContainer}>
        <View style={styles.header}>
          <Surface
            look={sg.list.surface}
            style={styles.balance}
            contentStyle={styles.balanceContent}
          >
            <Text style={styles.balanceLabel}>Balance</Text>
            <View style={styles.balanceValueRow}>
              <Text style={styles.balanceText}>{balanceText}</Text>
              {maxChipState && (
                <TouchableOpacity
                  {...testProps("Max Amount Chip")}
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: maxChipState === "disabled",
                    selected: maxChipState === "active",
                    busy: maxChipState === "computing",
                  }}
                  disabled={maxChipState === "disabled"}
                  onPress={onMaxPress}
                  style={[
                    styles.maxChip,
                    maxChipState === "active" && styles.maxChipActive,
                    maxChipState === "computing" && styles.maxChipComputing,
                    maxChipState === "disabled" && styles.maxChipDisabled,
                  ]}
                >
                  <Text
                    style={[
                      styles.maxChipText,
                      maxChipState === "active" && styles.maxChipTextActive,
                      maxChipState === "disabled" && styles.maxChipTextDisabled,
                    ]}
                  >
                    {LL.AmountInputScreen.max()}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </Surface>
          <TouchableOpacity
            style={styles.close}
            onPress={goBack}
            accessibilityRole="button"
            accessibilityLabel={LL.common.close()}
          >
            <SgIcon look={sg.row.glyph} name="close" size={sg.size.icon.header} />
          </TouchableOpacity>
        </View>
        <Text
          type={primaryCurrencyCode === "SAT" ? "h03" : "h04"}
          style={styles.primaryAmount}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {`${primaryCurrencySymbol}${primaryCurrencyFormattedAmount || 0}`}
          {!primaryCurrencySymbol && <Text>{` ${primaryCurrencyCode}`}</Text>}
        </Text>
        {!!secondaryCurrencyCode && (
          <TouchableOpacity
            style={styles.secondaryAmount}
            onPress={onToggleCurrency}
            accessibilityHint={LL.common.currency()}
            accessibilityRole="button"
          >
            <Text
              style={styles.secondaryAmountText}
            >{`${secondaryCurrencySymbol}${secondaryCurrencyFormattedAmount} ${
              secondaryCurrencySymbol ? "" : secondaryCurrencyCode
            }`}</Text>
            <SgIcon look={sg.row.glyph} name="swap" size={sg.type.label.size} />
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.bottomContainer}>
        <View style={styles.infoContainer}>
          {errorMessage ? (
            <GaloyErrorBox errorMessage={errorMessage} />
          ) : infoMessage ? (
            <Text {...testProps("Max Amount Note")} style={styles.infoText}>
              {infoMessage}
            </Text>
          ) : null}
        </View>
        <CurrencyKeyboard onPress={onKeyPress} />
        <PrimaryBtn
          disabled={!onSetAmountPress || setAmountDisabled}
          onPress={onSetAmountPress ? onSetAmountPress : () => {}}
          label={LL.AmountInputScreen.setAmount()}
          btnStyle={styles.btnStyle}
          testID="amount-input-set"
        />
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  amountInputScreenContainer: {
    flex: 1,
    backgroundColor: sg.color.page,
  },
  balanceContent: {
    alignItems: "center",
    gap: sg.space.xs,
    paddingVertical: sg.space.sm,
    paddingHorizontal: sg.space.lg,
  },
  balanceLabel: {
    fontFamily: sg.font.medium,
    fontSize: sg.type.caption.size,
    color: sg.color.textMuted,
  },
  balanceText: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.label.size,
    color: sg.color.text,
  },
  balanceValueRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  maxChip: {
    marginLeft: sg.space.sm,
    borderWidth: 1,
    borderColor: sg.color.accent,
    borderRadius: sg.space.lg,
    paddingHorizontal: sg.space.md,
    paddingVertical: sg.space.xs,
  },
  maxChipActive: {
    backgroundColor: sg.color.accent,
  },
  // Subtle in-flight feedback while the fee estimate runs, so the tap
  // doesn't look like it did nothing.
  maxChipComputing: {
    opacity: 0.5,
  },
  maxChipDisabled: {
    borderColor: colors.grey3,
  },
  maxChipText: {
    color: sg.color.accent,
    fontSize: sg.type.caption.size,
    fontFamily: sg.font.bold,
  },
  maxChipTextActive: {
    color: sg.color.accentText,
  },
  maxChipTextDisabled: {
    color: colors.grey3,
  },
  infoText: {
    textAlign: "center",
    fontFamily: sg.font.regular,
    fontSize: sg.type.rowTitle.size,
    color: sg.color.textMuted,
  },
  topContainer: {
    alignItems: "center",
    paddingHorizontal: sg.space.page,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
    marginTop: sg.space.md,
    gap: sg.space.sm,
  },
  balance: {
    flex: 1,
    marginLeft: sg.size.headerButton,
  },
  close: {
    width: sg.size.headerButton,
    height: sg.size.headerButton,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryAmount: {
    marginTop: sg.space.xxl * 2,
    color: sg.color.text,
    fontFamily: sg.font.bold,
    textAlign: "center",
    alignSelf: "stretch",
  },
  secondaryAmount: {
    flexDirection: "row",
    alignItems: "center",
    gap: sg.space.sm,
    minHeight: sg.size.headerButton,
    maxWidth: "100%",
    borderRadius: sg.size.headerButton / 2,
    borderWidth: 1,
    borderColor: sg.color.divider,
    marginTop: sg.space.xl,
    paddingHorizontal: sg.space.xl,
  },
  secondaryAmountText: {
    flexShrink: 1,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    color: sg.color.textMuted,
  },
  infoContainer: {
    paddingHorizontal: sg.space.page,
    marginBottom: sg.space.md,
  },
  bottomContainer: {
    flex: 1,
    justifyContent: "flex-end",
  },
  btnStyle: {
    marginHorizontal: sg.space.page,
    marginTop: sg.space.md,
  },
}))
