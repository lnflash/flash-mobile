import React from "react"
import { TouchableOpacity, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { useNavigation } from "@react-navigation/native"
import type { StackNavigationProp } from "@react-navigation/stack"
import type { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { ReceiveMethodIcon } from "./receive-method-icon"
import WalletBottomSheet from "./WalletBottomSheet"
import ReceiveTypeBottomSheet from "./ReceiveTypeBottomSheet"

// store
import { usePersistentStateContext } from "@app/store/persistent-state"
import { useI18nContext } from "@app/i18n/i18n-react"

// types
import {
  InvoiceType,
  PaymentRequestState,
} from "@app/screens/receive-bitcoin-screen/payment/index.types"
import { WalletCurrency } from "@app/graphql/generated"

import type { useReceiveBitcoin } from "@app/screens/receive-bitcoin-screen/use-receive-bitcoin"

type Props = {
  request: NonNullable<ReturnType<typeof useReceiveBitcoin>>
}

const WalletReceiveTypeTabs: React.FC<Props> = ({ request }) => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const authed = useIsAuthed()
  const openUsdt = () => navigation.navigate("receiveUsdt")
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { persistentState } = usePersistentStateContext()

  const onChangeWallet = (id: WalletCurrency) => {
    if (id === "BTC" && request.type === "PayCode") {
      request.setType("Lightning")
    }
    request.setReceivingWallet(id)
  }

  const onChangeReceiveType = (id: InvoiceType) => {
    request.setType(id)
  }

  if (persistentState.isAdvanceMode) {
    return (
      <View style={styles.wrapper}>
        <WalletBottomSheet
          currency={request.receivingWalletDescriptor.currency}
          disabled={request.state === PaymentRequestState.Loading}
          onChange={onChangeWallet}
        />
        <View style={{ width: sg.space.md }} />
        <ReceiveTypeBottomSheet
          currency={request.receivingWalletDescriptor.currency}
          type={request.type}
          disabled={request.state === PaymentRequestState.Loading}
          onChange={onChangeReceiveType}
          onUsdt={authed ? openUsdt : undefined}
        />
      </View>
    )
  }
  return (
    <View style={styles.wrapper}>
      <TouchableOpacity
        style={[styles.btn, request.type === "Lightning" ? styles.btnActive : {}]}
        onPress={() => onChangeReceiveType("Lightning")}
        accessibilityRole="tab"
        accessibilityState={{ selected: request.type === "Lightning" }}
      >
        <ReceiveMethodIcon method="Lightning" size={26} />
        <Text
          type="bl"
          style={[styles.label, request.type === "Lightning" ? styles.labelActive : {}]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {LL.ReceiveScreen.lightning()}
        </Text>
      </TouchableOpacity>
      <View style={{ width: sg.space.sm }} />
      <TouchableOpacity
        style={[styles.btn, request.type === "OnChain" ? styles.btnActive : {}]}
        onPress={() => onChangeReceiveType("OnChain")}
        accessibilityRole="tab"
        accessibilityState={{ selected: request.type === "OnChain" }}
      >
        <ReceiveMethodIcon method="OnChain" size={26} />
        <Text
          type="bl"
          style={[styles.label, request.type === "OnChain" ? styles.labelActive : {}]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {LL.ReceiveScreen.onchain()}
        </Text>
      </TouchableOpacity>
      {authed && (
        <TouchableOpacity
          style={[styles.btn, { marginLeft: sg.space.sm }]}
          onPress={openUsdt}
          accessibilityLabel="Receive USDT"
          accessibilityRole="button"
        >
          <ReceiveMethodIcon method="USDT" size={26} />
          <Text type="bl" style={styles.label}>
            USDT
          </Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

export default WalletReceiveTypeTabs

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  wrapper: {
    flexDirection: "row",
    marginBottom: sg.space.lg,
  },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: sg.space.tight,
    minHeight: sg.size.headerButton,
    borderRadius: sg.size.headerButton / 2,
    borderWidth: 1,
    paddingHorizontal: sg.space.md,
    paddingVertical: sg.space.sm,
    flex: 1,
    minWidth: 0,
    backgroundColor: sg.switchTrack.fill,
    borderColor: sg.color.divider,
  },
  btnActive: {
    backgroundColor: sg.switchThumb.fill,
    borderColor: sg.color.accent,
  },
  label: {
    flexShrink: 1,
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
  },
  labelActive: {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
  },
}))
