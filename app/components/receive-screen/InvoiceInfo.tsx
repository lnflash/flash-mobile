import React from "react"
import moment from "moment"
import { Share, TouchableOpacity, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import ShareIcon from "@app/assets/icons/share-new.svg"

// types
import {
  Invoice,
  PaymentRequestState,
} from "@app/screens/receive-bitcoin-screen/payment/index.types"

// utils
import { testProps } from "../../utils/testProps"

type Props = {
  request: any
  lnurlp?: string
  handleCopy: () => void
}

const InvoiceInfo: React.FC<Props> = ({ request, lnurlp, handleCopy }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  const handleShare = async () => {
    if (!!lnurlp) {
      const result = await Share.share({ message: lnurlp })
    } else {
      if (request.share) {
        request.share()
      }
    }
  }

  if (request.state !== PaymentRequestState.Loading) {
    return (
      <View style={styles.wrapper}>
        {request.info?.data?.invoiceType === Invoice.Lightning && (
          <Text style={styles.invoiceDetails}>
            {request.state === PaymentRequestState.Expired
              ? LL.ReceiveScreen.invoiceHasExpired()
              : `Valid for ${moment(request.info.data.expiresAt).fromNow(true)}`}
          </Text>
        )}
        {request.readablePaymentRequest && (
          <Surface look={sg.list.surface} contentStyle={styles.extraDetails}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={request.readablePaymentRequest}
              onPress={handleCopy}
              style={styles.copyArea}
            >
              <Text
                style={styles.paymentRequest}
                numberOfLines={1}
                adjustsFontSizeToFit
                {...testProps("readable-payment-request")}
              >
                {request.readablePaymentRequest}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleShare}
              accessibilityLabel={LL.common.share()}
              style={styles.shareInvoice}
              accessibilityRole="button"
            >
              <ShareIcon
                color={sg.color.text}
                width={sg.size.icon.header}
                height={sg.size.icon.header}
              />
            </TouchableOpacity>
          </Surface>
        )}
      </View>
    )
  } else {
    return null
  }
}

export default InvoiceInfo

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  wrapper: {
    marginBottom: sg.space.page,
    gap: sg.space.sm,
  },
  invoiceDetails: {
    textAlign: "center",
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.caption.size,
  },
  extraDetails: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: sg.size.rowHeight,
    paddingHorizontal: sg.space.lg,
    gap: sg.space.md,
  },
  copyArea: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    minHeight: sg.size.headerButton,
  },
  paymentRequest: {
    color: sg.color.text,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    textAlign: "center",
  },
  shareInvoice: {
    width: sg.size.headerButton,
    height: sg.size.headerButton,
    alignItems: "center",
    justifyContent: "center",
  },
}))
