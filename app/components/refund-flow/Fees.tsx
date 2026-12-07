import React from "react"
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  ViewStyle,
} from "react-native"

import { Surface } from "@app/components/style-guide/surface"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

type FeeType = "fast" | "medium" | "slow"

type Props = {
  wrapperStyle?: ViewStyle
  selectedFeeType?: FeeType
  onSelectFee: (type: FeeType) => void
  feeLabels?: Partial<Record<FeeType, string>>
  disabledFeeTypes?: readonly FeeType[]
}

const FEE_TYPES: readonly FeeType[] = ["fast", "medium", "slow"]

const Fees: React.FC<Props> = ({
  wrapperStyle,
  selectedFeeType,
  onSelectFee,
  feeLabels,
  disabledFeeTypes,
}) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const { fontScale } = useWindowDimensions()
  const stackValues = fontScale >= 1.4
  const names: Record<FeeType, string> = {
    fast: LL.RefundFlow.fast(),
    medium: LL.RefundFlow.medium(),
    slow: LL.RefundFlow.slow(),
  }

  return (
    <View style={[{ marginVertical: sg.space.lg, gap: sg.space.sm }, wrapperStyle]}>
      <Text
        accessibilityRole="header"
        style={{
          color: sg.color.text,
          fontFamily: sg.font.semibold,
          fontSize: sg.type.label.size,
        }}
      >
        {LL.RefundFlow.recommendedFees()}
      </Text>
      <Surface look={sg.list.surface} contentStyle={{ paddingHorizontal: sg.space.xl }}>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={LL.RefundFlow.recommendedFees()}
        >
          {FEE_TYPES.map((feeType, index) => {
            const checked = selectedFeeType === feeType
            const disabled = disabledFeeTypes?.includes(feeType) ?? false
            const fee = feeLabels?.[feeType]
            return (
              <Pressable
                key={feeType}
                accessibilityRole="radio"
                accessibilityState={{ checked, disabled }}
                accessibilityLabel={fee ? `${names[feeType]}, ${fee}` : names[feeType]}
                disabled={disabled}
                onPress={() => onSelectFee(feeType)}
                style={({ pressed }) => [
                  styles.row,
                  {
                    gap: sg.space.lg,
                    minHeight: sg.size.rowHeight,
                    paddingVertical: sg.space.md,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: sg.color.divider,
                    opacity: pressed ? sg.idleCoinOpacity : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.radio,
                    {
                      width: sg.size.icon.row,
                      height: sg.size.icon.row,
                      borderRadius: sg.size.icon.row,
                      borderColor: checked ? sg.color.accent : sg.color.textMuted,
                    },
                  ]}
                >
                  {checked && (
                    <View
                      style={{
                        width: sg.space.md,
                        height: sg.space.md,
                        borderRadius: sg.space.md,
                        backgroundColor: sg.color.accent,
                      }}
                    />
                  )}
                </View>
                <View
                  style={[
                    styles.values,
                    stackValues ? styles.stacked : styles.inline,
                    { gap: stackValues ? sg.space.xs : sg.space.md },
                  ]}
                >
                  <Text
                    style={{
                      ...paymentLayout.shrink1,
                      color: disabled ? sg.color.textMuted : sg.color.text,
                      fontFamily: checked ? sg.font.bold : sg.font.medium,
                      fontSize: sg.type.label.size,
                    }}
                  >
                    {names[feeType]}
                  </Text>
                  {fee && (
                    <Text
                      style={{
                        ...paymentLayout.shrink1,
                        ...(stackValues
                          ? paymentLayout.textLeft
                          : paymentLayout.textRight),
                        color: disabled ? sg.color.textMuted : sg.color.text,
                        fontFamily: sg.font.medium,
                        fontSize: sg.type.label.size,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {fee}
                    </Text>
                  )}
                </View>
              </Pressable>
            )
          })}
        </View>
      </Surface>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  radio: { borderWidth: 1, alignItems: "center", justifyContent: "center" },
  values: { flex: 1 },
  inline: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  stacked: { alignItems: "flex-start" },
})

export default Fees

const paymentLayout = StyleSheet.create({
  shrink1: { flexShrink: 1 },
  textLeft: { textAlign: "left" },
  textRight: { textAlign: "right" },
})
