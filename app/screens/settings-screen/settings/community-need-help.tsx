import React from "react"
import { Linking } from "react-native"
import { getReadableVersion } from "react-native-device-info"

// components
import { SettingsRow } from "../row"
import { SettingsGroup } from "../group"
import { JoinCommunitySetting } from "./community-join"
import { InviteFriendSetting } from "./invite-friend"

// hooks
import { useAppConfig } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useOpenSupportChat } from "@app/hooks/use-open-support-chat"

// utils
import { isIos } from "@app/utils/helper"
import { useWhatsAppSupportAvailable } from "@app/hooks/use-whatsapp-support-available"
import { openWhatsAppAction } from "@app/components/contact-modal/contact-modal.logic"
import { CONTACT_EMAIL_ADDRESS } from "@app/config"

export const NeedHelpSetting: React.FC = () => {
  const { LL } = useI18nContext()

  return (
    <SettingsGroup name={LL.SettingsScreen.helpAndCommunity()} collapsible>
      <AppChat />
      <WhatsApp />
      <Email />
      <JoinCommunitySetting />
      <InviteFriendSetting />
    </SettingsGroup>
  )
}

// Builds the mailto: URL for the Email row.
const useSupportEmailUrl = () => {
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const bankName = appConfig.galoyInstance.name

  const contactMessageBody = LL.support.defaultSupportMessage({
    os: isIos ? "iOS" : "Android",
    version: getReadableVersion(),
    bankName,
  })
  const contactMessageSubject = LL.support.defaultEmailSubject({ bankName })

  return `mailto:${CONTACT_EMAIL_ADDRESS}?subject=${encodeURIComponent(
    contactMessageSubject,
  )}&body=${encodeURIComponent(contactMessageBody)}`
}

const AppChat = () => {
  const { LL } = useI18nContext()
  const openAppChat = useOpenSupportChat()

  return <SettingsRow title={LL.support.appChat()} leftIcon="chat" action={openAppChat} />
}

const WhatsApp = () => {
  const { LL } = useI18nContext()
  const available = useWhatsAppSupportAvailable()

  if (!available) return null

  return (
    <SettingsRow
      title={LL.support.whatsapp()}
      leftIcon="phone"
      action={() => openWhatsAppAction("", LL)}
    />
  )
}

const Email = () => {
  const { LL } = useI18nContext()
  const supportEmailUrl = useSupportEmailUrl()

  return (
    <SettingsRow
      title={LL.support.email()}
      leftIcon="mail"
      action={() => Linking.openURL(supportEmailUrl)}
    />
  )
}
