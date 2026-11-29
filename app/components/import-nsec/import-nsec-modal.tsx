import React from "react"
import { Text, makeStyles } from "@rneui/themed"
import ReactNativeModal from "react-native-modal"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { NsecInputForm } from "./import-nsec-form"
import { useI18nContext } from "@app/i18n/i18n-react" // <- add this

interface ImportNsecModalProps {
  isActive: boolean
  onCancel: () => void
  onSubmit: () => void
  descriptionText?: string
}

export const ImportNsecModal: React.FC<ImportNsecModalProps> = ({
  isActive,
  onCancel,
  onSubmit,
  descriptionText,
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext() // <- access translations

  const defaultText = LL.Nostr.importNsecDefaultDescription()

  return (
    <ReactNativeModal
      isVisible={isActive}
      backdropColor={sg.sheet.scrim}
      backdropOpacity={0.7}
      onBackButtonPress={onCancel}
      onBackdropPress={onCancel}
      style={styles.modalStyle}
    >
      <Surface
        look={sg.list.surface}
        style={styles.modalBody}
        contentStyle={styles.modalContent}
      >
        <Text style={styles.title}>{LL.Nostr.importNsecTitle()}</Text>
        <Text style={styles.description}>
          {descriptionText ? descriptionText : defaultText}
        </Text>

        <NsecInputForm
          onSubmit={(nsec, success: boolean) => {
            if (success) {
              onSubmit()
              onCancel()
            }
          }}
        />
      </Surface>
    </ReactNativeModal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    modalStyle: {
      justifyContent: "center",
      paddingHorizontal: sg.space.page,
    },
    modalBody: {
      alignSelf: "center",
      maxWidth: 350,
    },
    modalContent: {
      padding: sg.space.page,
      gap: sg.space.xl,
    },
    title: {
      fontFamily: sg.font.bold,
      fontSize: sg.type.button.size,
      color: sg.color.text,
      textAlign: "center",
    },
    description: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      color: sg.color.textMuted,
      textAlign: "center",
    },
  }
})
