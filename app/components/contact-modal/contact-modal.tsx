import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "@app/components/style-guide/surface"
import React from "react"
import { StyleSheet, Linking, View } from "react-native"
import ReactNativeModal from "react-native-modal"
import { useModalInsetStyle } from "@app/hooks/use-modal-insets"

import { CONTACT_EMAIL_ADDRESS } from "@app/config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { openWhatsAppAction } from "./contact-modal.logic"
import { useWhatsAppSupportAvailable } from "@app/hooks/use-whatsapp-support-available"
import { Icon, ListItem, makeStyles, useTheme } from "@rneui/themed"

export const SupportChannels = {
  Email: "email",
  // Telegram: "telegram",
  Discord: "discord",
  WhatsApp: "whatsapp",
  StatusPage: "statusPage",
  Mattermost: "mattermost",
  Faq: "faq",
  Chatbot: "chatbot",
} as const

export type SupportChannelsToHide = (typeof SupportChannels)[keyof typeof SupportChannels]

type Props = {
  isVisible: boolean
  toggleModal: () => void
  messageBody: string
  messageSubject: string
  supportChannelsToHide?: SupportChannelsToHide[]
}

/*
A modal component that displays contact options at the bottom of the screen.
*/
const ContactModal: React.FC<Props> = ({
  isVisible,
  toggleModal,
  messageBody,
  messageSubject,
  supportChannelsToHide,
}) => {
  const { LL } = useI18nContext()
  const styles = useStyles()
  const sg = useStyleGuide()
  const sheetInsetStyle = useModalInsetStyle()
  const whatsAppAvailable = useWhatsAppSupportAvailable(isVisible)
  const {
    theme: { colors },
  } = useTheme()

  const openEmailAction = () => {
    Linking.openURL(
      `mailto:${CONTACT_EMAIL_ADDRESS}?subject=${encodeURIComponent(
        messageSubject,
      )}&body=${encodeURIComponent(messageBody)}`,
    )
  }

  // TODO: extract in Instance
  // const openTelegramAction = () => Linking.openURL(`https://t.me/+TsqkMBTyU9o0ZTlh`)
  const openDiscordAction = () => Linking.openURL("https://discord.gg/8jCg8eCRhF")
  const openMattermostAction = () => Linking.openURL(`https://chat.galoy.io`)

  const contactOptionList = [
    {
      name: LL.support.statusPage(),
      icon: <Icon name={"alert-circle-outline"} type="ionicon" />,
      action: () => {
        // TODO: extract in Instance
        Linking.openURL(`https://blink.statuspage.io/`)
      },
      hidden: supportChannelsToHide?.includes(SupportChannels.StatusPage),
    },
    // name: LL.support.telegram(),
    // icon: <TelegramOutline width={24} height={24} fill={colors.black} />,
    // name: LL.support.Discord(),
    {
      name: LL.support.discord(),
      icon: <Icon name={"logo-discord"} type="ionicon" color={colors.black} />,
      action: () => {
        openDiscordAction()
        toggleModal()
      },
      hidden: supportChannelsToHide?.includes(SupportChannels.Discord),
    },
    {
      name: LL.support.mattermost(),
      icon: <Icon name={"chatbubbles-outline"} type="ionicon" color={colors.black} />,
      action: () => {
        openMattermostAction()
        toggleModal()
      },
      hidden: supportChannelsToHide?.includes(SupportChannels.Mattermost),
    },
    {
      name: LL.support.whatsapp(),
      icon: <Icon name={"logo-whatsapp"} type="ionicon" color={colors.black} />,
      action: () => {
        openWhatsAppAction(messageBody, LL)
        toggleModal()
      },
      hidden:
        !whatsAppAvailable || supportChannelsToHide?.includes(SupportChannels.WhatsApp),
    },
    {
      name: LL.support.email(),
      icon: <Icon name={"mail-outline"} type="ionicon" color={colors.black} />,
      action: () => {
        openEmailAction()
        toggleModal()
      },
      hidden: supportChannelsToHide?.includes(SupportChannels.Email),
    },
  ]

  return (
    <ReactNativeModal
      isVisible={isVisible}
      backdropOpacity={0.3}
      backdropColor={colors.grey3}
      onBackdropPress={toggleModal}
      style={styles.modal}
      // Bottom-anchored sheet; render inline to avoid the broken Fabric modal
      // host on Android (see #545), which would push it off-screen.
      coverScreen={false}
    >
      {/* Wrapper carries the bottom safe-area inset; the sheet has no
          content container of its own. */}
      <View style={sheetInsetStyle} testID="contact-modal-sheet">
        <Surface look={sg.sheet.surface} style={StyleSheet.absoluteFill} />
        {contactOptionList.map((item) => {
          if (item.hidden) return null
          return (
            <ListItem
              key={item.name}
              bottomDivider
              onPress={item.action}
              containerStyle={styles.listItemContainer}
            >
              {item.icon}
              <ListItem.Content>
                <ListItem.Title style={styles.listItemTitle}>{item.name}</ListItem.Title>
              </ListItem.Content>
              <ListItem.Chevron name={"chevron-forward"} type="ionicon" />
            </ListItem>
          )
        })}
      </View>
    </ReactNativeModal>
  )
}

export default ContactModal

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    modal: {
      justifyContent: "flex-end",
      flexGrow: 1,
      marginHorizontal: 0,
    },
    listItemContainer: {
      backgroundColor: "transparent",
      minHeight: sg.size.rowHeight,
    },
    listItemTitle: {
      color: sg.color.text,
    },
    icons: {
      color: sg.color.text,
    },
  }
})
