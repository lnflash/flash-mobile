import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useEffect, useMemo, useRef, useState } from "react"
import { ActivityIndicator, Alert, Linking, TouchableOpacity, View } from "react-native"
import { Icon, Text, makeStyles } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { parsePhoneNumber } from "libphonenumber-js/mobile"
import { base64decode } from "byte-base64"

// hooks
import {
  ErrorType,
  RequestPhoneCodeStatus,
  useRequestPhoneCodeLogin,
} from "../phone-auth-screen/request-phone-code-login"
import { useActivityIndicator } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useCameraDevice, useCameraPermission } from "react-native-vision-camera"
import { parseSessionQR } from "@app/utils/sign-in-handover/protocol"
import { useHandoverReceiver } from "@app/utils/sign-in-handover/use-handover-receiver"

// components
import { Screen } from "../../components/screen"
import { statusBarTintFor } from "@app/utils/status-bar-tint"
import { PrimaryBtn } from "@app/components/buttons"
import { ActionBtns, QRCamera } from "@app/components/scan"

// type
import { PhoneCodeChannelType } from "@app/graphql/generated"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

/**
 * The full-bleed camera field. `statusBarTintFor` derives the icon tint from it
 * (ENG-609) so the two can never drift apart.
 */
const CAMERA_FIELD = "#000"

type Props = StackScreenProps<RootStackParamList, "SignInViaQRCode">

