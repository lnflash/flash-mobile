import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useEffect, useState } from "react"
import { Image, StyleSheet, View } from "react-native"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// hooks
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAuthenticationContext } from "@app/navigation/navigation-container-wrapper"
import { useAuthQuery } from "@app/graphql/generated"

// utils
import KeyStoreWrapper from "../../utils/storage/secureStorage"
import BiometricWrapper from "../../utils/biometricAuthentication"
import { AuthenticationScreenPurpose, PinScreenPurpose } from "../../utils/enum"

type Props = StackScreenProps<RootStackParamList, "authenticationCheck">

export const AuthenticationCheckScreen: React.FC<Props> = ({ navigation }) => {
  const isAuthed = useIsAuthed()

  const { setAppUnlocked } = useAuthenticationContext()

  const { data, loading } = useAuthQuery({
    skip: !isAuthed,
  })

  // Set only once this phone is known to have no PIN and no biometric lock.
  // Until then nothing below may open the app.
  const [hasNoLock, setHasNoLock] = useState(false)

  // The lock is kept on the phone, so its screen does not wait for the server.
  useEffect(() => {
    if (!isAuthed) return undefined
    let live = true
    ;(async () => {
      const [isPinEnabled, isBiometricsEnabled] = await Promise.all([
        KeyStoreWrapper.getIsPinEnabled(),
        KeyStoreWrapper.getIsBiometricsEnabled(),
      ])
      const useBiometrics =
        isBiometricsEnabled && (await BiometricWrapper.isSensorAvailable())
      if (!live) return

      if (useBiometrics) {
        navigation.replace("authentication", {
          screenPurpose: AuthenticationScreenPurpose.Authenticate,
          isPinEnabled,
        })
      } else if (isPinEnabled) {
        navigation.replace("pin", { screenPurpose: PinScreenPurpose.AuthenticatePin })
      } else {
        setHasNoLock(true)
      }
    })()
    return () => {
      live = false
    }
  }, [isAuthed, navigation])

  // Without a lock, the account decides: no username yet means onboarding.
  useEffect(() => {
    if (!isAuthed || !hasNoLock || loading || !data) return
    if (data.me?.username) {
      setAppUnlocked()
      navigation.replace("Primary")
    } else {
      navigation.replace("UsernameSet")
    }
  }, [isAuthed, hasNoLock, loading, data, setAppUnlocked, navigation])

  return (
    <View style={styles.container}>
      <Image
        source={require("../../assets/logo/launch.png")}
        accessibilityLabel="Flash"
        resizeMode="contain"
        style={styles.logo}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: styleGuideFor("dark").color.page,
  },
  logo: { width: 192, height: 88 },
})
