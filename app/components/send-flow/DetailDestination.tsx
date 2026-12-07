import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// types
import { WalletCurrency } from "@app/graphql/generated"
import { PaymentDetail } from "@app/screens/send-bitcoin-screen/payment-details"

type Props = {
  flashUserAddress?: string
  paymentDetail: PaymentDetail<WalletCurrency>
}

const DetailDestination: React.FC<Props> = ({ flashUserAddress, paymentDetail }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  if (
    paymentDetail.paymentType === "intraledger" ||
    (paymentDetail.paymentType === "lnurl" && !!paymentDetail.lnurlParams.identifier)
  ) {
    return (
      <View style={styles.fieldContainer}>
        <Text style={styles.fieldTitleText}>{LL.common.to()}</Text>

        <Surface look={sg.list.surface} contentStyle={styles.fieldBackground}>
          <View style={styles.walletSelectorInfoContainer}>
            <Text style={styles.destinationText}>
              {flashUserAddress?.split("@")[0] === paymentDetail.destination
                ? flashUserAddress
                : paymentDetail.destination}
            </Text>
          </View>
        </Surface>
      </View>
    )
  } else {
    return null
  }
}

export default DetailDestination

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  fieldBackground: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: sg.size.rowHeight,
    paddingHorizontal: sg.space.lg,
    paddingVertical: sg.space.md,
  },
  walletSelectorInfoContainer: {
    flex: 1,
    flexDirection: "column",
  },
  destinationText: {
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    color: sg.color.text,
  },
  fieldTitleText: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.caption.size,
    color: sg.color.textMuted,
    marginBottom: sg.space.xs,
  },
  fieldContainer: {
    marginBottom: sg.space.lg,
  },
}))
