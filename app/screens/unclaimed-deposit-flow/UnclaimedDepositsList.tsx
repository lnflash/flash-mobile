import React, { useCallback, useState } from "react"
import { StyleSheet, ActivityIndicator, FlatList } from "react-native"
import styled from "styled-components/native"
import { Text, useTheme } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useFocusEffect } from "@react-navigation/native"
import { useDisplayCurrency, usePriceConversion } from "@app/hooks"

// utils
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { DisplayCurrency, toBtcMoneyAmount } from "@app/types/amounts"
import { DepositInfo } from "@breeztech/breez-sdk-spark-react-native"
import { listUnclaimedDeposits } from "@app/utils/breez-sdk"

type Props = StackScreenProps<RootStackParamList, "UnclaimedDepositsList">

type RenderItemProps = {
  item: DepositInfo
  index: number
}

const UnclaimedDepositsList: React.FC<Props> = ({ navigation }) => {
  const { LL } = useI18nContext()
  const { colors } = useTheme().theme
  const sg = useStyleGuide()
  const { convertMoneyAmount } = usePriceConversion()
  const { formatDisplayAndWalletAmount } = useDisplayCurrency()

  const [loading, setLoading] = useState<boolean>(false)
  const [deposits, setDeposits] = useState<DepositInfo[]>([])

  if (!convertMoneyAmount) return null

  useFocusEffect(
    useCallback(() => {
      fetchUnclaimedDeposits()
    }, []),
  )

  const fetchUnclaimedDeposits = async () => {
    setLoading(true)
    try {
      const result = (await listUnclaimedDeposits()) || []
      setDeposits(result)
    } catch (error) {
      console.error("Failed to fetch unclaimed deposits:", error)
      setDeposits([])
    } finally {
      setLoading(false)
    }
  }

  const getDepositState = (item: DepositInfo) => {
    // 1. Already has a refund tx broadcast
    if (item.refundTxId) {
      return {
        statusText: LL.RefundFlow.broadcasting(),
        statusColor: colors.grey1,
        disabled: true,
        showPulse: true,
      }
    }

    // 2. No claim error — SDK will auto-claim
    if (!item.claimError) {
      return {
        statusText: LL.RefundFlow.autoClaiming(),
        statusColor: colors.grey1,
        disabled: true,
        showPulse: true,
      }
    }

    // 3. Fee exceeded — needs user approval
    if (item.claimError.tag === "MaxDepositClaimFeeExceeded") {
      return {
        statusText: LL.RefundFlow.approvalRequired(),
        statusColor: colors.warning,
        disabled: false,
        showPulse: false,
      }
    }

    // 4. Generic / MissingUtxo — claim failed
    return {
      statusText: LL.RefundFlow.claimFailed(),
      statusColor: colors.error,
      disabled: false,
      showPulse: false,
    }
  }

  const handlePress = (item: DepositInfo) => {
    if (!item.claimError || item.refundTxId) return
    // All deposits with a claimError go to details screen first
    navigation.navigate("UnclaimedDepositDetails", { deposit: item })
  }

  const renderItem = ({ item }: RenderItemProps) => {
    const formattedAmount = formatDisplayAndWalletAmount({
      displayAmount: convertMoneyAmount(
        toBtcMoneyAmount(Number(item.amountSats)),
        DisplayCurrency,
      ),
      walletAmount: toBtcMoneyAmount(Number(item.amountSats)),
    })

    const { statusText, statusColor, disabled, showPulse } = getDepositState(item)

    return (
      <Surface
        look={sg.list.surface}
        style={{ marginBottom: sg.space.sm }}
        contentStyle={{
          ...paymentLayout.directionRowAlignCenterJustifySpaceBetween,
          minHeight: sg.size.rowHeight,
          paddingHorizontal: sg.space.lg,
          paddingVertical: sg.space.md,
          gap: sg.space.md,
        }}
      >
        <ColumnWrapper style={[paymentLayout.flex1, { gap: sg.space.xs }]}>
          <Amount
            style={{
              ...paymentLayout.bottom0,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.label.size,
              color: sg.color.text,
            }}
          >
            {formattedAmount}
          </Amount>
          <StatusRow>
            {showPulse && <PulseIndicator color={statusColor} />}
            <StatusText
              color={statusColor}
              style={{
                fontFamily: sg.font.regular,
                fontSize: sg.type.caption.size,
                color: statusColor,
              }}
            >
              {statusText}
            </StatusText>
          </StatusRow>
        </ColumnWrapper>
        {!disabled && (
          <BtnWrapper
            onPress={() => handlePress(item)}
            accessibilityRole="button"
            style={{
              ...paymentLayout.justifyCenter,
              backgroundColor: sg.color.accent,
              minHeight: sg.size.headerButton,
              paddingHorizontal: sg.space.xl,
              borderRadius: sg.size.headerButton / 2,
            }}
          >
            <BtnText
              color={sg.color.accentText}
              style={{
                fontFamily: sg.font.medium,
                fontSize: sg.type.button.size,
                color: sg.color.accentText,
              }}
            >
              {LL.common.details()}
            </BtnText>
          </BtnWrapper>
        )}
      </Surface>
    )
  }

  const renderListEmptyComp = () => {
    return (
      <EmptyWrapper>
        <EmptyText
          style={{
            fontFamily: sg.font.medium,
            fontSize: sg.type.label.size,
            color: sg.color.textMuted,
          }}
        >
          {LL.RefundFlow.noRefundables()}
        </EmptyText>
      </EmptyWrapper>
    )
  }

  if (loading) {
    return (
      <LoadingWrapper>
        <ActivityIndicator color={sg.color.accent} size={"large"} />
      </LoadingWrapper>
    )
  } else {
    return (
      <FlatList
        data={deposits}
        renderItem={renderItem}
        ListEmptyComponent={renderListEmptyComp()}
        style={{ backgroundColor: sg.color.page }}
        contentContainerStyle={{
          ...paymentLayout.grow1,
          paddingHorizontal: sg.space.page,
          paddingVertical: sg.space.lg,
        }}
      />
    )
  }
}
export default UnclaimedDepositsList

const LoadingWrapper = styled.View`
  flex: 1;
  align-items: center;
  justify-content: center;
`

const ColumnWrapper = styled.View``

const Amount = styled(Text)`
  font-size: 15px;
  margin-bottom: 5px;
`

const StatusRow = styled.View`
  flex-direction: row;
  align-items: center;
`

const PulseIndicator = styled.View<{ color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 4px;
  background-color: ${({ color }) => color};
  margin-right: 6px;
  opacity: 0.7;
`

const StatusText = styled(Text)`
  font-size: 15px;
`
const BtnWrapper = styled.TouchableOpacity`
  background-color: #60aa55;
  border-radius: 10px;
  padding-vertical: 5px;
  padding-horizontal: 15px;
`

const BtnText = styled(Text)`
  font-size: 16px;
`

const EmptyWrapper = styled.View`
  flex: 1;
  align-items: center;
  justify-content: center;
`

const EmptyText = styled(Text)`
  font-size: 20px;
`

const paymentLayout = StyleSheet.create({
  directionRowAlignCenterJustifySpaceBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bottom0: { marginBottom: 0 },
  justifyCenter: { justifyContent: "center" },
  grow1: { flexGrow: 1 },
  flex1: { flex: 1 },
})
