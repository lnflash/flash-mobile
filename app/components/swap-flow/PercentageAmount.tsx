import React from "react"
import { TouchableOpacity, View } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { makeStyles, Text } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// types
import { WalletCurrency } from "@app/graphql/generated"

type Props = {
  fromWalletCurrency: WalletCurrency
  setAmountToBalancePercentage: (val: number) => void
}

const PercentageAmount: React.FC<Props> = ({
  fromWalletCurrency,
  setAmountToBalancePercentage,
}) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  return (
    <View style={styles.fieldContainer}>
      <View style={styles.percentageLabelContainer}>
        <Text style={styles.percentageFieldLabel}>
          {LL.TransferScreen.percentageToConvert()}
        </Text>
      </View>
      <View style={styles.percentageContainer}>
        <View style={styles.percentageFieldContainer}>
          <TouchableOpacity
            style={styles.percentageField}
            onPress={() => setAmountToBalancePercentage(25)}
          >
            <Text style={styles.percentageText}>25%</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.percentageField}
            onPress={() => setAmountToBalancePercentage(50)}
          >
            <Text style={styles.percentageText}>50%</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.percentageField}
            onPress={() => setAmountToBalancePercentage(75)}
          >
            <Text style={styles.percentageText}>75%</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.percentageField}
            onPress={() =>
              setAmountToBalancePercentage(fromWalletCurrency === "BTC" ? 90 : 99)
            }
          >
            <Text style={styles.percentageText}>
              {fromWalletCurrency === "BTC" ? "90%" : "100%"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  )
}

export default PercentageAmount

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  fieldContainer: {
    gap: sg.space.sm,
  },
  percentageFieldLabel: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.caption.size,
    color: sg.color.textMuted,
    paddingHorizontal: sg.space.xs,
  },
  percentageText: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.label.size,
    color: sg.color.text,
  },
  percentageFieldContainer: {
    flexDirection: "row",
    flex: 1,
    gap: sg.space.sm,
  },
  percentageField: {
    backgroundColor: sg.switchTrack.fill,
    borderRadius: sg.switchTrack.radius,
    flex: 1,
    minHeight: sg.size.headerButton,
    paddingHorizontal: sg.space.sm,
    justifyContent: "center",
    alignItems: "center",
  },
  percentageLabelContainer: {
    flex: 1,
  },
  percentageContainer: {
    flexDirection: "row",
  },
}))
