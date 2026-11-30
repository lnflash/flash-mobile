import React, { useEffect } from "react"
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

  useEffect(() => {
    if (!loading && data) {
      handleNextScreen()
    }
  }, [isAuthed, loading, data, setAppUnlocked])

  const handleNextScreen = async () => {
    const isPinEnabled = await KeyStoreWrapper.getIsPinEnabled()

    if (
      (await BiometricWrapper.isSensorAvailable()) &&
      (await KeyStoreWrapper.getIsBiometricsEnabled())
    ) {
      navigation.replace("authentication", {
        screenPurpose: AuthenticationScreenPurpose.Authenticate,
        isPinEnabled,
      })
    } else if (isPinEnabled) {
      navigation.replace("pin", { screenPurpose: PinScreenPurpose.AuthenticatePin })
    } else if (!data?.me?.username) {
      navigation.replace("UsernameSet")
    } else {
      setAppUnlocked()
      navigation.replace("Primary")
    }
  }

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
    // eslint-disable-next-line react-native/no-color-literals -- native launch color in both themes
    backgroundColor: "#050607",
  },
  logo: { width: 192, height: 88 },
})
