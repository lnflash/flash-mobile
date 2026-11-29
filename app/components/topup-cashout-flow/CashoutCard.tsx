import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"

type Props = {
  title: string
  detail?: string | number
}

const CashoutCard: React.FC<Props> = ({ title, detail }) => {
  const styles = useStyles()

  return (
    <View>
      <Text type="bl" bold>
        {title}
      </Text>
      <WalletSection style={styles.card}>
        <Text type="bl">{detail}</Text>
      </WalletSection>
    </View>
  )
}

export default CashoutCard

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    card: {
      paddingHorizontal: g.space.page,
      flexDirection: "row",
      alignItems: "center",
      borderRadius: 10,
      marginTop: 5,
      marginBottom: 15,
      padding: 15,
      backgroundColor: colors.grey5,
    },
  }
})
