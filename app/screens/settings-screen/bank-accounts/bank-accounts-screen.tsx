import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useState } from "react"
import { ActivityIndicator, Alert, Pressable, View } from "react-native"

import Clipboard from "@react-native-clipboard/clipboard"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { Icon, Text, makeStyles, useTheme } from "@rneui/themed"

import { Screen } from "@app/components/screen"
import { BridgeKycModal } from "@app/components/topup-cashout-flow"
import { useFeatureFlags } from "@app/config/feature-flags-context"
import { AccountLevel } from "@app/graphql/generated"
import { useAccountStatus } from "@app/hooks/use-account-status"
import { useBridgeKyc } from "@app/hooks/use-bridge-kyc"
import { usePlaidLink } from "@app/hooks/use-plaid-link"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useAppDispatch } from "@app/store/redux"
import { setAccountUpgrade } from "@app/store/redux/slices/accountUpgradeSlice"
import { displayCurrencyCode } from "@app/utils/currency-display"
import { useWhatsAppSupportAvailable } from "@app/hooks/use-whatsapp-support-available"
import {
  openSupportEmailAction,
  openWhatsAppAction,
} from "@app/components/contact-modal/contact-modal.logic"
import { testProps } from "@app/utils/testProps"
import { toastShow } from "@app/utils/toast"

import { bankAccountErrorMessage } from "./bank-account-errors"
import { BankAccountStatus, BankAccountVM } from "./types"
import { useBankAccounts } from "./use-bank-accounts"

// ---------------------------------------------------------------------------
// Receive (money-in) — the single Flash virtual account, read-only.
// ---------------------------------------------------------------------------

type ReceiveRowProps = {
  label: string
  value?: string | null
  masked?: boolean
  onCopy: () => void
}

const ReceiveRow = ({ label, value, masked, onCopy }: ReceiveRowProps) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const [revealed, setRevealed] = useState(!masked)

  const shown = revealed ? value : value ? `••••${String(value).slice(-4)}` : "-"

  return (
    <View style={styles.detailRow}>
      <View style={styles.detailText}>
        <Text type="p3" color={colors.grey1}>
          {label}
        </Text>
        <Text type="p1" bold selectable>
          {shown || "-"}
        </Text>
      </View>
      <View style={styles.rowActions}>
        {masked && Boolean(value) && (
          <Pressable
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel={
              revealed
                ? LL.BankAccountsScreen.hideAccountNumber()
                : LL.BankAccountsScreen.showAccountNumber()
            }
            onPress={() => setRevealed((r) => !r)}
          >
            <Icon
              name={revealed ? "eye-off-outline" : "eye-outline"}
              type="ionicon"
              size={20}
              color={colors.black}
            />
          </Pressable>
        )}
        {Boolean(value) && (
          <Pressable
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel={`${LL.AccountScreen.copy()} · ${label}`}
            onPress={onCopy}
          >
            <Icon name="copy-outline" type="ionicon" size={20} color={colors.black} />
          </Pressable>
        )}
      </View>
    </View>
  )
}

