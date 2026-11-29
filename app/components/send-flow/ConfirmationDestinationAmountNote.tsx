import React from "react"
import { Text, View } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { AmountInput } from "@app/components/amount-input"
import { PaymentDestinationDisplay } from "@app/components/payment-destination-display"

// types
import {
  cashDebitForFixedSats,
  PaymentDetail,
} from "@app/screens/send-bitcoin-screen/payment-details"
import { WalletCurrency } from "@app/graphql/generated"
import { MoneyAmount } from "@app/types/amounts"

type Props = {
  paymentDetail: PaymentDetail<WalletCurrency>
  invoiceAmount?: MoneyAmount<WalletCurrency>
}

const ConfirmationDestinationAmountNote: React.FC<Props> = ({
  paymentDetail,
  invoiceAmount,
}) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const labelStyle = {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.rowTitle.size,
  }

  const {
    destination,
    paymentType,
    sendingWalletDescriptor,
    memo: note,
    unitOfAccountAmount,
    convertMoneyAmount,
    isSendingMax,
  } = paymentDetail

  return (
    <Surface
      look={sg.list.surface}
      style={{ marginBottom: sg.space.xl }}
      contentStyle={{ padding: sg.space.xl, gap: sg.space.xl }}
    >
      <View style={{ gap: sg.space.sm }}>
        <Text style={labelStyle}>{LL.SendBitcoinScreen.amount()}</Text>
        <AmountInput
          unitOfAccountAmount={
            (sendingWalletDescriptor.currency === "USD" ||
              sendingWalletDescriptor.currency === "USDT") &&
            invoiceAmount
              ? invoiceAmount
              : unitOfAccountAmount
          }
          canSetAmount={false}
          isSendingMax={isSendingMax}
          convertMoneyAmount={convertMoneyAmount}
          walletCurrency={sendingWalletDescriptor.currency}
          cashDebitAmount={cashDebitForFixedSats(paymentDetail)}
        />
      </View>
      {(paymentType === "intraledger" ||
        paymentType === "lnurl" ||
        paymentType === "onchain") && (
        <View style={{ gap: sg.space.xs }}>
          <Text style={labelStyle}>{LL.SendBitcoinScreen.destination()}</Text>
          <PaymentDestinationDisplay
            destination={destination}
            paymentType={paymentType}
          />
        </View>
      )}
      {note ? (
        <View style={{ gap: sg.space.xs }}>
          <Text style={labelStyle}>{LL.SendBitcoinScreen.note()}</Text>
          <Text
            style={{
              color: sg.color.text,
              fontFamily: sg.font.regular,
              fontSize: sg.type.label.size,
            }}
          >
            {note}
          </Text>
        </View>
      ) : null}
    </Surface>
  )
}

export default ConfirmationDestinationAmountNote
