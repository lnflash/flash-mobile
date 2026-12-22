import { styleGuideFor } from "@app/rne-theme/style-guide"
import * as React from "react"
import { useEffect, useRef, useState } from "react"
import { Alert, Text, View } from "react-native"

import { PinPad } from "@app/components/card/PinPad"
import { Screen } from "../../components/screen"
import KeyStoreWrapper from "../../utils/storage/secureStorage"
import { PinScreenPurpose } from "../../utils/enum"
import { sleep } from "../../utils/sleep"
import { RootStackParamList } from "../../navigation/stack-param-lists"
import { StackNavigationProp } from "@react-navigation/stack"
import { RouteProp, useNavigation } from "@react-navigation/native"
import useLogout from "../../hooks/use-logout"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useAuthenticationContext } from "@app/navigation/navigation-container-wrapper"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { hasUnsavedRecoveryPhrase } from "@app/utils/recovery-phrase"
import { makeStyles } from "@rneui/themed"

type Props = {
  route: RouteProp<RootStackParamList, "pin">
}

const MAX_PIN_ATTEMPTS = 3

export const PinScreen: React.FC<Props> = ({ route }) => {
  const styles = useStyles()

  const navigation = useNavigation<StackNavigationProp<RootStackParamList, "pin">>()

  const { logout } = useLogout()
  const { screenPurpose, callback } = route.params
  const { setAppUnlocked } = useAuthenticationContext()
  const { LL } = useI18nContext()
  const [enteredPIN, setEnteredPIN] = useState("")
  const [helperText, setHelperText] = useState(
    screenPurpose === PinScreenPurpose.SetPin ? LL.PinScreen.setPin() : "",
  )
  const [previousPIN, setPreviousPIN] = useState("")
  const [pinAttempts, setPinAttempts] = useState(0)

  const [backupWarning, setBackupWarning] = useState("")
  const { persistentState } = usePersistentStateContext()
  const lockingOut = useRef(false)

  // The next wrong PIN signs out, which deletes the Bitcoin wallet's recovery
  // phrase: say so while there is still a guess left.
  const warnLastAttempt = async () => {
    setHelperText(LL.PinScreen.oneAttemptRemaining())
    const atRisk = await hasUnsavedRecoveryPhrase(persistentState.backedUpBtcWallet)
    if (atRisk && !lockingOut.current) {
      setBackupWarning(LL.PinScreen.lastAttemptBackupWarning())
    }
  }

  const lockOut = async () => {
    if (lockingOut.current) return
    lockingOut.current = true
    setBackupWarning("")
    setHelperText(LL.PinScreen.tooManyAttempts())
    await logout(true)
    await sleep(1000)
    navigation.reset({
      index: 0,
      routes: [{ name: "getStarted" }],
    })
  }

  useEffect(() => {
    ;(async () => {
      const attempts = await KeyStoreWrapper.getPinAttemptsOrZero()
      setPinAttempts(attempts)
      if (screenPurpose === PinScreenPurpose.SetPin) return
      if (attempts >= MAX_PIN_ATTEMPTS) {
        // The app was closed before the last lockout had finished.
        lockOut()
      } else if (attempts === MAX_PIN_ATTEMPTS - 1) {
        warnLastAttempt()
      }
    })()
    // Once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleCompletedPinForAuthenticatePin = async (newEnteredPIN: string) => {
    // The stored count too: this screen may not have read it yet.
    const failed = Math.max(pinAttempts, await KeyStoreWrapper.getPinAttemptsOrZero())
    if (lockingOut.current || failed >= MAX_PIN_ATTEMPTS) {
      await lockOut()
    } else if (newEnteredPIN === (await KeyStoreWrapper.getPinOrEmptyString())) {
      KeyStoreWrapper.resetPinAttempts()
      setAppUnlocked()
      if (screenPurpose === PinScreenPurpose.ShowSeedPhrase) {
        navigation.replace("BackupShowSeedPhrase")
      } else if (screenPurpose === PinScreenPurpose.CheckPin) {
        if (callback) callback()
        navigation.goBack()
      } else {
        navigation.reset({
          index: 0,
          routes: [{ name: "Primary" }],
        })
      }
    } else if (failed < MAX_PIN_ATTEMPTS - 1) {
      const newPinAttempts = failed + 1
      await KeyStoreWrapper.setPinAttempts(newPinAttempts.toString())
      setPinAttempts(newPinAttempts)
      setEnteredPIN("")
      if (newPinAttempts === MAX_PIN_ATTEMPTS - 1) {
        await warnLastAttempt()
      } else {
        const attemptsRemaining = MAX_PIN_ATTEMPTS - newPinAttempts
        setHelperText(LL.PinScreen.attemptsRemaining({ attemptsRemaining }))
      }
    } else {
      // Counted before anything is cleared, so closing the app now gives no
      // further guess.
      await KeyStoreWrapper.setPinAttempts(MAX_PIN_ATTEMPTS.toString())
      await lockOut()
    }
  }

  const handleCompletedPinForSetPin = (newEnteredPIN: string) => {
    if (previousPIN.length === 0) {
      setPreviousPIN(newEnteredPIN)
      setHelperText(LL.PinScreen.verifyPin())
      setEnteredPIN("")
    } else {
      verifyPINCodeMatches(newEnteredPIN)
    }
  }

  const addDigit = (digit: string) => {
    if (enteredPIN.length < 4) {
      const newEnteredPIN = enteredPIN + digit
      setEnteredPIN(newEnteredPIN)

      if (newEnteredPIN.length === 4) {
        if (
          screenPurpose === PinScreenPurpose.AuthenticatePin ||
          screenPurpose === PinScreenPurpose.ShowSeedPhrase ||
          screenPurpose === PinScreenPurpose.CheckPin
        ) {
          handleCompletedPinForAuthenticatePin(newEnteredPIN)
        } else if (screenPurpose === PinScreenPurpose.SetPin) {
          handleCompletedPinForSetPin(newEnteredPIN)
        }
      }
    }
  }

  const verifyPINCodeMatches = async (newEnteredPIN: string) => {
    if (previousPIN === newEnteredPIN) {
      if (await KeyStoreWrapper.setPin(previousPIN)) {
        KeyStoreWrapper.resetPinAttempts()
        if (callback) callback()
        navigation.goBack()
      } else {
        returnToSetPin()
        Alert.alert(LL.PinScreen.storePinFailed())
      }
    } else {
      returnToSetPin()
    }
  }

  const returnToSetPin = () => {
    setPreviousPIN("")
    setHelperText(LL.PinScreen.setPinFailedMatch())
    setEnteredPIN("")
  }

  const circleComponentForDigit = (digit: number) => {
    return (
      <View style={styles.circleContainer}>
        <View
          style={enteredPIN.length > digit ? styles.filledCircle : styles.emptyCircle}
        />
      </View>
    )
  }

  return (
    <Screen style={styles.container}>
      <View style={styles.topSpacer} />
      <View style={styles.circles}>
        {circleComponentForDigit(0)}
        {circleComponentForDigit(1)}
        {circleComponentForDigit(2)}
        {circleComponentForDigit(3)}
      </View>
      <View
        style={[
          styles.helperTextContainer,
          Boolean(backupWarning) && styles.helperTextContainerWarning,
        ]}
      >
        <Text style={styles.helperText}>{helperText}</Text>
        {Boolean(backupWarning) && (
          <Text style={styles.backupWarning}>{backupWarning}</Text>
        )}
      </View>
      {/* The style guide's round keys, shared with the card PIN pad. The
          RNE buttons drawn here before showed a square grey ripple on every
          press and had no face at all in dark mode (ENG-934). */}
      <View style={styles.pinPad}>
        <PinPad
          onDigit={addDigit}
          onBackspace={() => setEnteredPIN(enteredPIN.slice(0, -1))}
        />
      </View>
      <View style={styles.bottomSpacer} />
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    bottomSpacer: {
      flex: 1,
    },

    circleContainer: {
      alignItems: "center",
      justifyContent: "center",
      width: 32,
    },

    circles: {
      flex: 2,
      flexDirection: "row",
    },

    container: {
      alignItems: "center",
      flex: 1,
      width: "100%",
      backgroundColor: g.color.page,
    },

    emptyCircle: {
      backgroundColor: g.color.page,
      borderColor: g.color.textMuted,
      borderRadius: 16 / 2,
      borderWidth: 2,
      height: 16,
      width: 16,
    },

    filledCircle: {
      backgroundColor: g.color.text,
      borderRadius: 16 / 2,
      height: 16,
      width: 16,
    },

    helperText: {
      fontFamily: g.font.regular,
      color: g.color.text,
      fontSize: 20,
      textAlign: "center",
    },

    helperTextContainer: {
      flex: 1,
    },

    // As tall as its text, so the warning never runs under the keys.
    helperTextContainerWarning: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: "auto",
      paddingHorizontal: g.space.page,
      paddingBottom: g.space.md,
    },

    backupWarning: {
      fontFamily: g.font.regular,
      color: g.nameCard.danger,
      fontSize: g.type.label.size,
      textAlign: "center",
      marginTop: g.space.md,
    },

    pinPad: {
      alignSelf: "stretch",
      flex: 6,
      justifyContent: "center",
    },

    topSpacer: {
      flex: 1,
    },
  }
})