const ReceiveCard = ({ account }: { account: BankAccountVM }) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()

  const copyValue = (value: string | null | undefined, message: string) => {
    if (!value) return
    Clipboard.setString(value)
    toastShow({ type: "success", message })
  }

  const copyAll = () => {
    Clipboard.setString(
      [
        `Bank Name: ${account.bankName}`,
        `Account Number: ${account.accountNumber ?? ""}`,
        `Routing Number: ${account.routingNumber ?? ""}`,
      ].join("\n"),
    )
    toastShow({ type: "success", message: LL.BankAccountsScreen.accountDetailsCopied() })
  }

  if (account.pending) {
    return (
      <WalletSection style={styles.card}>
        <View style={styles.cardHeader}>
          <Text type="p1" bold>
            {LL.BankAccountsScreen.flashUsdAccount()}
          </Text>
          <StatusPill status="pending" />
        </View>
        <Text type="p3" color={colors.grey1}>
          {LL.BankAccountsScreen.receivingSetupPending()}
        </Text>
      </WalletSection>
    )
  }

  return (
    <WalletSection style={styles.card}>
      <View style={styles.cardHeader}>
        <Text type="p1" bold>
          {LL.BankAccountsScreen.flashUsdAccount()}
        </Text>
        <StatusPill status="verified" />
      </View>

      <ReceiveRow
        label={LL.BankAccountsScreen.bankName()}
        value={account.bankName}
        onCopy={() => copyValue(account.bankName, LL.BankAccountsScreen.bankNameCopied())}
      />
      <ReceiveRow
        label={LL.BankAccountsScreen.accountNumber()}
        value={account.accountNumber}
        masked
        onCopy={() =>
          copyValue(account.accountNumber, LL.BankAccountsScreen.accountNumberCopied())
        }
      />
      <ReceiveRow
        label={LL.BankAccountsScreen.routingNumber()}
        value={account.routingNumber}
        onCopy={() =>
          copyValue(account.routingNumber, LL.BankAccountsScreen.routingNumberCopied())
        }
      />

      <Text type="p3" color={colors.grey1} style={styles.cardHint}>
        {LL.BankAccountsScreen.receiveCardHint()}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={LL.BankAccountsScreen.copyAllDetails()}
        style={styles.secondaryButton}
        onPress={copyAll}
      >
        <Icon name="copy-outline" type="ionicon" size={18} color={colors.primary} />
        <Text type="p2" bold color={colors.primary}>
          {LL.BankAccountsScreen.copyAllDetails()}
        </Text>
      </Pressable>
    </WalletSection>
  )
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

const statusLabels = {
  verified: "verified",
  pending: "pending",
  actionRequired: "actionNeeded",
  unknown: "unknownStatus",
} as const

const StatusPill = ({ status }: { status: BankAccountStatus }) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()

  const color = {
    verified: colors.green,
    pending: colors.warning,
    actionRequired: colors.error,
    unknown: colors.grey3,
  }[status]
  const label = LL.BankAccountsScreen[statusLabels[status]]()

  return (
    <View style={[styles.pill, { borderColor: color }]}>
      <Text type="p4" bold color={color}>
        {label}
      </Text>
    </View>
  )
}

// ---------------------------------------------------------------------------
// Withdraw (money-out) — grouped by rail, because the server keeps ONE default
// per rail (Bridge external accounts / ERPNext local accounts), not one per
// currency. Each group is therefore a true radio group: exactly one default.
// ---------------------------------------------------------------------------

type WithdrawRowProps = {
  account: BankAccountVM
  /** A set-default / remove call is in flight for this account. */
  busy: boolean
  onSetDefault: () => void
  onEdit: () => void
  onRemove: () => void
}

