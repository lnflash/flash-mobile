import React, { useCallback, useState } from "react"
import { ActivityIndicator, Alert, RefreshControl, ScrollView } from "react-native"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { Text, makeStyles } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useFocusEffect } from "@react-navigation/native"

// components
import { Screen } from "@app/components/screen"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { BridgeKycModal } from "@app/components/topup-cashout-flow"
import TransferMethods, {
  TransferMethod,
} from "@app/components/topup-cashout-flow/TransferMethods"

// hooks
import {
  AccountLevel,
  useBridgeExternalAccountsQuery,
  useBridgeInitiateKycMutation,
  useBridgeKycStatusQuery,
} from "@app/graphql/generated"
import { useActivityIndicator, useTransferFlags } from "@app/hooks"
import { usePlaidLink } from "@app/hooks/use-plaid-link"
import { useLevel } from "@app/graphql/level-context"

// utils
import { isKycInReview, isKycRejected } from "@app/utils/bridge-kyc-status"

type Props = StackScreenProps<RootStackParamList, "TopupCashout">

const TopupCashout: React.FC<Props> = ({ navigation }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  const { currentLevel } = useLevel()
  const guide = useStyleGuide()
  const { toggleActivityIndicator } = useActivityIndicator()
  const {
    topupEnabled,
    cashoutEnabled,
    bridgeEnabled,
    loading,
    refetch: refetchFlags,
  } = useTransferFlags()

  const [bridgeKycModalVisible, setBridgeKycModalVisible] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const [initiateBridgeKyc] = useBridgeInitiateKycMutation()

  const { data: kycStatusData, refetch: refetchKycStatus } = useBridgeKycStatusQuery({
    fetchPolicy: "cache-and-network",
    skip: !bridgeEnabled,
  })
  const { data: externalAccountsData, refetch: refetchExternalAccounts } =
    useBridgeExternalAccountsQuery({
      fetchPolicy: "cache-and-network",
      skip: !bridgeEnabled,
    })

  useFocusEffect(
    useCallback(() => {
      refetchFlags().catch(() => undefined)
      if (!bridgeEnabled) return
      refetchKycStatus().catch(() => undefined)
      refetchExternalAccounts().catch(() => undefined)
    }, [bridgeEnabled, refetchFlags, refetchKycStatus, refetchExternalAccounts]),
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await refetchFlags()
      if (bridgeEnabled)
        await Promise.all([refetchKycStatus(), refetchExternalAccounts()])
    } catch {
      Alert.alert(LL.common.error(), LL.BridgeKyc.genericError())
    } finally {
      setRefreshing(false)
    }
  }, [LL, bridgeEnabled, refetchFlags, refetchKycStatus, refetchExternalAccounts])

  const checkAccountLevel = useCallback(
    (type: "card" | "bankTransfer" | "cashout") => {
      if (type === "card") {
        navigation.navigate("TopupDetails", { paymentType: type })
      } else if (currentLevel === AccountLevel.One) {
        Alert.alert(
          LL.TopupDetails.upgradeRequiredTitle(),
          LL.TransferScreen.upgradeForBank(),
          [
            {
              text: LL.TopupDetails.continue(),
              onPress: () => navigation.navigate("AccountType"),
            },
            { text: LL.common.cancel(), style: "cancel" },
          ],
        )
      } else if (type === "cashout") {
        navigation.navigate("CashoutDetails", { type: "local" })
      } else if (type === "bankTransfer") {
        navigation.navigate("BankTransfer", {
          amount: 0,
          wallet: "USD",
          paymentType: "bankTransfer",
        })
      } else {
        navigation.navigate("TopupDetails", { paymentType: type })
      }
    },
    [LL, currentLevel, navigation],
  )

  // Plaid Link + server-side public_token exchange (ENG-524); the linked
  // account arrives asynchronously via Bridge's webhook, so refetch on link.
  // BRIDGE_PLAID_NOT_AVAILABLE falls back to the manual bank-details form.
  const { linkBankAccount } = usePlaidLink({
    onLinked: refetchExternalAccounts,
    onManualEntry: () => navigation.navigate("BridgeAddExternalAccount"),
  })

  const checkBridgeKyc = useCallback(
    async (type: "topup" | "settle") => {
      if (!bridgeEnabled) return
      if (
        !kycStatusData ||
        (type === "settle" &&
          kycStatusData.bridgeKycStatus === "approved" &&
          !externalAccountsData)
      ) {
        Alert.alert(LL.common.error(), LL.BridgeKyc.genericError())
        return
      }

      if (isKycInReview(kycStatusData.bridgeKycStatus)) {
        Alert.alert(LL.BridgeKyc.pendingTitle(), LL.BridgeKyc.pendingBody())
      } else if (kycStatusData.bridgeKycStatus === "approved") {
        if (type === "topup") {
          navigation.navigate("TopupDetails", { paymentType: "bridge" })
        } else if (
          externalAccountsData?.bridgeExternalAccounts &&
          externalAccountsData.bridgeExternalAccounts.length > 0
        ) {
          navigation.navigate("CashoutDetails", { type: "bridge" })
        } else {
          await linkBankAccount()
        }
      } else {
        setBridgeKycModalVisible(true)
      }
    },
    [LL, bridgeEnabled, externalAccountsData, kycStatusData, linkBankAccount, navigation],
  )

  const kycRejected = isKycRejected(kycStatusData?.bridgeKycStatus)

  const topupOptions: TransferMethod[] = []
  const cashoutOptions: TransferMethod[] = []
  if (topupEnabled) {
    topupOptions.push(
      {
        id: "card",
        icon: "contactlessCard",
        title: LL.TopUpScreen.debitCreditCard(),
        onPress: () => checkAccountLevel("card"),
      },
      {
        id: "local-topup",
        icon: "bank",
        title: LL.TopUpScreen.bankTransfer(),
        onPress: () => checkAccountLevel("bankTransfer"),
      },
    )
  }
  if (cashoutEnabled) {
    cashoutOptions.push({
      id: "local-cashout",
      icon: "bank",
      title: LL.TransferScreen.jmdBankAccount(),
      onPress: () => checkAccountLevel("cashout"),
    })
  }
  if (bridgeEnabled) {
    const note = isKycInReview(kycStatusData?.bridgeKycStatus)
      ? LL.BridgeKyc.pendingTitle()
      : kycRejected
      ? LL.BridgeKyc.rejectedRow()
      : undefined
    topupOptions.push({
      id: "bridge-topup",
      icon: "globe",
      title: LL.TransferScreen.internationalBankTransfer(),
      note,
      onPress: () => checkBridgeKyc("topup"),
    })
    cashoutOptions.push({
      id: "bridge-cashout",
      icon: "globe",
      title: LL.TransferScreen.internationalBankAccount(),
      note,
      onPress: () => checkBridgeKyc("settle"),
    })
  }

  const getBridgeKycLink = async (data: {
    fullName: string
    email: string
    kycType: string
  }) => {
    toggleActivityIndicator(true)
    try {
      const res = await initiateBridgeKyc({
        variables: {
          input: {
            // eslint-disable-next-line camelcase
            full_name: data.fullName,
            email: data.email,
            type: data.kycType,
          },
        },
      })
      toggleActivityIndicator(false)
      const errors = res.data?.bridgeInitiateKyc?.errors
      if (errors && errors.length > 0) {
        Alert.alert(LL.common.error(), errors[0].message)
        return
      }
      const kycLink = res.data?.bridgeInitiateKyc?.kycLink
      if (kycLink?.tosLink && kycLink?.kycLink) {
        navigation.navigate("BridgeKycWebView", {
          tosLink: kycLink.tosLink,
          kycLink: kycLink.kycLink,
        })
      }
    } catch (err) {
      toggleActivityIndicator(false)
      Alert.alert(LL.common.error(), LL.BridgeKyc.genericError())
    }
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text accessibilityRole="header" type="h02" bold style={styles.title}>
          {LL.HomeScreen.topUpCashOut()}
        </Text>
        <TransferMethods title={LL.TransferScreen.topUp()} options={topupOptions} />
        <TransferMethods title={LL.TransferScreen.settle()} options={cashoutOptions} />
        {!topupOptions.length &&
          !cashoutOptions.length &&
          (loading ? (
            <ActivityIndicator color={guide.color.textMuted} />
          ) : (
            <Text style={styles.empty}>{LL.TransferScreen.noMethods()}</Text>
          ))}
      </ScrollView>
      <BridgeKycModal
        visible={bridgeKycModalVisible}
        rejected={kycRejected}
        onClose={() => setBridgeKycModalVisible(false)}
        onSubmit={(data) => {
          setBridgeKycModalVisible(false)
          getBridgeKycLink(data)
        }}
      />
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)
  return {
    container: {
      flexGrow: 1,
      padding: sg.space.page,
      gap: sg.space.page,
    },
    title: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },
    empty: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
    },
  }
})

export default TopupCashout
