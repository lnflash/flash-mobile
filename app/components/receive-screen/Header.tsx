import React, { useEffect } from "react"
import { TouchableOpacity } from "react-native"
import nfcManager from "react-native-nfc-manager"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useNavigation } from "@react-navigation/native"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// types
import { Invoice } from "@app/screens/receive-bitcoin-screen/payment/index.types"

// store
import { usePersistentStateContext } from "@app/store/persistent-state"

// assets
import NfcSignal from "@app/assets/icons/nfc-signal.svg"

type Props = {
  request: any
  setDisplayReceiveNfc: (val: boolean) => void
}

const Header: React.FC<Props> = ({ request, setDisplayReceiveNfc }) => {
  const navigation = useNavigation()
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { persistentState } = usePersistentStateContext()

  useEffect(() => {
    switch (request?.type) {
      case Invoice.OnChain:
        navigation.setOptions({ title: LL.ReceiveScreen.receiveViaOnchain() })
        break
      case Invoice.Lightning:
        navigation.setOptions({ title: LL.ReceiveScreen.receiveViaInvoice() })
        break
      case Invoice.PayCode:
        navigation.setOptions({ title: LL.ReceiveScreen.receiveViaPaycode() })
    }
  }, [request?.type])

  useEffect(() => {
    ;(async () => {
      if (
        request?.type === "Lightning" &&
        request?.state === "Created" &&
        (await nfcManager.isSupported())
      ) {
        navigation.setOptions({
          headerRight: renderHeaderRight,
        })
      } else {
        navigation.setOptions({ headerRight: () => <></> })
      }
    })()
  }, [colors, sg, navigation, request?.state, request?.type])

  const renderHeaderRight = () => (
    <TouchableOpacity
      style={styles.nfcIcon}
      onPress={() => setDisplayReceiveNfc(true)}
      accessibilityRole="button"
      accessibilityLabel={LL.ReceiveScreen.nfc()}
    >
      <Text style={styles.nfcText} numberOfLines={1} adjustsFontSizeToFit>
        {LL.ReceiveScreen.nfc()}
      </Text>
      <NfcSignal
        color={sg.color.text}
        width={sg.size.icon.header}
        height={sg.size.icon.header}
      />
    </TouchableOpacity>
  )

  return null
}

export default Header

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  nfcIcon: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: sg.size.headerButton,
    borderRadius: sg.size.headerButton / 2,
    backgroundColor: sg.switchTrack.fill,
    marginRight: sg.space.sm,
    paddingHorizontal: sg.space.md,
    gap: sg.space.xs,
  },
  nfcText: {
    color: sg.color.text,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
  },
}))