const WithdrawRow = ({
  account,
  busy,
  onSetDefault,
  onEdit,
  onRemove,
}: WithdrawRowProps) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()

  const confirmRemove = () =>
    Alert.alert(
      LL.BankAccountsScreen.removeConfirmTitle(),
      LL.BankAccountsScreen.removeConfirmMessage({
        bankName: account.bankName,
        last4: account.last4,
      }),
      [
        { text: LL.common.cancel(), style: "cancel" },
        { text: LL.BankAccountsScreen.remove(), style: "destructive", onPress: onRemove },
      ],
    )

  // At most Edit / Remove / Cancel. Android's Alert keeps only the first
  // three buttons, so a fourth would silently drop Cancel and leave nothing but
  // live mutations to pick from. "Set as default" lives on the radio tap.
  const openActions = () => {
    const options: {
      text: string
      style?: "cancel" | "destructive"
      onPress?: () => void
    }[] = []
    // Bridge has no edit API: removing and re-adding is the pattern there.
    if (account.source === "erpnext") {
      options.push({ text: LL.BankAccountsScreen.updateDetails(), onPress: onEdit })
    }
    if (account.canRemove) {
      options.push({
        text: LL.BankAccountsScreen.remove(),
        style: "destructive",
        onPress: confirmRemove,
      })
    }
    options.push({ text: LL.common.cancel(), style: "cancel" })
    Alert.alert(
      account.bankName,
      LL.BankAccountsScreen.accountEnding({ last4: account.last4 }),
      options,
      // Android defaults to cancelable: false — back / tap-outside must dismiss.
      { cancelable: true },
    )
  }

  return (
    <View style={styles.detailRow}>
      <Pressable
        style={styles.radioTap}
        disabled={busy || !account.canSetDefault}
        onPress={onSetDefault}
        accessibilityRole="radio"
        accessibilityState={{
          checked: account.isDefault,
          disabled: busy || !account.canSetDefault,
        }}
        testID={`bank-account-radio-${account.key}`}
        accessibilityLabel={`${account.bankName} · ${LL.BankAccountsScreen.accountEnding({
          last4: account.last4,
        })} · ${displayCurrencyCode(account.currency)} · ${LL.BankAccountsScreen[
          statusLabels[account.status]
        ]()}`}
      >
        <Icon
          name={account.isDefault ? "radio-button-on" : "radio-button-off"}
          type="ionicon"
          size={22}
          color={account.isDefault ? colors.primary : colors.grey3}
        />
        <View style={styles.withdrawText}>
          <View style={styles.sideToSide}>
            <Text type="p1" bold>
              {account.bankName}
            </Text>
            {account.isDefault && (
              <View style={styles.defaultBadge}>
                <Text type="p4" bold color={colors.white}>
                  {LL.BankAccountsScreen.defaultBadge()}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.sideToSide}>
            <Text type="p3" color={colors.grey1}>
              ••••{account.last4} · {displayCurrencyCode(account.currency)}
            </Text>
            <StatusPill status={account.status} />
          </View>
        </View>
      </Pressable>
      {busy ? (
        <View style={styles.iconButton}>
          <ActivityIndicator />
        </View>
      ) : (
        <Pressable
          style={styles.iconButton}
          onPress={openActions}
          testID={`bank-account-actions-${account.key}`}
          accessibilityRole="button"
          accessibilityLabel={`${LL.HomeScreen.more()} · ${
            account.bankName
          } · ${LL.BankAccountsScreen.accountEnding({ last4: account.last4 })}`}
        >
          <Icon
            name="ellipsis-horizontal"
            type="ionicon"
            size={20}
            color={colors.grey2}
          />
        </Pressable>
      )}
    </View>
  )
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export const BankAccountsScreen: React.FC = () => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const whatsAppAvailable = useWhatsAppSupportAvailable()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()

  // ENG-465 kill switch: with Bridge remotely disabled only the local
  // (Jamaican) accounts are managed here; every Bridge section is hidden.
  const { bridgeTopupEnabled } = useFeatureFlags()

  const {
    loading,
    kycApproved,
    receiveAccount,
    withdrawGroups,
    setDefault,
    remove,
    setDefaultState,
    removeState,
    refetch,
  } = useBankAccounts()

  const busyKey =
    (setDefaultState.loading && setDefaultState.accountKey) ||
    (removeState.loading && removeState.accountKey) ||
    undefined

  const onSetDefault = async (account: BankAccountVM) => {
    if (account.isDefault || busyKey) return
    const result = await setDefault(account)
    toastShow(
      result.ok
        ? { type: "success", message: LL.BankAccountsScreen.defaultUpdated() }
        : { type: "error", message: bankAccountErrorMessage(LL, result) },
    )
  }

  const onRemove = async (account: BankAccountVM) => {
    if (busyKey) return
    const result = await remove(account)
    toastShow(
      result.ok
        ? { type: "success", message: LL.BankAccountsScreen.accountRemoved() }
        : { type: "error", message: bankAccountErrorMessage(LL, result) },
    )
  }

  // The locked card gates on the usdAccount capability (Bridge KYC), so its
  // CTA launches the KYC flow directly (ENG-516). Bridge has an L1 floor:
  // unverified accounts are sent through the verify wizard first.
  const {
    kycModalVisible,
    kycRejected,
    refetchKycStatus,
    startBridgeKyc,
    closeKycModal,
    submitBridgeKyc,
  } = useBridgeKyc()
  const { capabilities } = useAccountStatus()
  const dispatch = useAppDispatch()
  const onVerifyIdentity = () => {
    if (!capabilities.verified) {
      dispatch(setAccountUpgrade({ accountType: AccountLevel.One, numOfSteps: 3 }))
      navigation.navigate("PersonalInformation")
      return
    }
    startBridgeKyc()
  }

  // Add-bank-account is Plaid-first (ENG-524): request a linkToken and open
  // Plaid Link; BRIDGE_PLAID_NOT_AVAILABLE falls back to the manual
  // bank-details form. The linked account arrives via Bridge's webhook, so
  // refetch on link.
  const { linkBankAccount } = usePlaidLink({
    onLinked: refetch,
    onManualEntry: () =>
      navigation.navigate("BridgeAddExternalAccount", { returnTo: "BankAccounts" }),
  })

  // Every ERPNext bank-account mutation needs an ERPNext customer, which the
  // account upgrade creates (server: BANK_ACCOUNT_UPGRADE_REQUIRED). Say so
  // before the user fills in the form, not after. An account already on file
  // proves the customer exists, whatever the capability read says. The edit
  // screen still handles the server error as the backstop.
  const hasLocalAccount = withdrawGroups.some((group) => group.rail === "local")
  const canAddLocalAccount = capabilities.bankPayout || hasLocalAccount
  const onAddLocalAccount = () => {
    if (canAddLocalAccount) {
      navigation.navigate("EditBankAccount", { mode: "add" })
      return
    }
    Alert.alert(
      LL.BankAccountsScreen.upgradeRequiredTitle(),
      LL.BankAccountsScreen.errorUpgradeRequired(),
      [
        { text: LL.common.cancel(), style: "cancel" },
        {
          text: LL.BankAccountsScreen.upgradeYourAccount(),
          onPress: () => navigation.navigate("AccountType"),
        },
      ],
      { cancelable: true },
    )
  }

  useFocusEffect(
    React.useCallback(() => {
      refetch()
      if (bridgeTopupEnabled) refetchKycStatus()
    }, [bridgeTopupEnabled, refetch, refetchKycStatus]),
  )

  if (loading) {
    return (
      <Screen style={styles.centered}>
        <ActivityIndicator />
      </Screen>
    )
  }

  return (
    <Screen preset="scroll" style={styles.container}>
      {/* RECEIVE */}
      {bridgeTopupEnabled && (
        <>
          <View style={styles.sectionHeader}>
            <Text type="p2" bold color={colors.grey1}>
              {LL.BankAccountsScreen.receiveMoney()}
            </Text>
            <View style={styles.direction}>
              <Icon name="arrow-down" type="ionicon" size={14} color={colors.grey2} />
              <Text type="p4" color={colors.grey2}>
                {LL.BankAccountsScreen.intoFlash()}
              </Text>
            </View>
          </View>

          {kycApproved ? (
            receiveAccount ? (
              <ReceiveCard account={receiveAccount} />
            ) : (
              <WalletSection style={styles.card}>
                <Text type="p3" color={colors.grey1}>
                  {LL.BankAccountsScreen.receivingNotReady()}
                </Text>
              </WalletSection>
            )
          ) : (
            <WalletSection style={styles.lockedCard}>
              <View style={styles.lockedIconRow}>
                <Icon
                  name="lock-closed"
                  type="ionicon"
                  size={32}
                  color={colors.primary}
                />
              </View>
              <Text type="p1" bold style={styles.lockedTitle}>
                {LL.BankAccountsScreen.verifyIdentityTitle()}
              </Text>
              <Text type="p3" color={colors.grey1} style={styles.lockedDesc}>
                {LL.BankAccountsScreen.verifyIdentityDescription()}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={LL.BankAccountsScreen.upgradeYourAccount()}
                style={styles.upgradeButton}
                onPress={onVerifyIdentity}
              >
                <Icon
                  name="shield-checkmark-outline"
                  type="ionicon"
                  size={20}
                  color={colors.white}
                />
                <Text type="p1" bold color={colors.white}>
                  {LL.BankAccountsScreen.upgradeYourAccount()}
                </Text>
              </Pressable>
            </WalletSection>
          )}
        </>
      )}

      {/* WITHDRAW */}
      <View style={styles.sectionHeader}>
        <Text type="p2" bold color={colors.grey1}>
          {LL.BankAccountsScreen.withdrawTo()}
        </Text>
        <View style={styles.direction}>
          <Icon name="arrow-up" type="ionicon" size={14} color={colors.grey2} />
          <Text type="p4" color={colors.grey2}>
            {LL.BankAccountsScreen.outOfFlash()}
          </Text>
        </View>
      </View>
      <Text type="p3" color={colors.grey1} style={styles.subhint}>
        {LL.BankAccountsScreen.defaultHint()}
      </Text>

      {withdrawGroups.length === 0 ? (
        <WalletSection style={styles.card}>
          <Text type="p3" color={colors.grey1}>
            {LL.BankAccountsScreen.noWithdrawalAccounts()}
          </Text>
        </WalletSection>
      ) : (
        withdrawGroups.map((group) => (
          <View key={group.rail} style={styles.group}>
            <Text type="p3" bold color={colors.grey2} style={styles.groupTitle}>
              {group.rail === "us"
                ? LL.BankAccountsScreen.usBankAccounts()
                : LL.BankAccountsScreen.localBankAccounts()}
            </Text>
            <WalletSection style={styles.groupBody}>
              {group.accounts.map((account) => (
                <WithdrawRow
                  key={account.key}
                  account={account}
                  busy={busyKey === account.key}
                  onSetDefault={() => onSetDefault(account)}
                  onRemove={() => onRemove(account)}
                  onEdit={() =>
                    navigation.navigate("EditBankAccount", {
                      mode: "edit",
                      accountId: account.id,
                      bankName: account.bankName,
                      bankBranch: account.bankBranch ?? "",
                      accountType: account.accountType ?? "",
                      accountNumber: account.accountNumber ?? "",
                      currency: account.currencyRaw ?? account.currency,
                    })
                  }
                />
              ))}
            </WalletSection>
          </View>
        ))
      )}

      {/* Local (Jamaican) accounts are ERPNext-backed and independent of
          Bridge, so this CTA stays available when the Bridge flag is off. */}
      <Pressable
        style={[
          bridgeTopupEnabled ? styles.outlineButton : styles.primaryButton,
          !bridgeTopupEnabled && styles.primaryButtonNoManual,
        ]}
        onPress={onAddLocalAccount}
        {...testProps("add-jamaican-bank-account")}
        accessibilityRole="button"
        accessibilityLabel={LL.BankAccountsScreen.addJamaicanAccount()}
      >
        <Icon
          name="add"
          type="ionicon"
          size={20}
          color={bridgeTopupEnabled ? colors.primary : colors.white}
        />
        <Text type="p1" bold color={bridgeTopupEnabled ? colors.primary : colors.white}>
          {LL.BankAccountsScreen.addJamaicanAccount()}
        </Text>
      </Pressable>

      {bridgeTopupEnabled && (
        <Pressable
          style={[
            styles.primaryButton,
            // The manual-entry button below (kycApproved-gated) carries the 24px
            // bottom spacing; when it's hidden, restore it here.
            !kycApproved && styles.primaryButtonNoManual,
            !kycApproved && styles.disabled,
          ]}
          accessibilityRole="button"
          accessibilityLabel={LL.BankAccountsScreen.addBankAccount()}
          accessibilityState={{ disabled: !kycApproved }}
          disabled={!kycApproved}
          onPress={linkBankAccount}
        >
          <Icon name="add" type="ionicon" size={20} color={colors.white} />
          <Text type="p1" bold color={colors.white}>
            {LL.BankAccountsScreen.addBankAccount()}
          </Text>
        </Pressable>
      )}

      {/* Manual entry: bypasses Plaid Link (and its phone/OTP step) entirely,
          routing straight to bridgeCreateExternalAccount. Always available so a
          user blocked inside the Plaid webview (e.g. OTP rate limit) still has a
          path in — not just the BRIDGE_PLAID_NOT_AVAILABLE fallback. */}
      {kycApproved && (
        <Pressable
          accessibilityRole="button"
          style={styles.manualEntryButton}
          onPress={() =>
            navigation.navigate("BridgeAddExternalAccount", { returnTo: "BankAccounts" })
          }
        >
          <Icon name="create-outline" type="ionicon" size={18} color={colors.primary} />
          <Text type="p2" bold color={colors.primary}>
            {LL.BankAccountsScreen.enterBankDetailsManually()}
          </Text>
        </Pressable>
      )}

      <Pressable
        accessibilityRole="button"
        style={styles.supportButton}
        onPress={() =>
          whatsAppAvailable ? openWhatsAppAction("", LL) : openSupportEmailAction(LL)
        }
      >
        <Icon
          name={whatsAppAvailable ? "logo-whatsapp" : "mail-outline"}
          type="ionicon"
          size={20}
          color={colors.primary}
        />
        <Text type="p2" bold color={colors.primary}>
          {LL.BankAccountsScreen.contactSupport()}
        </Text>
      </Pressable>

      <BridgeKycModal
        visible={kycModalVisible}
        rejected={kycRejected}
        onClose={closeKycModal}
        onSubmit={submitBridgeKyc}
      />
    </Screen>
  )
}

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      flexGrow: 1,
      paddingHorizontal: g.space.page,
      paddingBottom: g.space.page,
    },
    centered: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 20,
      marginBottom: 10,
    },
    direction: {
      flexDirection: "row",
      alignItems: "center",
      columnGap: 4,
    },
    subhint: {
      marginBottom: 12,
    },
    card: {
      rowGap: g.space.sm,
    },
    cardHeader: {
      gap: g.space.sm,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 4,
    },
    cardHint: {
      marginTop: 8,
    },
    lockedTitle: {
      marginBottom: 4,
    },
    lockedCard: {
      padding: g.space.page,
      alignItems: "center",
      rowGap: 8,
    },
    lockedIconRow: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.grey5,
      marginBottom: 4,
    },
    lockedDesc: {
      textAlign: "center",
      marginBottom: 8,
    },
    upgradeButton: {
      minHeight: 52,
      borderRadius: 12,
      paddingHorizontal: 24,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      columnGap: 8,
      backgroundColor: colors.primary,
    },
    detailRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      minHeight: 64,
      borderBottomWidth: 1,
      borderBottomColor: colors.grey4,
    },
    detailText: {
      flex: 1,
      rowGap: 4,
      paddingRight: 16,
    },
    rowActions: {
      flexDirection: "row",
      alignItems: "center",
      columnGap: 4,
    },
    iconButton: {
      minHeight: g.size.headerButton,
      minWidth: g.size.headerButton,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
    },
    secondaryButton: {
      minHeight: g.size.headerButton,
      borderRadius: 10,
      marginTop: 4,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      columnGap: 8,
    },
    pill: {
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    group: {
      marginBottom: 12,
    },
    groupTitle: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      marginBottom: 6,
    },
    groupBody: { paddingVertical: g.space.xs },
    radioTap: {
      minHeight: g.size.headerButton,
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      columnGap: 12,
      paddingRight: 12,
    },
    withdrawText: {
      flex: 1,
      rowGap: 4,
    },
    sideToSide: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    defaultBadge: {
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 2,
      backgroundColor: colors.primary,
    },
    primaryButton: {
      minHeight: 56,
      borderRadius: 12,
      marginTop: 12,
      marginBottom: 8,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      columnGap: 8,
      backgroundColor: colors.primary,
    },
    primaryButtonNoManual: {
      marginBottom: 24,
    },
    outlineButton: {
      minHeight: 56,
      borderRadius: 12,
      marginTop: 12,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      columnGap: 8,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    manualEntryButton: {
      minHeight: g.size.headerButton,
      borderRadius: 12,
      marginBottom: 24,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      columnGap: 8,
    },
    disabled: {
      opacity: 0.5,
    },
    supportButton: {
      minHeight: 48,
      borderRadius: 12,
      marginBottom: 24,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      columnGap: 8,
    },
  }
})
