import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import { RouteProp, useFocusEffect, useNavigation } from "@react-navigation/native"
import * as React from "react"
import { Alert, View } from "react-native"

import { StackNavigationProp } from "@react-navigation/stack"
import { Screen } from "../../components/screen"
import type { RootStackParamList } from "../../navigation/stack-param-lists"
import BiometricWrapper from "../../utils/biometricAuthentication"
import { AuthenticationScreenPurpose, PinScreenPurpose } from "../../utils/enum"
import KeyStoreWrapper from "../../utils/storage/secureStorage"

import { useI18nContext } from "@app/i18n/i18n-react"
import { useAuthenticationContext } from "@app/navigation/navigation-container-wrapper"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { hasUnsavedRecoveryPhrase } from "@app/utils/recovery-phrase"
import { makeStyles } from "@rneui/themed"
import useLogout from "../../hooks/use-logout"
import { FlashLogo } from "@app/components/style-guide/flash-logo"
import { GaloyPrimaryButton } from "@app/components/atomic/galoy-primary-button"
import { GaloySecondaryButton } from "@app/components/atomic/galoy-secondary-button"

type Props = {
  route: RouteProp<RootStackParamList, "authentication">
}

export const AuthenticationScreen: React.FC<Props> = ({ route }) => {
  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, "authentication">>()

  const styles = useStyles()
  const { logout } = useLogout()
  const { persistentState } = usePersistentStateContext()
  const { screenPurpose, isPinEnabled } = route.params
  const { setAppUnlocked } = useAuthenticationContext()
  const { LL } = useI18nContext()

  useFocusEffect(() => {
    attemptAuthentication()
  })

  const attemptAuthentication = () => {
    let description = "attemptAuthentication. should not be displayed?"
    if (screenPurpose === AuthenticationScreenPurpose.Authenticate) {
      description = LL.AuthenticationScreen.authenticationDescription()
    } else if (screenPurpose === AuthenticationScreenPurpose.TurnOnAuthentication) {
      description = LL.AuthenticationScreen.setUpAuthenticationDescription()
    }
    // Presents the OS specific authentication prompt
    BiometricWrapper.authenticate(
      description,
      handleAuthenticationSuccess,
      handleAuthenticationFailure,
    )
  }

  const handleAuthenticationSuccess = async () => {
    if (screenPurpose === AuthenticationScreenPurpose.Authenticate) {
      KeyStoreWrapper.resetPinAttempts()
    } else if (screenPurpose === AuthenticationScreenPurpose.TurnOnAuthentication) {
      KeyStoreWrapper.setIsBiometricsEnabled()
    }

    if (screenPurpose === AuthenticationScreenPurpose.ShowSeedPhrase) {
      navigation.replace("BackupShowSeedPhrase")
    } else {
      setAppUnlocked()
      navigation.replace("Primary")
    }
  }

  const handleAuthenticationFailure = () => {
    // This is called when a user cancels or taps out of the authentication prompt,
    // so no action is necessary.
  }

  const logoutAndNavigateToPrimary = async () => {
    await logout()
    Alert.alert(LL.common.loggedOut(), "", [
      {
        text: LL.common.ok(),
        onPress: () => {
          navigation.replace("Primary")
        },
      },
    ])
  }

  // One tap signs out here, so ask first when it would delete the only copy of
  // the Bitcoin wallet's recovery phrase.
  const confirmLogout = async () => {
    if (!(await hasUnsavedRecoveryPhrase(persistentState.backedUpBtcWallet))) {
      await logoutAndNavigateToPrimary()
      return
    }
    Alert.alert(
      LL.AccountScreen.logoutAlertTitle(),
      LL.AccountScreen.logoutBackupWarning(),
      [
        { text: LL.common.cancel(), style: "cancel" },
        { text: LL.AccountScreen.IUnderstand(), onPress: logoutAndNavigateToPrimary },
      ],
    )
  }

  let PinButtonContent
  let AlternateContent

  if (isPinEnabled) {
    PinButtonContent = (
      <GaloySecondaryButton
        title={LL.AuthenticationScreen.usePin()}
        onPress={() =>
          navigation.navigate("pin", {
            screenPurpose:
              screenPurpose === AuthenticationScreenPurpose.ShowSeedPhrase
                ? PinScreenPurpose.ShowSeedPhrase
                : PinScreenPurpose.AuthenticatePin,
          })
        }
        containerStyle={styles.buttonContainer}
      />
    )
  } else {
    PinButtonContent = null
  }

  if (
    screenPurpose === AuthenticationScreenPurpose.Authenticate ||
    screenPurpose === AuthenticationScreenPurpose.ShowSeedPhrase
  ) {
    AlternateContent = (
      <>
        {PinButtonContent}
        <GaloySecondaryButton
          title={LL.common.logout()}
          onPress={confirmLogout}
          containerStyle={styles.buttonContainer}
        />
      </>
    )
  } else if (screenPurpose === AuthenticationScreenPurpose.TurnOnAuthentication) {
    AlternateContent = (
      <GaloySecondaryButton
        title={LL.AuthenticationScreen.skip()}
        onPress={() => navigation.replace("Primary")}
        containerStyle={styles.buttonContainer}
      />
    )
  } else {
    AlternateContent = null
  }

  let buttonTitle = ""
  if (
    screenPurpose === AuthenticationScreenPurpose.Authenticate ||
    screenPurpose === AuthenticationScreenPurpose.ShowSeedPhrase
  ) {
    buttonTitle = LL.AuthenticationScreen.unlock()
  } else if (screenPurpose === AuthenticationScreenPurpose.TurnOnAuthentication) {
    buttonTitle = LL.AuthenticationScreen.setUp()
  }

  return (
    <Screen>
      <View style={styles.logo}>
        <FlashLogo width={168} />
      </View>
      <WalletSection style={styles.bottom}>
        <GaloyPrimaryButton
          title={buttonTitle}
          onPress={attemptAuthentication}
          containerStyle={styles.buttonContainer}
        />
        {AlternateContent}
      </WalletSection>
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    logo: {
      alignItems: "center",
      marginTop: g.space.page,
    },

    bottom: {
      paddingHorizontal: g.space.page,
      alignItems: "center",
      flex: 1,
      justifyContent: "flex-end",
      marginBottom: 36,
      width: "100%",
    },

    buttonContainer: {
      minHeight: g.size.headerButton,
      marginVertical: 12,
    },
  }
})
