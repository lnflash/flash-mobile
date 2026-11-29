import React, { useCallback, useMemo, useState } from "react"
import { Alert, RefreshControl, ScrollView, TouchableOpacity, View } from "react-native"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { Icon, Text, makeStyles } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useFocusEffect } from "@react-navigation/native"

// components
import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import {
  BridgeKycModal,
  type TransferOption,
  TransferOptionModal,
} from "@app/components/topup-cashout-flow"

// assets
import ArrowDown from "@app/assets/icons/arrow-down-to-bracket.svg"
import ArrowUp from "@app/assets/icons/arrow-up-from-bracket.svg"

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
    refetch: refetchFlags,
  } = useTransferFlags()

  const [topupModalVisible, setTopupModalVisible] = useState(false)
  const [settleModalVisible, setSettleModalVisible] = useState(false)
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
      refetchFlags()
      if (!bridgeEnabled) return
      refetchKycStatus()
      refetchExternalAccounts()
    }, [bridgeEnabled, refetchFlags, refetchKycStatus, refetchExternalAccounts]),
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await refetchFlags()
    if (!bridgeEnabled) {
      setRefreshing(false)
      return
    }
    await refetchKycStatus()
    await refetchExternalAccounts()
    setRefreshing(false)
  }, [bridgeEnabled, refetchFlags, refetchKycStatus, refetchExternalAccounts])

  const checkAccountLevel = useCallback(
    (type: "card" | "bankTransfer" | "cashout") => {
      if (type === "card") {
        navigation.navigate("TopupDetails", { paymentType: type })
      } else if (currentLevel === AccountLevel.One) {
        Alert.alert(
          "Account upgrade required",
          "You should upgrade your account to use this feature",
          [
            { text: "Continue", onPress: () => navigation.navigate("AccountType") },
            { text: "Cancel", style: "cancel" },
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
    [currentLevel, navigation],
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

      if (kycStatusData?.bridgeKycStatus === "pending") {
        Alert.alert(
          "KYC Pending",
          "Your KYC status is pending. Please wait for approval.",
        )
      } else if (kycStatusData?.bridgeKycStatus === "approved") {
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
    [
      bridgeEnabled,
      externalAccountsData?.bridgeExternalAccounts,
      kycStatusData?.bridgeKycStatus,
      linkBankAccount,
      navigation,
    ],
  )

  const topupOptions: TransferOption[] = useMemo(() => {
    const options: TransferOption[] = []

    if (topupEnabled) {
      options.push(
        {
          icon: "card",
          title: LL.TopUpScreen.debitCreditCard(),
          description: LL.TopUpScreen.debitCreditCardDesc(),
          onPress: () => {
            setTopupModalVisible(false)
            checkAccountLevel("card")
          },
        },
        {
          icon: "business",
          title: LL.TopUpScreen.bankTransfer(),
          description: LL.TopUpScreen.bankTransferDesc(),
          onPress: () => {
            setTopupModalVisible(false)
            checkAccountLevel("bankTransfer")
          },
        },
      )
    }

    if (bridgeEnabled) {
      options.push({
        icon: "globe",
        title: LL.TransferScreen.internationalBankTransfer(),
        description: LL.TransferScreen.internationalBankTransferDesc(),
        pending: kycStatusData?.bridgeKycStatus === "pending",
        onPress: () => {
          setTopupModalVisible(false)
          checkBridgeKyc("topup")
        },
      })
    }

    return options
  }, [
    LL,
    bridgeEnabled,
    checkAccountLevel,
    checkBridgeKyc,
    kycStatusData?.bridgeKycStatus,
    topupEnabled,
  ])

  const settleOptions: TransferOption[] = useMemo(() => {
    const options: TransferOption[] = []

    if (cashoutEnabled) {
      options.push({
        icon: "business",
        title: LL.TransferScreen.jmdBankAccount(),
        description: LL.TransferScreen.jmdBankAccountDesc(),
        onPress: () => {
          setSettleModalVisible(false)
          checkAccountLevel("cashout")
        },
      })
    }

    if (bridgeEnabled) {
      options.push({
        icon: "globe",
        title: LL.TransferScreen.internationalBankAccount(),
        description: LL.TransferScreen.internationalBankAccountDesc(),
        pending: kycStatusData?.bridgeKycStatus === "pending",
        onPress: () => {
          setSettleModalVisible(false)
          checkBridgeKyc("settle")
        },
      })
    }

    return options
  }, [
    LL,
    bridgeEnabled,
    cashoutEnabled,
    checkAccountLevel,
    checkBridgeKyc,
    kycStatusData?.bridgeKycStatus,
  ])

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
        Alert.alert("Error", errors[0].message)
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
      Alert.alert("Error", "Something went wrong. Please try again.")
    }
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text type="h02" bold style={styles.title}>
          {LL.TransferScreen.title()}
        </Text>
        {topupOptions.length > 0 && (
          <TouchableOpacity style={styles.btn} onPress={() => setTopupModalVisible(true)}>
            <Surface look={guide.list.surface} contentStyle={styles.btnContent}>
              <View style={styles.btnBadge}>
                <ArrowDown color={guide.row.glyph.color} width={28} height={28} />
              </View>
              <View style={styles.btnTextWrapper}>
                <Text type="p1" style={styles.btnTitle}>
                  {LL.TransferScreen.topUp()}
                </Text>
                <Text type="p3" style={styles.btnDesc}>
                  {LL.TransferScreen.topUpDesc()}
                </Text>
              </View>
              <Icon
                type="ionicon"
                name={"chevron-forward"}
                size={guide.size.icon.seeAll}
                color={guide.color.textMuted}
              />
            </Surface>
          </TouchableOpacity>
        )}
        {settleOptions.length > 0 && (
          <TouchableOpacity
            style={styles.btn}
            onPress={() => setSettleModalVisible(true)}
          >
            <Surface look={guide.list.surface} contentStyle={styles.btnContent}>
              <View style={styles.btnBadge}>
                <ArrowUp color={guide.row.glyph.color} width={28} height={28} />
              </View>
              <View style={styles.btnTextWrapper}>
                <Text type="p1" style={styles.btnTitle}>
                  {" "}
                  {LL.TransferScreen.settle()}
                </Text>
                <Text type="p3" style={styles.btnDesc}>
                  {LL.TransferScreen.settleDesc()}
                </Text>
              </View>
              <Icon
                type="ionicon"
                name={"chevron-forward"}
                size={guide.size.icon.seeAll}
                color={guide.color.textMuted}
              />
            </Surface>
          </TouchableOpacity>
        )}
      </ScrollView>

      <TransferOptionModal
        visible={topupModalVisible}
        title={LL.TransferScreen.selectTopUpMethod()}
        options={topupOptions}
        onClose={() => setTopupModalVisible(false)}
      />
      <TransferOptionModal
        visible={settleModalVisible}
        title={LL.TransferScreen.selectSettleMethod()}
        options={settleOptions}
        onClose={() => setSettleModalVisible(false)}
      />
      <BridgeKycModal
        visible={bridgeKycModalVisible}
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
      paddingHorizontal: sg.space.page,
    },
    title: {
      textAlign: "center",
      marginBottom: sg.space.page + sg.space.md,
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },
    btn: {
      marginBottom: sg.space.xl,
    },
    btnContent: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 100,
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.xl,
    },
    btnBadge: {
      width: sg.size.headerButton,
      height: sg.size.headerButton,
      borderRadius: sg.size.headerButton / 2,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: sg.row.avatarFill,
    },
    btnTextWrapper: {
      flex: 1,
      rowGap: sg.space.xs,
      marginHorizontal: sg.space.lg,
    },
    btnTitle: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },
    btnDesc: {
      color: sg.color.textMuted,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
    },
  }
})

export default TopupCashout
