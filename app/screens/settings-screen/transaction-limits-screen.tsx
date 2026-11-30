import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { ActivityIndicator, Button, View } from "react-native"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { gql } from "@apollo/client"

// components
import { Screen } from "@app/components/screen"
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { TransactionLimitsPeriod } from "@app/components/transaction-limits"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useAccountLimitsQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAppConfig } from "@app/hooks"
import { useCardTopupLimit } from "@app/hooks/use-card-topup-limit"
import { useTransferFlags } from "@app/hooks/use-transfer-flags"

gql`
  query accountLimits {
    me {
      id
      defaultAccount {
        id
        limits {
          withdrawal {
            totalLimit
            remainingLimit
            interval
          }
          internalSend {
            totalLimit
            remainingLimit
            interval
          }
          convert {
            totalLimit
            remainingLimit
            interval
          }
        }
      }
    }
  }
`

export const TransactionLimitsScreen = () => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()

  const { data, loading, error, refetch } = useAccountLimitsQuery({
    fetchPolicy: "no-cache",
    skip: !useIsAuthed(),
  })

  // Card top-up caps come from the backend globals (per account level), not
  // from accountLimits — undefined hides the section (level 0 / settings
  // unavailable) rather than showing a guessed number.
  const { fygaroTopup, dailyLimit } = useCardTopupLimit()

  // The ACH section is gated on the same flag the topup entry screen uses to
  // offer bridge (backend bridgeEnabled AND the bridgeTopupEnabled Firebase
  // kill switch) — an instance without bridge must not advertise an ACH rail
  // the app will not offer anywhere.
  const { bridgeEnabled } = useTransferFlags()

  const { name: bankName } = appConfig.galoyInstance

  if (error) {
    return (
      <Screen>
        <View style={styles.errorWrapper}>
          <Text style={styles.errorText}>{LL.TransactionLimitsScreen.error()}</Text>
          <Button
            title={LL.common.tryAgain()}
            disabled={loading}
            color={colors.error}
            onPress={() => refetch()}
          />
        </View>
      </Screen>
    )
  } else if (loading) {
    return (
      <Screen>
        <View style={styles.loadingWrapper}>
          <ActivityIndicator animating size="large" color={colors.primary} />
        </View>
      </Screen>
    )
  }
  return (
    <Screen preset="scroll" style={styles.list}>
      <WalletSection style={styles.limitWrapper}>
        <Text style={styles.valueFieldType}>{LL.TransactionLimitsScreen.receive()}</Text>
        <Text style={styles.valueRemaining}>
          {LL.TransactionLimitsScreen.unlimited()}
        </Text>
      </WalletSection>

      <WalletSection style={styles.limitWrapper}>
        <Text style={styles.valueFieldType}>{LL.TransactionLimitsScreen.withdraw()}</Text>
        {data?.me?.defaultAccount.limits?.withdrawal.map((data, index: number) => (
          <TransactionLimitsPeriod key={index} {...data} />
        ))}
      </WalletSection>

      <WalletSection style={styles.limitWrapper}>
        <Text style={styles.valueFieldType}>
          {LL.TransactionLimitsScreen.internalSend({ bankName })}
        </Text>
        {data?.me?.defaultAccount.limits?.internalSend.map((data, index: number) => (
          <TransactionLimitsPeriod key={index} {...data} />
        ))}
      </WalletSection>
      {(data?.me?.defaultAccount.limits?.convert?.length ?? 0) > 0 && (
        <>
          <WalletSection style={styles.limitWrapper}>
            <Text style={styles.valueFieldType}>
              {LL.TransactionLimitsScreen.stablesatTransfers()}
            </Text>
            {data?.me?.defaultAccount.limits?.convert.map((data, index: number) => (
              <TransactionLimitsPeriod key={index} {...data} />
            ))}
          </WalletSection>
        </>
      )}
      {dailyLimit !== undefined && (
        <>
          <WalletSection style={styles.limitWrapper}>
            <Text style={styles.valueFieldType}>
              {LL.TransactionLimitsScreen.cardTopup()}
            </Text>
            <TransactionLimitsPeriod
              totalLimit={Math.round(dailyLimit * 100)}
              interval={86400}
            />
            {fygaroTopup && (
              <Text style={styles.limitNote}>
                {LL.TransactionLimitsScreen.cardTopupMinimum({
                  amount: `$${fygaroTopup.minimumAmount.toFixed(2)}`,
                })}
              </Text>
            )}
          </WalletSection>
        </>
      )}
      {bridgeEnabled && (
        <>
          <WalletSection style={styles.limitWrapper}>
            <Text style={styles.valueFieldType}>
              {LL.TransactionLimitsScreen.bankTransferAch()}
            </Text>
            <Text style={styles.limitNote}>{LL.BankTransfer.achMinimumNotice()}</Text>
          </WalletSection>
        </>
      )}

      <View style={styles.infoWrapper}>
        <View style={styles.infoTitleWrapper}>
          <GaloyIcon name={"info"} size={20} color={colors.grey0} />
          <Text style={styles.infoTitle}>
            {LL.TransactionLimitsScreen.spendingLimits()}
          </Text>
        </View>
        <Text style={styles.infoDescription}>
          {LL.TransactionLimitsScreen.spendingLimitsDescription()}
        </Text>
      </View>
    </Screen>
  )
}

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    list: { padding: g.space.page, rowGap: g.space.lg },
    limitWrapper: { rowGap: g.space.sm },
    valueFieldType: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      fontSize: g.type.button.size,
    },
    valueRemaining: {
      fontFamily: g.font.semibold,
      fontVariant: ["tabular-nums"] as "tabular-nums"[],
      fontWeight: "bold",
      color: g.color.text,
    },
    limitNote: {
      fontFamily: g.font.regular,
      fontSize: g.type.label.size,
      color: g.color.textMuted,
      marginTop: g.space.xs,
    },
    errorWrapper: {
      justifyContent: "center",
      alignItems: "center",
      marginTop: "50%",
      marginBottom: "50%",
    },
    errorText: {
      color: colors.error,
      fontWeight: "bold",
      fontSize: 18,
      marginBottom: 20,
    },
    loadingWrapper: {
      justifyContent: "center",
      alignItems: "center",
      marginTop: "50%",
      marginBottom: "50%",
    },
    infoWrapper: {
      paddingVertical: g.space.md,
    },
    infoTitleWrapper: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: g.space.md,
    },
    infoTitle: {
      fontSize: g.type.button.size,
      fontFamily: g.font.semibold,
      marginLeft: g.space.sm,
      color: g.color.text,
    },
    infoDescription: {
      fontFamily: g.font.regular,
      fontSize: g.type.label.size,
      color: g.color.textMuted,
    },
  }
})
