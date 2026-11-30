import React from "react"
import moment from "moment"
import styled from "styled-components/native"
import { Text, useTheme } from "@rneui/themed"
import { useHideBalanceQuery, WalletCurrency } from "@app/graphql/generated"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { PaymentType, PaymentStatus } from "@breeztech/breez-sdk-spark-react-native"
import { StyleSheet, View } from "react-native"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { useI18nContext } from "@app/i18n/i18n-react"

// components
import HideableArea from "../hideable-area/hideable-area"

// hooks
import { useNavigation } from "@react-navigation/native"
import { useDisplayCurrency, usePriceConversion } from "@app/hooks"

// assets
import Icon from "react-native-vector-icons/Ionicons"

// utils
import { toBtcMoneyAmount, toWalletAmount } from "@app/types/amounts"
import { displayCurrencyCode } from "@app/utils/currency-display"

// types
import {
  UnifiedTransaction,
  isBreezTransaction,
  isIbexTransaction,
  getTransactionTimestamp,
  getTransactionMemo,
  getFlashCounterpartyUsername,
} from "@app/types/transactions"

type Props = {
  tx: UnifiedTransaction
}

const label = {
  RECEIVE: "Received",
  SEND: "Sent",
}

const TxItemComponent: React.FC<Props> = ({ tx }) => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { LL } = useI18nContext()
  const { colors } = useTheme().theme
  const sg = useStyleGuide()
  const titleStyle = {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.rowTitle.size,
    color: sg.color.text,
  }
  const captionStyle = {
    fontFamily: sg.font.regular,
    fontSize: sg.type.caption.size,
    color: sg.color.textMuted,
  }

  const { formatMoneyAmount, moneyAmountToDisplayCurrencyString } = useDisplayCurrency()
  const { convertMoneyAmount } = usePriceConversion()

  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()

  // Extract common fields based on transaction source
  const isReceive = isBreezTransaction(tx)
    ? tx.payment.paymentType === PaymentType.Receive
    : tx.transaction.direction === "RECEIVE"

  const direction = isReceive ? "RECEIVE" : "SEND"

  const isPending = isBreezTransaction(tx)
    ? tx.payment.status === PaymentStatus.Pending
    : tx.transaction.status === "PENDING"

  const memo = getTransactionMemo(tx)

  const timestamp = getTransactionTimestamp(tx)

  // Calculate display amounts
  let primaryAmount = null
  let secondaryAmount = null
  let feeAmount = null

  if (isBreezTransaction(tx)) {
    // Breez transaction - always BTC
    const moneyAmount = toBtcMoneyAmount(Number(tx.payment.amount))
    primaryAmount = moneyAmountToDisplayCurrencyString({
      moneyAmount,
      isApproximate: true,
    })
    secondaryAmount = formatMoneyAmount({ moneyAmount })
  } else {
    const moneyAmount = toWalletAmount({
      amount: Math.abs(tx.transaction.settlementAmount),
      currency: tx.transaction.settlementCurrency,
    })
    primaryAmount = moneyAmountToDisplayCurrencyString({
      moneyAmount,
      isApproximate: true,
    })

    if (tx.transaction.settlementCurrency === WalletCurrency.Usd && convertMoneyAmount) {
      secondaryAmount = formatMoneyAmount({
        moneyAmount: convertMoneyAmount(moneyAmount, "BTC"),
      })
    } else {
      secondaryAmount = formatMoneyAmount({ moneyAmount })
    }

    if (!isReceive && tx.transaction.settlementFee > 0) {
      feeAmount = formatMoneyAmount({
        moneyAmount: toWalletAmount({
          amount: tx.transaction.settlementFee,
          currency: tx.transaction.settlementCurrency,
        }),
      })
    }
  }

  const username = isIbexTransaction(tx)
    ? getFlashCounterpartyUsername(tx.transaction)
    : undefined
  const flashTitle = username
    ? isReceive
      ? LL.HomeScreen.receivedFrom({ username })
      : LL.HomeScreen.sentTo({ username })
    : undefined

  const currencyLabel = isBreezTransaction(tx)
    ? "BTC"
    : displayCurrencyCode(tx.transaction.settlementCurrency)

  const onPress = () => {
    if (isIbexTransaction(tx)) {
      navigation.navigate("transactionDetail", { tx: tx.transaction })
    } else {
      navigation.navigate("breezTransactionDetail", { payment: tx.payment })
    }
  }

  return (
    <Wrapper
      accessibilityRole="button"
      onPress={onPress}
      activeOpacity={0.5}
      style={{ minHeight: sg.size.rowHeight, paddingVertical: sg.space.md }}
    >
      <View
        style={{
          ...paymentLayout.alignCenterJustifyCenter,
          width: sg.size.rowAvatar,
          height: sg.size.rowAvatar,
          borderRadius: sg.size.rowAvatar / 2,
          backgroundColor: sg.row.avatarFill,
          marginRight: sg.space.md,
        }}
      >
        <SgIcon
          look={sg.row.glyph}
          name={isReceive ? "receive" : "send"}
          size={sg.size.icon.header}
        />
      </View>
      <ColumnWrapper>
        <RowWrapper>
          <Text style={titleStyle}>{flashTitle ?? `${label[direction]} ${currencyLabel}`}</Text>
          {isPending && (
            <Text style={[captionStyle, { color: colors._orange }]}>{`  (Pending)`}</Text>
          )}
        </RowWrapper>
        {memo && (
          <MetadataRowWrapper>
            <Icon name="document-text" size={14} color={sg.color.textMuted} />
            <Text
              style={[
                captionStyle,
                { ...paymentLayout.shrink1, marginLeft: sg.space.xs },
              ]}
              numberOfLines={1}
            >
              {memo}
            </Text>
          </MetadataRowWrapper>
        )}
        {feeAmount && (
          <MetadataRowWrapper>
            <Text style={captionStyle}>{`Fee ${feeAmount}`}</Text>
          </MetadataRowWrapper>
        )}
        <Text style={captionStyle}>{moment(moment.unix(timestamp)).fromNow()}</Text>
      </ColumnWrapper>
      <HideableArea isContentVisible={hideBalance}>
        <AmountColumnWrapper>
          <Text
            style={[
              titleStyle,
              {
                fontSize: sg.type.label.size,
                color: isReceive ? sg.color.accent : sg.color.text,
              },
            ]}
          >
            {primaryAmount}
          </Text>
          <Text style={[captionStyle, { marginTop: sg.space.xs }]}>
            {secondaryAmount}
          </Text>
        </AmountColumnWrapper>
      </HideableArea>
    </Wrapper>
  )
}

export const TxItem = React.memo(TxItemComponent)

const Wrapper = styled.TouchableOpacity`
  flex-direction: row;
  align-items: center;
`

const ColumnWrapper = styled.View`
  flex: 1;
`

const RowWrapper = styled.View`
  flex-direction: row;
  align-items: center;
`

const MetadataRowWrapper = styled(RowWrapper)`
  margin-vertical: 2px;
`

const AmountColumnWrapper = styled(ColumnWrapper)`
  align-items: flex-end;
`

const paymentLayout = StyleSheet.create({
  alignCenterJustifyCenter: { alignItems: "center", justifyContent: "center" },
  shrink1: { flexShrink: 1 },
})
