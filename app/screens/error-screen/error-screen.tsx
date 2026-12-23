import React, { useEffect } from "react"
import { Alert, View } from "react-native"
import { getReadableVersion } from "react-native-device-info"

import ContactModal from "@app/components/contact-modal/contact-modal"
import { useAppConfig } from "@app/hooks"
import { useConfirmWalletLoss } from "@app/hooks/use-confirm-wallet-loss"
import useLogout from "@app/hooks/use-logout"
import { useI18nContext } from "@app/i18n/i18n-react"
import { isIos } from "@app/utils/helper"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { makeStyles, Text } from "@rneui/themed"

import HoneyBadgerShovel from "./honey-badger-shovel-01.svg"
import { Screen } from "@app/components/screen"
import { GaloyPrimaryButton } from "@app/components/atomic/galoy-primary-button"

import { GaloySecondaryButton } from "@app/components/atomic/galoy-secondary-button"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export const ErrorScreen = ({
  error,
  resetError,
}: {
  error: Error
  resetError: () => void
}) => {
  const [isContactModalVisible, setIsContactModalVisible] = React.useState(false)
  const { logout } = useLogout()
  const confirmWalletLoss = useConfirmWalletLoss()
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const { name: bankName } = appConfig.galoyInstance
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  useEffect(() => getCrashlytics().recordError(error), [error])

  const resetApp = async () => {
    await logout()
    resetError()
  }

  const toggleIsContactModalVisible = () => {
    setIsContactModalVisible(!isContactModalVisible)
  }

  const contactMessageBody = LL.support.defaultSupportMessage({
    os: isIos ? "iOS" : "Android",
    version: getReadableVersion(),
    bankName,
  })

  const contactMessageSubject = LL.support.defaultEmailSubject({
    bankName,
  })

  return (
    <Screen preset="scroll" style={styles.screenStyle}>
      <View style={styles.imageContainer}>
        <HoneyBadgerShovel />
      </View>
      <Text accessibilityRole="header" style={styles.message}>
        {LL.errors.fatalError()}
      </Text>
      <GaloyPrimaryButton
        title={LL.common.tryAgain()}
        onPress={() => resetError()}
        containerStyle={styles.buttonContainer}
      />
      <GaloySecondaryButton
        title={LL.support.contactUs()}
        onPress={() => toggleIsContactModalVisible()}
        containerStyle={styles.buttonContainer}
      />
      <GaloySecondaryButton
        title={LL.errors.showError()}
        onPress={() => Alert.alert(LL.common.error(), String(error))}
        containerStyle={styles.buttonContainer}
      />
      <GaloySecondaryButton
        title={LL.errors.clearAppData()}
        titleStyle={{ color: sg.nameCard.danger }}
        onPress={() => confirmWalletLoss(resetApp)}
        containerStyle={styles.buttonContainer}
      />
      <ContactModal
        isVisible={isContactModalVisible}
        toggleModal={toggleIsContactModalVisible}
        messageBody={contactMessageBody}
        messageSubject={contactMessageSubject}
      />
    </Screen>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  buttonContainer: { marginTop: sg.space.md },
  screenStyle: { flexGrow: 1, padding: sg.space.page, backgroundColor: sg.color.page },
  imageContainer: {
    alignSelf: "center",
    padding: sg.space.lg,
    marginBottom: sg.space.xl,
  },
  message: {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.button.size,
    textAlign: "center",
    marginBottom: sg.space.lg,
  },
}))
