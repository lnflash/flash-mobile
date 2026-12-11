import * as React from "react"
import { makeStyles } from "@rneui/themed"
import { Modal, Platform } from "react-native"
import { SafeAreaInsetsContext, SafeAreaView } from "react-native-safe-area-context"

import { useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { AmountInputScreen, MaxAmountButton } from "../amount-input-screen"

// types
import { WalletCurrency } from "@app/graphql/generated"
import { ConvertMoneyAmount } from "@app/screens/send-bitcoin-screen/payment-details"
import { MoneyAmount, WalletOrDisplayCurrency } from "@app/types/amounts"

export type AmountInputModalProps = {
  moneyAmount?: MoneyAmount<WalletOrDisplayCurrency>
  walletCurrency: WalletCurrency
  /** The wallet whose balance the keypad's header shows; defaults to `walletCurrency`. */
  balanceWalletCurrency?: WalletCurrency
  convertMoneyAmount: ConvertMoneyAmount
  onSetAmount?: (moneyAmount: MoneyAmount<WalletOrDisplayCurrency>) => void
  maxAmount?: MoneyAmount<WalletOrDisplayCurrency>
  minAmount?: MoneyAmount<WalletOrDisplayCurrency>
  maxAmountButton?: MaxAmountButton
  isOpen: boolean
  close: () => void
}

export const AmountInputModal: React.FC<AmountInputModalProps> = ({
  moneyAmount,
  walletCurrency,
  balanceWalletCurrency,
  onSetAmount,
  maxAmount,
  minAmount,
  maxAmountButton,
  convertMoneyAmount,
  isOpen,
  close,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  // Read the context, not useSafeAreaInsets, which throws without a provider.
  const top = React.useContext(SafeAreaInsetsContext)?.top ?? 0

  // iOS: the native SafeAreaView inside a core Modal measures no top inset
  // (seen on an iPhone 13 Pro Max, iOS 26, 0.9.3), so the balance pill and
  // the close button drew under the status bar and the close button could
  // not be tapped. The app-level inset is the window's, and this full-screen
  // modal covers the same window, so pad the top edge from it instead.
  // Android is left as it was: RN's dialog root already fits the system bars.
  const isIos = Platform.OS === "ios"

  // Android's back key, and its back gesture (enableOnBackInvokedCallback is
  // off), reach a core Modal only as onRequestClose: without it, back does
  // nothing while the keypad is up.
  return (
    <Modal
      visible={isOpen}
      onRequestClose={close}
      style={styles.modal}
      animationType="slide"
    >
      <SafeAreaView
        testID="amount-input-modal-content"
        edges={isIos ? ["left", "right", "bottom"] : undefined}
        style={[styles.amountInputScreenContainer, isIos && { paddingTop: top }]}
      >
        <AmountInputScreen
          initialAmount={moneyAmount}
          convertMoneyAmount={convertMoneyAmount}
          walletCurrency={walletCurrency}
          balanceWalletCurrency={balanceWalletCurrency}
          setAmount={onSetAmount}
          maxAmount={maxAmount}
          minAmount={minAmount}
          maxAmountButton={maxAmountButton}
          goBack={close}
        />
      </SafeAreaView>
    </Modal>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  amountInputScreenContainer: {
    flex: 1,
    backgroundColor: sg.color.page,
  },
  modal: {
    margin: 0,
  },
}))
