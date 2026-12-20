import React, { useEffect, useState } from "react"
import Clipboard from "@react-native-clipboard/clipboard"
import { makeStyles } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// hooks
import { useNavigation } from "@react-navigation/native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useReceiveBitcoin } from "./use-receive-bitcoin"
import { useAppSelector } from "@app/store/redux"
import { useAppConfig } from "@app/hooks"
import { usePersistentStateContext } from "@app/store/persistent-state"

// breez
import { SdkEvent, SdkEvent_Tags } from "@breeztech/breez-sdk-spark-react-native"
import { addEventListener, removeEventListener } from "@app/utils/breez-sdk"

// components
import { Screen } from "@app/components/screen"
import { QRView } from "./qr-view"
import { SetLightningAddressModal } from "@app/components/set-lightning-address-modal"
import { withMyLnUpdateSub } from "./my-ln-updates-sub"
import { ModalNfc } from "@app/components/modal-nfc"
import { SUCCESS_RETURN_MS } from "@app/components/success-animation/config"
import {
  AmountNote,
  Header,
  InvoiceInfo,
  OnChainCharge,
  WalletReceiveTypeTabs,
} from "@app/components/receive-screen"

// gql
import { WalletCurrency, useWalletsQuery } from "@app/graphql/generated"

// types
import { Invoice, PaymentRequestState } from "./payment/index.types"
import {
  FollowOnChainReceive,
  onChainReceiveAddress,
} from "@app/live-status/follow-onchain-receive"

const ReceiveScreen = () => {
  const navigation = useNavigation()
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const { userData } = useAppSelector((state) => state.user)
  const { data, loading, error } = useWalletsQuery()
  const request = useReceiveBitcoin()

  const { persistentState } = usePersistentStateContext()
  const [displayReceiveNfc, setDisplayReceiveNfc] = useState(false)
  const [updatedPaymentState, setUpdatedPaymentState] = React.useState<string>()
  const [lnurlp, setLnurlp] = useState<string>()
  const [breezListenerId, setBreezListenerId] = useState<string>()

  const lnAddressHostname = appConfig.galoyInstance.lnAddressHostname
  const wallets: any = data?.me?.defaultAccount.wallets
  const usdWallet = wallets?.find(
    (el: any) =>
      el.walletCurrency === WalletCurrency.Usdt ||
      el.walletCurrency === WalletCurrency.Usd,
  )

  useEffect(() => {
    if (
      request?.state === PaymentRequestState.Paid ||
      updatedPaymentState === PaymentRequestState.Paid
    ) {
      const id = setTimeout(() => {
        if (navigation.isFocused()) navigation.goBack()
      }, SUCCESS_RETURN_MS)
      return () => clearTimeout(id)
    }
  }, [request?.state, updatedPaymentState, navigation])

  useEffect(() => {
    if (persistentState.isAdvanceMode && !breezListenerId) addBreezEventListener()
    return removeBreezEventListener
  }, [persistentState.isAdvanceMode, breezListenerId])

  useEffect(() => {
    if (
      request &&
      request.type === "PayCode" &&
      (request.receivingWalletDescriptor.currency === "USD" ||
        request.receivingWalletDescriptor.currency === "USDT") &&
      Boolean(usdWallet?.lnurlp) &&
      Boolean(userData.username)
    ) {
      setLnurlp(usdWallet?.lnurlp)
    } else {
      setLnurlp(undefined)
    }
  }, [request, usdWallet?.lnurlp])

  const addBreezEventListener = async () => {
    const listenerId = await addEventListener((e: SdkEvent) => {
      if (
        e.tag === SdkEvent_Tags.PaymentPending ||
        e.tag === SdkEvent_Tags.PaymentSucceeded
      ) {
        setUpdatedPaymentState(PaymentRequestState.Paid)
      }
    })
    setBreezListenerId(listenerId)
  }

  const removeBreezEventListener = () => {
    if (breezListenerId) {
      removeEventListener(breezListenerId)
    }
  }

  const handleCopy = () => {
    if (request) {
      if (request.type === "PayCode") {
        Clipboard.setString(`${request.username}@${lnAddressHostname}`)
      } else {
        if (request.copyToClipboard) {
          request.copyToClipboard()
        }
      }
    }
  }

  if (request) {
    return (
      <>
        <Header request={request} setDisplayReceiveNfc={setDisplayReceiveNfc} />
        <Screen
          preset="scroll"
          keyboardOffset="navigationHeader"
          keyboardShouldPersistTaps="handled"
          backgroundColor={sg.color.page}
          style={styles.screenStyle}
        >
          <InvoiceInfo request={request} lnurlp={lnurlp} handleCopy={handleCopy} />
          <QRView
            type={request.info?.data?.invoiceType || Invoice.OnChain}
            getFullUri={!!lnurlp ? lnurlp : request.info?.data?.getFullUriFn}
            loading={!!lnurlp ? loading : request.state === PaymentRequestState.Loading}
            completed={
              updatedPaymentState === PaymentRequestState.Paid ||
              request.state === PaymentRequestState.Paid
            }
            err={
              request.state === PaymentRequestState.Error || (!!lnurlp && error)
                ? LL.ReceiveScreen.error()
                : ""
            }
            expired={request.state === PaymentRequestState.Expired}
            regenerateInvoiceFn={request.regenerateInvoice}
            copyToClipboard={handleCopy}
            isPayCode={request.type === Invoice.PayCode}
            canUsePayCode={!!lnurlp || request.canUsePaycode}
            toggleIsSetLightningAddressModalVisible={
              request.toggleIsSetLightningAddressModalVisible
            }
          />
          <WalletReceiveTypeTabs request={request} />
          <AmountNote request={request} />
          <OnChainCharge request={request} />
          <FollowOnChainReceive
            key={onChainReceiveAddress(request.info?.data) ?? "none"}
            address={onChainReceiveAddress(request.info?.data)}
            currency={request.receivingWalletDescriptor.currency}
            settlementAmount={request.settlementAmount}
          />
          <SetLightningAddressModal
            isVisible={request.isSetLightningAddressModalVisible}
            toggleModal={request.toggleIsSetLightningAddressModalVisible}
          />
          <ModalNfc
            isActive={displayReceiveNfc}
            setIsActive={setDisplayReceiveNfc}
            settlementAmount={request.settlementAmount}
            receiveViaNFC={request.receiveViaNFC}
            onPaid={() => setUpdatedPaymentState(PaymentRequestState.Paid)}
            note={request.memo}
          />
        </Screen>
      </>
    )
  } else {
    return null
  }
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  screenStyle: {
    flexGrow: 1,
    paddingHorizontal: sg.space.page,
    paddingTop: 0,
    paddingBottom: sg.space.xxl,
    rowGap: sg.space.lg,
    backgroundColor: sg.color.page,
  },
}))

export default withMyLnUpdateSub(ReceiveScreen)
