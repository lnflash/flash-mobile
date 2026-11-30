import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "@app/components/style-guide/surface"

type Props = {
  setAmountToBalancePercentage: (val: number) => void
}

const CashoutPercentage: React.FC<Props> = ({ setAmountToBalancePercentage }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()

  return (
    <View>
      <Text
        style={{
          fontFamily: sg.font.semibold,
          fontSize: sg.type.rowTitle.size,
          color: sg.color.text,
        }}
      >
        {LL.Cashout.percentageToCashout()}
      </Text>
      <View
        style={{
          ...styles.row,
          gap: sg.space.sm,
          marginTop: sg.space.sm,
        }}
      >
        {[50, 100].map((pct) => (
          <Pressable
            key={pct}
            accessibilityRole="button"
            accessibilityLabel={`${pct}%`}
            onPress={() => setAmountToBalancePercentage(pct)}
            style={({ pressed }) => ({
              flex: 1,
              opacity: pressed ? sg.disabledOpacity : 1,
            })}
          >
            <Surface
              look={sg.secondaryButton.surface}
              contentStyle={{
                minHeight: sg.size.headerButton,
                ...styles.center,
                padding: sg.space.sm,
              }}
            >
              <Text
                style={{
                  fontFamily: sg.font.medium,
                  fontSize: sg.type.label.size,
                  color: sg.color.text,
                }}
              >
                {`${pct}%`}
              </Text>
            </Surface>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

export default CashoutPercentage

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap" },
  center: { alignItems: "center", justifyContent: "center" },
})
