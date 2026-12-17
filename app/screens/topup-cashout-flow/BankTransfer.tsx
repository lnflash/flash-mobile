import React from "react"
import { ActivityIndicator, Linking, View, TouchableOpacity } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { SgIcon, Surface } from "@app/components/style-guide"
import CashoutCard from "@app/components/topup-cashout-flow/CashoutCard"

// config
import { CONTACT_EMAIL_ADDRESS } from "@app/config"
import { useWhatsAppSupportAvailable } from "@app/hooks/use-whatsapp-support-available"
import { openWhatsAppAction } from "@app/components/contact-modal/contact-modal.logic"

// gql
import { useBridgeVirtualAccountQuery } from "@app/graphql/generated"

type Props = StackScreenProps<RootStackParamList, "BankTransfer">

const BankTransfer: React.FC<Props> = ({ navigation, route }) => {
  const styles = useStyles()
  const guide = useStyleGuide()
  const { bottom } = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const whatsAppAvailable = useWhatsAppSupportAvailable()
  const supportLabel = whatsAppAvailable
    ? LL.BankTransfer.chatOnWhatsapp()
    : LL.support.email()
  const backHomeButtonStyle = React.useMemo(
    () => [styles.backHomeButton, { marginBottom: bottom + 20 }],
    [bottom, styles.backHomeButton],
  )

  const { amount, paymentType } = route.params
  const { data, loading, refetch } = useBridgeVirtualAccountQuery({
    skip: paymentType !== "bridge",
  })
  const account = data?.bridgeVirtualAccount
  const ready = Boolean(
    !account?.pending && account?.accountNumber && account?.routingNumber,
  )
  if (paymentType === "bridge") {
    return (
      <Screen preset="scroll" style={styles.container}>
        <Text type="h02" bold accessibilityRole="header" style={styles.title}>
          {LL.TransferScreen.internationalBankTransfer()}
        </Text>
        {loading && !ready ? (
          <ActivityIndicator color={guide.color.textMuted} />
        ) : ready && account ? (
          <>
            <Surface
              look={guide.list.surface}
              style={styles.details}
              contentStyle={styles.detailsContent}
            >
              <CashoutCard
                title={LL.TopupDetails.amount()}
                detail={`US$${amount.toFixed(2)}`}
              />
              {account.bankName && (
                <CashoutCard
                  title={LL.BankTransfer.bankName()}
                  detail={account.bankName}
                />
              )}
              <CashoutCard
                title={LL.BankTransfer.accountNumber()}
                detail={account.accountNumber ?? ""}
              />
              <CashoutCard
                title={LL.BankTransfer.routingNumber()}
                detail={account.routingNumber ?? ""}
              />
            </Surface>
            <Text type="p3" style={styles.achNote}>
              {LL.BankTransfer.achMinimumNotice()}
            </Text>
          </>
        ) : (
          <>
            <Text accessibilityRole="alert" style={styles.messageText}>
              {account?.pending
                ? account.message || LL.BankAccountsScreen.receivingNotReady()
                : LL.BankTransfer.detailsUnavailable()}
            </Text>
            <PrimaryBtn
              type="outline"
              label={LL.common.tryAgain()}
              onPress={() => {
                refetch().catch(() => undefined)
              }}
            />
          </>
        )}
        <PrimaryBtn
          label={LL.BankTransfer.backHome()}
          onPress={() => navigation.reset({ index: 0, routes: [{ name: "Primary" }] })}
          btnStyle={backHomeButtonStyle}
        />
      </Screen>
    )
  }

  return (
    <Screen preset="scroll" style={styles.container}>
      <Text type="h02" bold style={styles.title}>
        {LL.TopUpScreen.bankTransfer()}
      </Text>
      <View style={styles.messageContainer}>
        <Text type="p1" style={styles.messageText}>
          {LL.BankTransfer.localSupport()}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={supportLabel}
          style={styles.whatsappButton}
          onPress={() =>
            whatsAppAvailable
              ? openWhatsAppAction("", LL)
              : Linking.openURL(`mailto:${CONTACT_EMAIL_ADDRESS}`)
          }
          activeOpacity={0.86}
        >
          <Surface look={guide.list.surface} contentStyle={styles.whatsappContent}>
            <View style={styles.whatsappIcon}>
              <SgIcon name="chat" size={guide.size.icon.header} look={guide.row.glyph} />
            </View>
            <View style={styles.whatsappCopy}>
              <Text style={styles.whatsappButtonText}>{supportLabel}</Text>
            </View>
            <SgIcon name="chevron" size={guide.size.icon.seeAll} look={guide.row.glyph} />
          </Surface>
        </TouchableOpacity>
      </View>
      <PrimaryBtn
        label={LL.BankTransfer.backHome()}
        onPress={() => navigation.reset({ index: 0, routes: [{ name: "Primary" }] })}
        btnStyle={backHomeButtonStyle}
      />
    </Screen>
  )
}

export default BankTransfer

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)
  return {
    container: {
      flexGrow: 1,
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.sm,
    },
    title: {
      marginBottom: sg.space.page,
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },
    achNote: {
      marginBottom: sg.space.xl,
      color: sg.color.textMuted,
    },
    messageContainer: {
      gap: sg.space.lg,
    },
    messageText: {
      marginBottom: sg.space.xl,
      color: sg.color.text,
    },
    whatsappButton: {
      alignSelf: "stretch",
    },
    whatsappContent: {
      alignItems: "center",
      flexDirection: "row",
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.md,
    },
    whatsappIcon: {
      alignItems: "center",
      backgroundColor: sg.row.avatarFill,
      borderRadius: sg.size.rowAvatar / 2,
      height: sg.size.rowAvatar,
      justifyContent: "center",
      marginRight: sg.space.lg,
      width: sg.size.rowAvatar,
    },
    whatsappCopy: {
      flex: 1,
    },
    whatsappButtonText: {
      color: sg.color.text,
      fontSize: sg.type.label.size,
      fontFamily: sg.font.semibold,
    },
    details: {
      marginBottom: sg.space.xl,
    },
    detailsContent: {
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.xs,
    },
    backHomeButton: {
      marginTop: sg.space.page,
    },
  }
})
