import React, { useEffect, useState } from "react"
import { StackNavigationProp } from "@react-navigation/stack"
import { Alert, useWindowDimensions, View } from "react-native"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { Text, makeStyles } from "@rneui/themed"
import * as Keychain from "react-native-keychain"
import QRCode from "react-native-qrcode-svg"
import { base64encode } from "byte-base64"
import Modal from "react-native-modal"

// components
import { SettingsButton } from "../../button"
import { GaloyIconButton } from "@app/components/atomic/galoy-icon-button"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useSettingsScreenQuery } from "@app/graphql/generated"
import { useFocusEffect, useNavigation } from "@react-navigation/native"

// utils
import { KEYCHAIN_MNEMONIC_KEY } from "@app/utils/breez-sdk"
import KeyStoreWrapper from "@app/utils/storage/secureStorage"
import { PinScreenPurpose } from "@app/utils/enum"
import { getSigner } from "@app/nostr/signer"

// assets
import Logo from "@app/assets/logo/blink-logo-icon.png"

export const SignInQRCode = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { width } = useWindowDimensions()

  const [modalVisible, setModalVisible] = useState(false)
  const [QRCodeValue, setQRCodeValue] = useState<string>()
  const [isPinEnabled, setIsPinEnabled] = useState(false)

  const { data, loading } = useSettingsScreenQuery()

  useEffect(() => {
    createQRCodeString()
  }, [data?.me?.phone])

  useFocusEffect(() => {
    getIsPinEnabled()
  })

  const createQRCodeString = async () => {
    const obj = {
      phone: data?.me?.phone,
      mnemonicKey: "",
      nsec: "",
    }

    const mnemonicKey = await Keychain.getInternetCredentials(KEYCHAIN_MNEMONIC_KEY)
    if (mnemonicKey) {
      obj.mnemonicKey = mnemonicKey.password
    }

    try {
      const signer = await getSigner()
      if (signer.getSecretKeyNsec) {
        obj.nsec = await signer.getSecretKeyNsec()
      }
    } catch {
      // no nostr key
    }

    setQRCodeValue(base64encode(JSON.stringify(obj)))
  }

  const getIsPinEnabled = async () => {
    setIsPinEnabled(await KeyStoreWrapper.getIsPinEnabled())
  }

  const onOpenModal = () => {
    if (!data?.me?.phone) {
      Alert.alert(
        "Add your phone number",
        "Make sure you've added your phone number to access the login QR code.",
      )
    } else {
      if (isPinEnabled) {
        navigation.navigate("pin", {
          screenPurpose: PinScreenPurpose.CheckPin,
          callback: () => setModalVisible(true),
        })
      } else {
        Alert.alert(
          "Enable PIN Code",
          "Please enable a PIN code as an extra security layer to display the login QR code.",
          [
            {
              text: LL.common.ok(),
              onPress: () =>
                navigation.navigate("pin", {
                  screenPurpose: PinScreenPurpose.SetPin,
                  callback: () => setModalVisible(true),
                }),
            },
          ],
        )
      }
    }
  }

  const AccountDeletionModal = (
    <Modal
      isVisible={modalVisible}
      onBackdropPress={() => setModalVisible(false)}
      backdropOpacity={0.8}
      backdropColor={sg.sheet.scrim}
      avoidKeyboard={true}
    >
      <Surface look={sg.list.surface} style={styles.view} contentStyle={styles.content}>
        <View style={styles.actionButtons}>
          <Text style={styles.title}>Scan the QR code</Text>
          <GaloyIconButton
            name="close"
            onPress={() => setModalVisible(false)}
            size={"medium"}
          />
        </View>
        <View style={styles.qrField}>
          <QRCode
            size={width / 1.5}
            value={QRCodeValue}
            logoBackgroundColor="white"
            logo={Logo}
            logoSize={60}
            logoBorderRadius={10}
          />
        </View>
        <View style={styles.instructions}>
          <Text style={styles.instruction}>1. Open the Flash app</Text>
          <Text style={styles.instruction}>2. Go to Login</Text>
          <Text style={styles.instruction}>3. Press Sign In with QR code</Text>
          <Text style={styles.instruction}>
            4. Make sure you sign in to the account from your device
          </Text>
        </View>
      </Surface>
    </Modal>
  )

  return (
    <>
      <Surface look={sg.list.surface}>
        <SettingsButton
          loading={loading}
          title={"Show QR for Login"}
          variant="warning"
          onPress={onOpenModal}
        />
      </Surface>
      {AccountDeletionModal}
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    view: {
      marginHorizontal: sg.space.page,
    },
    content: {
      padding: sg.space.page,
      gap: sg.space.xl,
    },
    title: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
      fontSize: sg.type.button.size,
    },
    qrField: {
      alignSelf: "center",
      // The QR itself is drawn black on an invariant white field in both modes.
      backgroundColor: "#FFFFFF",
      padding: sg.space.xl,
      borderRadius: sg.space.lg,
    },
    instructions: {
      gap: sg.space.xs,
    },
    instruction: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },
    actionButtons: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
  }
})
