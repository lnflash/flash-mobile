import React, { useEffect, useState } from "react"
import { StackNavigationProp } from "@react-navigation/stack"
import { ActivityIndicator, Alert, useWindowDimensions, View } from "react-native"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { Text, makeStyles } from "@rneui/themed"
import QRCode from "react-native-qrcode-svg"
import Modal from "react-native-modal"

// components
import { SettingsButton } from "../../button"
import { GaloyIconButton } from "@app/components/atomic/galoy-icon-button"
import { PrimaryBtn } from "@app/components/buttons"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useSettingsScreenQuery } from "@app/graphql/generated"
import { useFocusEffect, useNavigation } from "@react-navigation/native"

// utils
import KeyStoreWrapper from "@app/utils/storage/secureStorage"
import { PinScreenPurpose } from "@app/utils/enum"
import { nowSeconds } from "@app/utils/sign-in-handover/protocol"
import {
  SenderState,
  useHandoverSender,
} from "@app/utils/sign-in-handover/use-handover-sender"

// assets
import Logo from "@app/assets/logo/blink-logo-icon.png"

export const SignInQRCode = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { width } = useWindowDimensions()

  const [modalVisible, setModalVisible] = useState(false)
  const [isPinEnabled, setIsPinEnabled] = useState(false)

  const { data, loading } = useSettingsScreenQuery()

  // The QR holds no keys: only a one-time key for the new phone to answer.
  // The keys move only after Approve on this phone (see sign-in-handover).
  const { state, approve, deny, restart } = useHandoverSender(
    modalVisible,
    data?.me?.phone ?? undefined,
  )

  useFocusEffect(() => {
    getIsPinEnabled()
  })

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
          <Text style={styles.title}>Sign in on a new phone</Text>
          <GaloyIconButton
            name="close"
            onPress={() => setModalVisible(false)}
            size={"medium"}
          />
        </View>
        <HandoverBody
          state={state}
          qrSize={width / 1.5}
          onApprove={approve}
          onDeny={deny}
          onRestart={restart}
          onClose={() => setModalVisible(false)}
        />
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

const DEVICE_LABEL = { ios: "An iPhone", android: "An Android phone", unknown: "A phone" }

/** Seconds left on the code, ticking once a second. */
const useSecondsLeft = (expiresAt: number | undefined) => {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!expiresAt) return
    const tick = () => setLeft(Math.max(0, expiresAt - nowSeconds()))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [expiresAt])
  return left
}

type HandoverBodyProps = {
  state: SenderState | null
  qrSize: number
  onApprove: () => void
  onDeny: () => void
  onRestart: () => void
  onClose: () => void
}

const HandoverBody: React.FC<HandoverBodyProps> = ({
  state,
  qrSize,
  onApprove,
  onDeny,
  onRestart,
  onClose,
}) => {
  const styles = useStyles()
  const secondsLeft = useSecondsLeft(
    state?.step === "showing" ? state.expiresAt : undefined,
  )

  if (!state || state.step === "sending") {
    return <ActivityIndicator style={styles.spinner} size="large" />
  }

  switch (state.step) {
    case "showing":
      return (
        <>
          <View style={styles.qrField}>
            <QRCode
              size={qrSize}
              value={state.qr}
              logoBackgroundColor="white"
              logo={Logo}
              logoSize={60}
              logoBorderRadius={10}
            />
          </View>
          <View style={styles.instructions}>
            <Text style={styles.instruction}>1. Open the Flash app on the new phone</Text>
            <Text style={styles.instruction}>2. Go to Login</Text>
            <Text style={styles.instruction}>3. Press Sign In with QR code</Text>
            <Text style={styles.instruction}>4. Approve the request on this phone</Text>
          </View>
          <Text style={styles.note}>
            {`This code changes in ${secondsLeft}s. Nothing is sent until you approve it here.`}
          </Text>
        </>
      )
    case "confirm":
      return (
        <>
          <Text style={styles.body}>
            {`${
              DEVICE_LABEL[state.request.device ?? "unknown"]
            } wants to sign in to your account and get your Bitcoin wallet and chat keys.`}
          </Text>
          <Text style={styles.body}>Check that the new phone shows this code:</Text>
          <Text style={styles.code} testID="handover-match-code">
            {`${state.request.code.slice(0, 2)} ${state.request.code.slice(2)}`}
          </Text>
          <Text style={styles.note}>
            If the codes don't match, or you didn't just scan this, tap Deny.
          </Text>
          <PrimaryBtn label="Approve" onPress={onApprove} testID="handover-approve" />
          <PrimaryBtn
            type="outline"
            label="Deny"
            onPress={onDeny}
            testID="handover-deny"
          />
        </>
      )
    case "sent":
      return (
        <>
          <Text style={styles.body}>
            Sent. Finish on the new phone by entering the code we text you.
          </Text>
          <PrimaryBtn label="Done" onPress={onClose} />
        </>
      )
    case "failed":
      return (
        <>
          <Text style={styles.body}>
            Couldn't reach the new phone. Check both phones are online and try again.
          </Text>
          <PrimaryBtn label="Try again" onPress={onRestart} />
        </>
      )
    case "intercepted":
      return (
        <>
          <Text style={styles.body}>
            Two phones answered this code, so nothing was sent. Someone else may have seen
            your screen. Start again somewhere private.
          </Text>
          <PrimaryBtn label="Start again" onPress={onRestart} />
        </>
      )
  }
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
    body: {
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
    },
    note: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
    },
    code: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
      fontSize: 40,
      letterSpacing: 4,
      textAlign: "center",
    },
    spinner: {
      paddingVertical: sg.space.xl,
    },
    actionButtons: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
  }
})
