import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useState } from "react"
import { TouchableOpacity, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"

import { useI18nContext } from "@app/i18n/i18n-react"
import { displayCurrencyCode } from "@app/utils/currency-display"
import { SgIcon, Surface } from "@app/components/style-guide"

import { CashoutAccountSource, last4Of, useCashoutAccounts } from "./use-cashout-accounts"

type Props = {
  /** Which rail's accounts to show: local (ERPNext) or Bridge external (US). */
  source?: CashoutAccountSource
  /** Payout currency already fixed by an offer; narrows the local selection. */
  preferredCurrency?: string
  /** The account chosen for this cashout; falls back to the server default. */
  selectedAccountId?: string
  /**
   * Makes the card a picker trigger: tapping it asks the screen to open its
   * CashoutAccountPicker (the sheet lives at the screen root, not in this
   * card — see CashoutAccountPicker). Without it the card is display-only (the
   * confirmation screen, where the offer is already locked to an account) and
   * tapping expands the account details.
   */
  onOpenPicker?: () => void
}

const CashoutWithdrawTo: React.FC<Props> = ({
  source = "local",
  preferredCurrency,
  selectedAccountId,
  onOpenPicker,
}) => {
  const styles = useStyles()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const [expanded, setExpanded] = useState(false)

  const isPicker = Boolean(onOpenPicker)
  const { isBridge, bankAccount, externalAccount } = useCashoutAccounts({
    source,
    selectedAccountId,
    preferredCurrency,
  })

  const current = bankAccount ?? externalAccount
  // Display-only mode has nothing to show without an account; the picker still
  // renders so the user can reach "Manage bank accounts" and add one.
  if (!current && !isPicker) return null

  const maskedAccount = bankAccount
    ? `**********${last4Of(bankAccount.accountNumber)}`
    : externalAccount
    ? `${externalAccount.bankName} ••${last4Of(externalAccount.accountNumberLast4)}`
    : isBridge
    ? LL.Cashout.noExternalAccountFound()
    : LL.Cashout.noBankAccountFound()

  const onPressCard = () => {
    if (onOpenPicker) {
      onOpenPicker()
      return
    }
    setExpanded(!expanded)
  }

  return (
    <View>
      <Text type="bl" bold>
        {LL.Cashout.withdrawTo()}
      </Text>
      <TouchableOpacity
        style={{ marginTop: guide.space.sm }}
        onPress={onPressCard}
        activeOpacity={0.7}
        testID="cashout-withdraw-to"
        accessibilityRole="button"
        accessibilityState={isPicker ? undefined : { expanded }}
      >
        <Surface look={guide.list.surface} contentStyle={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text type="bl">{maskedAccount}</Text>
              {isPicker && bankAccount && (
                <Text type="caption" color={guide.color.textMuted}>
                  {bankAccount.bankName} · {displayCurrencyCode(bankAccount.currency)}
                </Text>
              )}
            </View>
            <View style={{ transform: [{ rotate: expanded ? "90deg" : "0deg" }] }}>
              <SgIcon
                name="chevron"
                size={guide.size.icon.seeAll}
                look={guide.row.glyph}
              />
            </View>
          </View>
          {expanded && bankAccount && (
            <WalletSection style={styles.details}>
              <DetailRow label={LL.Cashout.bankName()} value={bankAccount.bankName} />
              <DetailRow label={LL.Cashout.bankBranch()} value={bankAccount.bankBranch} />
              <DetailRow
                label={LL.Cashout.accountNumber()}
                value={String(bankAccount.accountNumber)}
              />
              <DetailRow
                label={LL.Cashout.accountType()}
                value={bankAccount.accountType}
              />
              <DetailRow
                label={LL.Cashout.currency()}
                value={displayCurrencyCode(bankAccount.currency)}
              />
            </WalletSection>
          )}
        </Surface>
      </TouchableOpacity>
    </View>
  )
}

const DetailRow: React.FC<{ label: string; value: string }> = ({ label, value }) => {
  const styles = useStyles()
  return (
    <View style={styles.detailRow}>
      <Text type="bm" style={styles.detailLabel}>
        {label}
      </Text>
      <Text type="bm">{value}</Text>
    </View>
  )
}

export default CashoutWithdrawTo

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    card: {
      minHeight: g.size.rowHeight,
      paddingHorizontal: g.space.xl,
      paddingVertical: g.space.lg,
      justifyContent: "center",
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    headerText: {
      flex: 1,
      rowGap: 2,
      paddingRight: 12,
    },
    details: {
      marginTop: 12,
    },
    detailRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 4,
    },
    detailLabel: {
      fontFamily: g.font.regular,
      color: g.color.textMuted,
    },
  }
})
