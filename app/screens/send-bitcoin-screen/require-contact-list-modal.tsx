import React, { useRef, useState, useCallback, useMemo } from "react"
import { Modal, View, Text, TouchableOpacity } from "react-native"
import { makeStyles } from "@rneui/themed"
import { useNavigation } from "@react-navigation/native"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { StackNavigationProp } from "@react-navigation/stack"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export const useRequireContactList = () => {
  const [visible, setVisible] = useState(false)
  const resolver = useRef<(v: boolean) => void>()
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { LL } = useI18nContext()

  const promptForContactList = useCallback((): Promise<boolean> => {
    setVisible(true)
    return new Promise((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const handleChoice = useCallback(
    (_goToSettings: boolean) => {
      setVisible(false)
      // We resolve false regardless because the original action (adding a contact)
      // cannot proceed until the list is created in settings.
      resolver.current?.(false)
      navigation.navigate("NostrSettingsScreen")
    },
    [navigation],
  )

  const ModalComponent = useMemo(() => {
    return () => (
      <Modal visible={visible} transparent animationType="fade">
        <View style={styles.overlay}>
          <Surface
            look={sg.list.surface}
            style={styles.modal}
            contentStyle={styles.modalContent}
          >
            <Text style={styles.title}>{LL.Nostr.Contacts.noCantacts()}</Text>
            <Text style={styles.message}>
              {LL.Nostr.Contacts.noListDeepLinkMessage()}
            </Text>
            <View style={styles.buttonsRow}>
              <TouchableOpacity
                style={[styles.button, styles.confirmButton]}
                onPress={() => handleChoice(true)}
              >
                <Text style={styles.confirmText}>{LL.Nostr.common.goToSettings()}</Text>
              </TouchableOpacity>
            </View>
          </Surface>
        </View>
      </Modal>
    )
  }, [visible, sg, styles, LL.Nostr.Contacts, LL.Nostr.common, handleChoice])

  return { promptForContactList, ModalComponent }
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  overlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  modal: {
    width: "85%",
  },
  modalContent: {
    padding: sg.space.page,
    gap: sg.space.md,
  },
  title: {
    fontSize: sg.type.label.size + 3,
    fontFamily: sg.font.bold,
    color: sg.color.text,
  },
  message: {
    fontSize: sg.type.label.size,
    fontFamily: sg.font.regular,
    color: sg.color.textMuted,
    lineHeight: 22,
    marginBottom: sg.space.sm,
  },
  buttonsRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  button: {
    minHeight: sg.size.headerButton,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: sg.space.xl,
    borderRadius: 12,
  },
  cancelButton: {
    backgroundColor: colors.grey5,
    marginRight: 10,
  },
  confirmButton: {
    backgroundColor: sg.color.accent,
  },
  cancelText: {
    color: colors.black,
    fontWeight: "600",
  },
  confirmText: {
    color: sg.color.accentText,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.button.size,
  },
}))
