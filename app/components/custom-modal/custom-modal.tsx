import React, { ReactNode } from "react"
import { View, TouchableOpacity, StyleSheet, DimensionValue } from "react-native"
import { ScrollView } from "react-native-gesture-handler"
import Modal from "react-native-modal"

import { makeStyles, Text, useTheme } from "@rneui/themed"

import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor } from "@app/rne-theme/style-guide"

import { GaloyIcon } from "../atomic/galoy-icon"
import { PrimaryBtn } from "../buttons"

export type CustomModalProps = {
  isVisible: boolean
  toggleModal: () => void
  image?: ReactNode
  title: string
  body: ReactNode
  primaryButtonTitle: string
  primaryButtonTextAbove?: string
  nonScrollingContent?: ReactNode
  primaryButtonOnPress: () => void
  primaryButtonLoading?: boolean
  primaryButtonDisabled?: boolean
  secondaryButtonTitle?: string
  secondaryButtonOnPress?: () => void
  secondaryButtonLoading?: boolean
  showCloseIconButton?: boolean
  minHeight?: DimensionValue
  titleMaxWidth?: DimensionValue
  titleTextAlignment?: "auto" | "center" | "left" | "right" | "justify"
}

const CustomModal: React.FC<CustomModalProps> = ({
  isVisible,
  toggleModal,
  image,
  title,
  body,
  minHeight,
  titleMaxWidth,
  titleTextAlignment,
  primaryButtonTitle,
  nonScrollingContent,
  primaryButtonOnPress,
  primaryButtonTextAbove,
  primaryButtonLoading,
  primaryButtonDisabled,
  secondaryButtonTitle,
  secondaryButtonOnPress,
  secondaryButtonLoading,
  showCloseIconButton = true,
}) => {
  const styles = useStyles({
    hasPrimaryButtonTextAbove: Boolean(primaryButtonTextAbove),
    minHeight,
    titleMaxWidth,
    titleTextAlignment,
    showCloseIconButton,
    /* eslint @typescript-eslint/ban-ts-comment: "off" */
    // @ts-ignore-next-line no-implicit-any error
  }) as StyleSheet.NamedStyles
  const {
    theme: { mode },
  } = useTheme()
  const guide = styleGuideFor(mode)
  const { LL } = useI18nContext()
  return (
    <View>
      <Modal
        isVisible={isVisible}
        backdropOpacity={1}
        backdropColor={guide.sheet.scrim}
        backdropTransitionOutTiming={0}
        avoidKeyboard={true}
        onBackdropPress={toggleModal}
        onBackButtonPress={toggleModal}
      >
        <View style={styles.container}>
          {showCloseIconButton && (
            <TouchableOpacity
              style={styles.closeIcon}
              onPress={toggleModal}
              accessibilityRole="button"
              accessibilityLabel={LL.common.close()}
            >
              <GaloyIcon name="close" size={22} color={guide.color.text} />
            </TouchableOpacity>
          )}
          <ScrollView
            style={styles.modalCard}
            persistentScrollbar={true}
            indicatorStyle={mode === "dark" ? "white" : "black"}
            bounces={false}
            contentContainerStyle={styles.scrollViewContainer}
          >
            {image && <View style={styles.imageContainer}>{image}</View>}
            <View style={styles.modalTitleContainer}>
              <Text style={styles.modalTitleText}>{title}</Text>
            </View>
            <View style={styles.modalBodyContainer}>{body}</View>
          </ScrollView>
          {nonScrollingContent}
          <View style={styles.modalActionsContainer}>
            <View>
              {primaryButtonTextAbove && (
                <Text style={styles.primaryButtonTextAbove} type="p3">
                  {primaryButtonTextAbove}
                </Text>
              )}
              <PrimaryBtn
                label={primaryButtonTitle}
                onPress={primaryButtonOnPress}
                loading={primaryButtonLoading}
                disabled={primaryButtonDisabled}
              />
            </View>
            {secondaryButtonTitle && secondaryButtonOnPress && (
              <PrimaryBtn
                type="outline"
                label={secondaryButtonTitle}
                loading={secondaryButtonLoading}
                onPress={secondaryButtonOnPress}
              />
            )}
          </View>
        </View>
      </Modal>
    </View>
  )
}

export default CustomModal

type UseStylesProps = {
  hasPrimaryButtonTextAbove: boolean
  showCloseIconButton: boolean
  minHeight?: DimensionValue
  titleTextAlignment?: "auto" | "center" | "left" | "right" | "justify"
  titleMaxWidth?: DimensionValue
}

const useStyles = makeStyles(({ mode }, props: UseStylesProps) => {
  const guide = styleGuideFor(mode)
  const { surface } = guide.sheet
  return {
    container: {
      backgroundColor: surface.fill ?? surface.gradient?.colors[0] ?? guide.color.page,
      borderWidth: 1,
      borderColor: surface.borderColor,
      boxShadow: surface.inset ?? surface.shadow,
      maxHeight: "95%",
      minHeight: props.minHeight || "auto",
      borderRadius: surface.radius,
      padding: guide.space.page,
    },
    modalCard: {
      width: "100%",
    },
    imageContainer: {
      justifyContent: "center",
      alignItems: "center",
      paddingBottom: 20,
      paddingTop: props.showCloseIconButton ? 0 : 20,
    },
    modalTitleContainer: {
      justifyContent: "center",
      alignItems: "center",
      paddingBottom: 10,
    },
    modalTitleText: {
      fontSize: 24,
      fontFamily: guide.font.semibold,
      fontWeight: "normal",
      lineHeight: 32,
      maxWidth: props.titleMaxWidth || "80%",
      textAlign: props.titleTextAlignment || "center",
      color: guide.color.text,
    },
    modalBodyContainer: {
      flex: 1,
      flexGrow: 1,
    },
    scrollViewContainer: { flexGrow: 1 },
    primaryButtonTextAbove: {
      textAlign: "center",
      paddingVertical: 8,
    },
    modalActionsContainer: {
      width: "100%",
      height: "auto",
      flexDirection: "column",
      rowGap: 12,
      marginTop: props.hasPrimaryButtonTextAbove ? 0 : 20,
    },
    closeIcon: {
      width: guide.size.headerButton,
      height: guide.size.headerButton,
      alignSelf: "flex-end",
      justifyContent: "center",
      alignItems: "center",
      borderRadius: guide.headerButton.radius,
      backgroundColor: guide.row.avatarFill,
    },
  }
})
