import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// types
import { Invoice } from "@app/screens/receive-bitcoin-screen/payment/index.types"

type Props = {
  request: any
}

const OnChainCharge: React.FC<Props> = ({ request }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()

  if (
    (request.receivingWalletDescriptor.currency === "USD" ||
      request.receivingWalletDescriptor.currency === "USDT") &&
    request.feesInformation?.deposit.minBankFee &&
    request.feesInformation?.deposit.minBankFeeThreshold &&
    request.type === Invoice.OnChain
  ) {
    return (
      <View style={styles.onchainCharges}>
        <Text type="p4" style={styles.text}>
          {LL.ReceiveScreen.fees({
            minBankFee: request.feesInformation?.deposit.minBankFee,
            minBankFeeThreshold: request.feesInformation?.deposit.minBankFeeThreshold,
          })}
        </Text>
      </View>
    )
  } else {
    return null
  }
}

export default OnChainCharge

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  onchainCharges: {
    marginTop: sg.space.md,
    paddingHorizontal: sg.space.md,
    alignItems: "center",
  },
  text: {
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.caption.size,
    textAlign: "center",
  },
}))
