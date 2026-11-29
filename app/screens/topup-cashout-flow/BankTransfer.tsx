import React from "react"
import { View, Linking, TouchableOpacity } from "react-native"
import { Icon, makeStyles, Text } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { Surface } from "@app/components/style-guide"

// config
import { WHATSAPP_SUPPORT_URL } from "@app/config"

// gql
import { useBridgeVirtualAccountQuery } from "@app/graphql/generated"

type Props = StackScreenProps<RootStackParamList, "BankTransfer">

const BankTransfer: React.FC<Props> = ({ navigation, route }) => {
  const styles = useStyles()
  const guide = useStyleGuide()
  const { bottom } = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const backHomeButtonStyle = React.useMemo(
    () => [styles.backHomeButton, { marginBottom: bottom + 20 }],
    [bottom, styles.backHomeButton],
  )

  const { data } = useBridgeVirtualAccountQuery()

  const { amount, paymentType } = route.params
  const fee = amount * 0.02

  if (paymentType === "bridge") {
    return (
      <Screen preset="scroll" style={styles.container}>
        <Text type="h02" bold style={styles.title}>
          {LL.BankTransfer.virtualBankTransfer()}
        </Text>
        <Text type="p1" style={styles.desc}>
          {LL.BankTransfer.desc1({ amount: amount + fee })}
        </Text>
        <Text type="p3" style={styles.achNote}>
          {LL.BankTransfer.achMinimumNotice()}
        </Text>
        <Surface
          look={guide.list.surface}
          style={styles.details}
          contentStyle={styles.detailsContent}
        >
          <View style={styles.fieldContainer}>
            <Text type="bl" style={styles.fieldLabel}>
              {LL.BankTransfer.bankName()}
            </Text>
            <Text type="p1" bold style={styles.fieldValue}>
              {data?.bridgeVirtualAccount?.bankName}
            </Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.fieldContainer}>
            <Text type="bl" style={styles.fieldLabel}>
              {LL.BankTransfer.accountNumber()}
            </Text>
            <Text type="p1" bold style={[styles.fieldValue, styles.digits]}>
              {data?.bridgeVirtualAccount?.accountNumber}
            </Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.fieldContainer}>
            <Text type="bl" style={styles.fieldLabel}>
              {LL.BankTransfer.routingNumber()}
            </Text>
            <Text type="p1" bold style={[styles.fieldValue, styles.digits]}>
              {data?.bridgeVirtualAccount?.routingNumber}
            </Text>
          </View>
        </Surface>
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
        Bank Transfer
      </Text>
      <View style={styles.messageContainer}>
        <Text type="p1" style={styles.messageText}>
          Contact Support for Banking Information to Top up
        </Text>
        <TouchableOpacity
          style={styles.whatsappButton}
          onPress={() => Linking.openURL(WHATSAPP_SUPPORT_URL)}
          activeOpacity={0.86}
        >
          <Surface look={guide.list.surface} contentStyle={styles.whatsappContent}>
            <View style={styles.whatsappIcon}>
              <Icon
                type="ionicon"
                name="logo-whatsapp"
                size={22}
                color={guide.row.glyph.color}
              />
            </View>
            <View style={styles.whatsappCopy}>
              <Text style={styles.whatsappButtonText}>Chat on WhatsApp</Text>
              <Text style={styles.whatsappButtonSubtext}>
                Flash support will send the details
              </Text>
            </View>
            <Icon
              type="ionicon"
              name="chevron-forward"
              size={18}
              color={guide.color.textMuted}
            />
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
      flex: 1,
      paddingHorizontal: sg.space.page,
    },
    title: {
      textAlign: "center",
      marginBottom: sg.space.page + sg.space.md,
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },
    // The amount to send sits in this sentence, so it reads at label size.
    desc: {
      marginBottom: sg.space.xl,
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      fontVariant: ["tabular-nums" as const],
    },
    achNote: {
      marginBottom: sg.space.xl,
      color: sg.color.textMuted,
    },
    messageContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 40,
    },
    messageText: {
      textAlign: "center",
      marginBottom: sg.space.page + sg.space.xs,
      color: sg.color.text,
    },
    whatsappButton: {
      alignSelf: "stretch",
    },
    whatsappContent: {
      alignItems: "center",
      flexDirection: "row",
      minHeight: 58,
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
    whatsappButtonSubtext: {
      color: sg.color.textMuted,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      marginTop: 2,
    },
    details: {
      marginBottom: sg.space.xl,
    },
    detailsContent: {
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.xs,
    },
    fieldContainer: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      columnGap: sg.space.lg,
      minHeight: sg.size.rowHeight,
      paddingVertical: sg.space.lg,
    },
    fieldLabel: {
      color: sg.color.textMuted,
    },
    // Destination details are the point of this screen: full weight, and free
    // to wrap rather than run off a narrow phone.
    fieldValue: {
      flexShrink: 1,
      textAlign: "right",
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },
    digits: {
      fontVariant: ["tabular-nums" as const],
    },
    divider: {
      height: 1,
      backgroundColor: sg.color.divider,
    },
    backHomeButton: {
      marginTop: sg.space.page,
    },
  }
})
