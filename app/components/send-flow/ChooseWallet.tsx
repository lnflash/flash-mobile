import React, { useState } from "react"
import { TouchableWithoutFeedback, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import ReactNativeModal from "react-native-modal"

// hooks
import { useBreez } from "@app/hooks"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { usePersistentStateContext } from "@app/store/persistent-state"

// assets
import { BitcoinCoin, CashCoin } from "@app/components/style-guide/coins"

// types
import {
  DisplayCurrency,
  toBtcMoneyAmount,
  toSpendableBalance,
  toUsdMoneyAmount,
} from "@app/types/amounts"
import { PaymentDetail } from "@app/screens/send-bitcoin-screen/payment-details"
import { Wallet, WalletCurrency } from "@app/graphql/generated"
import { testProps } from "../../utils/testProps"

type Props = {
  usdWallet: any
  wallets: any[]
  paymentDetail: PaymentDetail<WalletCurrency>
  setPaymentDetail: (val: PaymentDetail<WalletCurrency>) => void
}

const ChooseWallet: React.FC<Props> = ({
  usdWallet,
  wallets,
  paymentDetail,
  setPaymentDetail,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()
  const { persistentState } = usePersistentStateContext()

  const [isModalVisible, setIsModalVisible] = useState(false)

  const { formatDisplayAndWalletAmount } = useDisplayCurrency()
  const { sendingWalletDescriptor, convertMoneyAmount } = paymentDetail

  // Display-only balances — floor to whole spendable minor units (#690)
  const btcBalanceMoneyAmount = toSpendableBalance(toBtcMoneyAmount(btcWallet?.balance))
  const usdBalanceMoneyAmount = toSpendableBalance(toUsdMoneyAmount(usdWallet?.balance))

  const btcWalletText = formatDisplayAndWalletAmount({
    displayAmount: convertMoneyAmount(btcBalanceMoneyAmount, DisplayCurrency),
    walletAmount: btcBalanceMoneyAmount,
  })
  const usdWalletText = formatDisplayAndWalletAmount({
    displayAmount: convertMoneyAmount(usdBalanceMoneyAmount, DisplayCurrency),
    walletAmount: usdBalanceMoneyAmount,
  })

  const toggleModal = () => {
    if (persistentState.isAdvanceMode) setIsModalVisible(!isModalVisible)
  }

  const chooseWallet = (wallet: Pick<Wallet, "id" | "walletCurrency">) => {
    let updatedPaymentDetail = paymentDetail.setSendingWalletDescriptor({
      id: wallet.id,
      currency: wallet.walletCurrency,
    })

    // switch back to the display currency
    if (updatedPaymentDetail.canSetAmount) {
      const displayAmount = updatedPaymentDetail.convertMoneyAmount(
        paymentDetail.unitOfAccountAmount,
        DisplayCurrency,
      )
      updatedPaymentDetail = updatedPaymentDetail.setAmount(displayAmount)
    }

    setPaymentDetail(updatedPaymentDetail)
    toggleModal()
  }

  if (persistentState.isAdvanceMode && btcWallet) {
    wallets = [...wallets, btcWallet]
  }

  const CurrencyIcon =
    sendingWalletDescriptor.currency === WalletCurrency.Btc ? BitcoinCoin : CashCoin
  return (
    <View style={styles.fieldContainer}>
      <Text style={styles.fieldTitleText}>{LL.common.from()}</Text>
      <TouchableWithoutFeedback onPress={toggleModal} accessible={false}>
        <View>
          <Surface look={sg.list.surface} contentStyle={styles.fieldBackground}>
            <View style={styles.walletSelectorTypeContainer}>
              <CurrencyIcon size={sg.size.rowAvatar} />
            </View>
            <View style={styles.walletSelectorInfoContainer}>
              <View style={styles.walletSelectorTypeTextContainer}>
                {sendingWalletDescriptor.currency === WalletCurrency.Btc ? (
                  <>
                    <Text style={styles.walletCurrencyText}>
                      {LL.common.btcAccount()}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.walletCurrencyText}>
                      {LL.common.usdAccount()}
                    </Text>
                  </>
                )}
              </View>
              <View style={styles.walletSelectorBalanceContainer}>
                <Text
                  style={styles.balanceText}
                  {...testProps(`${sendingWalletDescriptor.currency} Wallet Balance`)}
                >
                  {sendingWalletDescriptor.currency === WalletCurrency.Btc
                    ? btcWalletText
                    : usdWalletText}
                </Text>
              </View>
              <View />
            </View>

            {persistentState.isAdvanceMode && (
              <View style={styles.pickWalletIcon}>
                <SgIcon look={sg.row.glyph} name="chevron" size={sg.size.icon.header} />
              </View>
            )}
          </Surface>
        </View>
      </TouchableWithoutFeedback>

      <ReactNativeModal
        style={styles.modal}
        animationIn="fadeInDown"
        animationOut="fadeOutUp"
        isVisible={isModalVisible}
        onBackButtonPress={toggleModal}
        onBackdropPress={toggleModal}
      >
        <View>
          {wallets.map((wallet) => {
            const CurrencyIcon =
              wallet.walletCurrency === WalletCurrency.Btc ? BitcoinCoin : CashCoin
            return (
              <TouchableWithoutFeedback
                key={wallet.id}
                onPress={() => {
                  chooseWallet(wallet)
                }}
              >
                <View>
                  <Surface
                    look={sg.list.surface}
                    style={styles.walletContainer}
                    contentStyle={styles.fieldBackground}
                  >
                    <View style={styles.walletSelectorTypeContainer}>
                      <CurrencyIcon size={sg.size.rowAvatar} />
                    </View>
                    <View style={styles.walletSelectorInfoContainer}>
                      <View style={styles.walletSelectorTypeTextContainer}>
                        {wallet.walletCurrency === WalletCurrency.Btc ? (
                          <Text
                            style={styles.walletCurrencyText}
                          >{`${LL.common.btcAccount()}`}</Text>
                        ) : (
                          <Text
                            style={styles.walletCurrencyText}
                          >{`${LL.common.usdAccount()}`}</Text>
                        )}
                      </View>
                      <View style={styles.walletSelectorBalanceContainer}>
                        {wallet.walletCurrency === WalletCurrency.Btc ? (
                          <Text style={styles.balanceText}>{btcWalletText}</Text>
                        ) : (
                          <Text style={styles.balanceText}>{usdWalletText}</Text>
                        )}
                      </View>
                      <View />
                    </View>
                  </Surface>
                </View>
              </TouchableWithoutFeedback>
            )
          })}
        </View>
      </ReactNativeModal>
    </View>
  )
}

export default ChooseWallet

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  fieldBackground: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: sg.size.rowHeight,
    paddingHorizontal: sg.space.md,
    paddingVertical: sg.space.sm,
    gap: sg.space.md,
  },
  walletContainer: {
    marginBottom: sg.space.md,
  },
  walletSelectorTypeContainer: {},
  balanceText: {
    fontFamily: sg.font.regular,
    fontSize: sg.type.caption.size,
    color: sg.color.textMuted,
    fontVariant: ["tabular-nums" as const],
  },
  walletSelectorInfoContainer: {
    flex: 1,
    flexDirection: "column",
  },
  walletCurrencyText: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.label.size,
    color: sg.color.text,
  },
  walletSelectorTypeTextContainer: {
    marginBottom: sg.space.xs,
  },
  walletSelectorBalanceContainer: {
    flexDirection: "row",
  },
  fieldTitleText: {
    fontFamily: sg.font.medium,
    fontSize: sg.type.rowTitle.size,
    color: sg.color.textMuted,
    marginBottom: sg.space.xs,
  },
  fieldContainer: {
    marginBottom: sg.space.lg,
  },
  modal: {
    marginBottom: "90%",
  },
  pickWalletIcon: {
    marginRight: sg.space.xs,
  },
}))