const SignInViaQRCode: React.FC<Props> = ({ navigation }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  const { toggleActivityIndicator } = useActivityIndicator()

  const [pending, setPending] = useState(false)
  const [mnemonicKey, setMnemonicKey] = useState("")
  const [nsec, setNsec] = useState("")
  // Set synchronously: the camera reports a code on every frame, faster than
  // `pending` re-renders, and each extra report would start a new handover.
  const busy = useRef(false)

  const { hasPermission, requestPermission } = useCameraPermission()
  const device = useCameraDevice("back", {
    physicalDevices: ["ultra-wide-angle-camera", "wide-angle-camera", "telephoto-camera"],
  })

  const {
    submitPhoneNumber,
    phoneInputInfo,
    validatedPhoneNumber,
    status,
    setPhoneNumber,
    phoneCodeChannel,
    error,
    setCountryCode,
  } = useRequestPhoneCodeLogin()

  useEffect(() => {
    if (
      status === RequestPhoneCodeStatus.InputtingPhoneNumber &&
      phoneInputInfo?.rawPhoneNumber
    ) {
      submitPhoneNumber(PhoneCodeChannelType.Sms)
    }
  }, [status, phoneInputInfo])

  useEffect(() => {
    if (status === RequestPhoneCodeStatus.SuccessRequestingCode) {
      busy.current = false
      setPending(false)
      toggleActivityIndicator(false)
      navigation.navigate("phoneFlow", {
        screen: "phoneLoginValidate",
        params: {
          phone: validatedPhoneNumber || "",
          channel: phoneCodeChannel,
          mnemonicKey,
          nsec,
        },
      })
    } else if (status === RequestPhoneCodeStatus.Error) {
      toggleActivityIndicator(false)
      let errorMessage: string | undefined
      if (error) {
        switch (error) {
          case ErrorType.FailedCaptchaError:
            errorMessage = LL.PhoneLoginInitiateScreen.errorRequestingCaptcha()
            break
          case ErrorType.RequestCodeError:
            errorMessage = LL.PhoneLoginInitiateScreen.errorRequestingCode()
            break
          case ErrorType.TooManyAttemptsError:
            errorMessage = LL.errors.tooManyRequestsPhoneCode()
            break
          case ErrorType.InvalidPhoneNumberError:
            errorMessage = LL.PhoneLoginInitiateScreen.errorInvalidPhoneNumber()
            break
          case ErrorType.UnsupportedCountryError:
            errorMessage = LL.PhoneLoginInitiateScreen.errorUnsupportedCountry()
            break
        }
        Alert.alert(errorMessage, "", [
          {
            text: LL.common.ok(),
            onPress: () => {
              busy.current = false
              setPending(false)
            },
          },
        ])
      }
    }
  }, [status, error, validatedPhoneNumber, phoneCodeChannel, mnemonicKey, nsec])

  useEffect(() => {
    if (!hasPermission) {
      requestPermission()
    }
  }, [hasPermission, requestPermission])

  useEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <TouchableOpacity style={styles.close} onPress={navigation.goBack}>
          <Icon name={"arrow-back"} size={40} color={"#fff"} type="ionicon" />
        </TouchableOpacity>
      ),
    })
  }, [navigation])

  const {
    state: handover,
    start: startHandover,
    reset: resetHandover,
  } = useHandoverReceiver()

  const showInvalid = (message = "") => {
    toggleActivityIndicator(false)
    Alert.alert(LL.ScanningQRCodeScreen.invalidTitle(), message, [
      {
        text: LL.common.ok(),
        onPress: () => {
          resetHandover()
          busy.current = false
          setPending(false)
        },
      },
    ])
  }

  /** Starts the SMS code login with what the old phone handed over. */
  const applyAuthData = (authData: {
    phone?: string
    mnemonicKey?: string
    nsec?: string
  }) => {
    if (!authData.phone) {
      showInvalid(
        "The account you're trying to log in to doesn't have a phone number linked.",
      )
      return
    }
    toggleActivityIndicator(true)
    let parsedPhoneNumber: ReturnType<typeof parsePhoneNumber>
    try {
      parsedPhoneNumber = parsePhoneNumber(authData.phone)
    } catch {
      showInvalid()
      return
    }
    if (!parsedPhoneNumber.country) {
      showInvalid()
      return
    }
    setCountryCode(parsedPhoneNumber.country)
    setPhoneNumber(parsedPhoneNumber.nationalNumber)
    if (authData.mnemonicKey) setMnemonicKey(authData.mnemonicKey)
    if (authData.nsec) setNsec(authData.nsec)
  }

  useEffect(() => {
    switch (handover.step) {
      case "received":
        applyAuthData(handover.keys)
        break
      case "denied":
        showInvalid("The request was denied on the other phone.")
        break
      case "expired":
        showInvalid("This code has expired. Show a new one on the other phone.")
        break
      case "failed":
        showInvalid("Couldn't reach the other phone. Check you're online and try again.")
        break
    }
  }, [handover])

  const processQRCode = useMemo(() => {
    return async (data: string | undefined) => {
      if (busy.current || pending || !data) {
        return
      }
      try {
        busy.current = true
        setPending(true)

        // Current codes hold no keys: ask the old phone for them.
        const session = parseSessionQR(data)
        if (session) {
          startHandover(session)
          return
        }

        // Codes from app versions before the handover carried the keys
        // themselves. Still read for one release, so an old phone can move.
        const decodedData = base64decode(data)
        applyAuthData(JSON.parse(decodedData))
      } catch (err: unknown) {
        showInvalid(err instanceof Error ? err.toString() : "")
      }
    }
  }, [pending])

  if (!hasPermission) {
    const openSettings = () => {
      Linking.openSettings().catch(() => {
        Alert.alert(LL.ScanningQRCodeScreen.unableToOpenSettings())
      })
    }

    return (
      <Screen>
        <View style={styles.permissionMissing}>
          <Text type="h1" style={styles.permissionMissingText}>
            {LL.ScanningQRCodeScreen.permissionCamera()}
          </Text>
        </View>
        <PrimaryBtn
          label={LL.ScanningQRCodeScreen.openSettings()}
          onPress={openSettings}
          btnStyle={{ marginHorizontal: 20, marginBottom: 20 }}
        />
      </Screen>
    )
  } else if (device === null || device === undefined) {
    return (
      <Screen>
        <View style={styles.permissionMissing}>
          <Text type="h1">{LL.ScanningQRCodeScreen.noCamera()}</Text>
        </View>
      </Screen>
    )
  }

  return (
    // The camera fills the window, status-bar strip included, so the icons are
    // tinted for that field rather than for the theme (ENG-609).
    <Screen
      unsafe
      backgroundColor={CAMERA_FIELD}
      statusBar={statusBarTintFor(CAMERA_FIELD)}
    >
      {pending ? (
        <View style={styles.cameraPlaceholder}>
          {handover.step === "waiting" && (
            <View style={styles.waiting} testID="handover-waiting">
              <Text style={styles.waitingText}>Approve on your other phone</Text>
              <Text style={styles.waitingText}>It should show this code:</Text>
              <Text style={styles.waitingCode} testID="handover-match-code">
                {`${handover.code.slice(0, 2)} ${handover.code.slice(2)}`}
              </Text>
              <ActivityIndicator color="#fff" />
            </View>
          )}
        </View>
      ) : (
        <QRCamera device={device} processInvoice={processQRCode} />
      )}
      <ActionBtns processInvoice={processQRCode} hidePaste={true} />
    </Screen>
  )
}

export default SignInViaQRCode

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    cameraPlaceholder: {
      flex: 1,
      backgroundColor: CAMERA_FIELD,
      justifyContent: "center",
    },
    waiting: {
      alignItems: "center",
      gap: g.space.lg,
      paddingHorizontal: g.space.page,
    },
    // White on the always-black camera field, in both themes.
    waitingText: {
      color: "#fff",
      fontFamily: g.font.regular,
      fontSize: g.type.label.size,
      textAlign: "center",
    },
    waitingCode: {
      color: "#fff",
      fontFamily: g.font.bold,
      fontSize: 40,
      letterSpacing: 4,
    },
    close: {
      minHeight: g.size.headerButton,
      height: "100%",
      justifyContent: "center",
      paddingHorizontal: 15,
    },
    permissionMissing: {
      alignItems: "center",
      justifyContent: "center",
      flex: 1,
    },
    permissionMissingText: {
      color: g.color.text,
      fontFamily: g.font.regular,
      width: "80%",
      textAlign: "center",
    },
  }
})
