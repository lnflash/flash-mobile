import { useI18nContext } from "@app/i18n/i18n-react"
import * as React from "react"
import { View, TouchableOpacity, ScrollView } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"

import Modal from "react-native-modal"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import { useModalInsetStyle } from "@app/hooks/use-modal-insets"
import { useAppConfig } from "@app/hooks"
import { LocalizedString } from "typesafe-i18n"
import { Text, makeStyles, useTheme } from "@rneui/themed"

type ModalTooltipProps = {
  size?: number
  type: "info" | "advice"
  title?: string
  text: string
}

export const ModalTooltip: React.FC<ModalTooltipProps> = ({
  size,
  type,
  title,
  text,
}) => {
  const {
    theme: { mode, colors },
  } = useTheme()

  const { LL } = useI18nContext()
  const {
    appConfig: {
      galoyInstance: { name: bankName },
    },
  } = useAppConfig()
  const [isVisible, setIsVisible] = React.useState(false)
  const toggleModal = () => setIsVisible(!isVisible)
  const guide = styleGuideFor(mode)
  const styles = useStyles()
  const sheetInsetStyle = useModalInsetStyle(styles.modalCard)

  let iconParams: { name: string; type: string }
  let defaultTitle: LocalizedString
  switch (type) {
    case "info":
      iconParams = {
        name: "information-circle-outline",
        type: "ionicons",
      }
      defaultTitle = LL.common.bankInfo({ bankName })
      break
    case "advice":
      iconParams = {
        name: "bulb-outline",
        type: "ionicon",
      }
      defaultTitle = LL.common.bankAdvice({ bankName })
      break
  }
  const modalTitle = title || defaultTitle

  return (
    <>
      <Icon
        accessibilityRole="button"
        accessibilityLabel={modalTitle}
        color={type === "info" ? guide.color.accentText : colors.error}
        size={size}
        {...iconParams}
        onPress={toggleModal}
      />
      <Modal
        isVisible={isVisible}
        onBackdropPress={toggleModal}
        onBackButtonPress={toggleModal}
        // RCTModalHostView wrongly measures under Fabric on Android, pushing this
        // bottom-anchored (justifyContent: flex-end) sheet off-screen; render
        // inline instead. See #545.
        coverScreen={false}
        style={styles.modalStyle}
        backdropOpacity={1}
        backdropColor={guide.sheet.scrim}
      >
        <TouchableOpacity
          accessible={false}
          style={styles.fillerOpacity}
          onPress={toggleModal}
        />
        <View
          style={[styles.modalCard, sheetInsetStyle]}
          testID="modal-tooltip-sheet"
          onAccessibilityEscape={toggleModal}
          accessibilityViewIsModal
        >
          <View style={styles.modalTitleContainer}>
            <Icon size={24} {...iconParams} style={styles.iconContainer} />
            <Text type="h1" style={styles.title}>
              {modalTitle}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={LL.common.close()}
              style={styles.closeButton}
              onPress={toggleModal}
            >
              <Icon name="close" size={guide.size.icon.header} color={guide.color.text} />
            </TouchableOpacity>
          </View>
          <ScrollView>
            <Text type="p1" color={guide.color.text}>
              {text}
            </Text>
          </ScrollView>
        </View>
      </Modal>
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const guide = styleGuideFor(mode)
  const { surface } = guide.sheet
  return {
    modalStyle: {
      margin: 0,
      flexDirection: "column",
      justifyContent: "flex-end",
    },
    fillerOpacity: {
      flex: 1,
    },
    modalCard: {
      backgroundColor: surface.fill ?? surface.gradient?.colors[0] ?? guide.color.page,
      maxHeight: "80%",
      borderColor: surface.borderColor,
      borderTopWidth: 1,
      borderTopLeftRadius: surface.radius,
      borderTopRightRadius: surface.radius,
      padding: 24,
    },
    modalTitleContainer: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 10,
    },
    closeButton: {
      minWidth: guide.size.headerButton,
      minHeight: guide.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
      marginLeft: "auto",
    },
    title: {
      flexShrink: 1,
      fontFamily: guide.font.semibold,
      fontWeight: "normal",
      color: guide.color.text,
    },
    iconContainer: {
      color: guide.color.accentText,
      marginRight: 12,
    },
  }
})
