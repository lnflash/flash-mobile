import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useState } from "react"
import {
  Modal,
  View,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from "react-native"
import { Text, makeStyles, useTheme, Button } from "@rneui/themed"
import Icon from "react-native-vector-icons/Ionicons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useChatContext } from "../chatContext"
import { NIP29_DEFAULT_RELAY_URL } from "./constants"
import { createNip29Group } from "./nip29Actions"

type Props = {
  visible: boolean
  onClose: () => void
  // Called with the new group id once creation succeeds.
  onCreated: (groupId: string) => void
  relayUrls?: string[]
}

export const CreateGroupModal: React.FC<Props> = ({
  visible,
  onClose,
  onCreated,
  relayUrls = [NIP29_DEFAULT_RELAY_URL],
}) => {
  const styles = useStyles()
  const {
    theme: { colors },
  } = useTheme()
  const insets = useSafeAreaInsets()
  const { userPublicKey } = useChatContext()

  const [form, setForm] = useState({ name: "", about: "", picture: "" })
  const [creating, setCreating] = useState(false)

  const reset = () => setForm({ name: "", about: "", picture: "" })

  const onCreate = async () => {
    if (!userPublicKey) {
      Alert.alert("No account", "A Nostr key is required to create a group.")
      return
    }
    if (!form.name.trim()) {
      Alert.alert("Group name required", "Please enter a name for the group.")
      return
    }
    try {
      setCreating(true)
      const newGroupId = await createNip29Group(userPublicKey, relayUrls, {
        name: form.name.trim(),
        about: form.about.trim() || undefined,
        picture: form.picture.trim() || undefined,
      })
      reset()
      onCreated(newGroupId)
    } catch (e: any) {
      Alert.alert("Failed to create group", e?.message || String(e))
    } finally {
      setCreating(false)
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop} />
      </TouchableWithoutFeedback>

      <KeyboardAvoidingView
        // Android: `undefined` on purpose. This sheet lives in a core Modal;
        // RN's dialog window uses SOFT_INPUT_ADJUST_RESIZE with a
        // fitsSystemWindows root, so the framework pads for the IME (and the
        // system bars) even under edge-to-edge. A JS behavior here would
        // stack on top of that. ENG-605.
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.sheet}
      >
        <View style={[{ paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
            <Icon name="close" size={22} color={colors.grey2} />
          </TouchableOpacity>

          <Text style={styles.title}>Create a group</Text>

          <Text style={styles.fieldLabel}>Name *</Text>
          <TextInput
            style={[styles.input, { color: colors.primary3, borderColor: colors.grey4 }]}
            placeholder="My group"
            placeholderTextColor={colors.grey3}
            value={form.name}
            onChangeText={(name) => setForm((f) => ({ ...f, name }))}
          />
          <Text style={styles.fieldLabel}>About</Text>
          <TextInput
            style={[
              styles.input,
              styles.descriptionInput,
              { color: colors.primary3, borderColor: colors.grey4 },
            ]}
            placeholder="Optional description"
            placeholderTextColor={colors.grey3}
            value={form.about}
            multiline
            onChangeText={(about) => setForm((f) => ({ ...f, about }))}
          />
          <Text style={styles.fieldLabel}>Picture URL</Text>
          <TextInput
            style={[styles.input, { color: colors.primary3, borderColor: colors.grey4 }]}
            placeholder="https://..."
            placeholderTextColor={colors.grey3}
            autoCapitalize="none"
            value={form.picture}
            onChangeText={(picture) => setForm((f) => ({ ...f, picture }))}
          />
          <Button
            title={creating ? "Creating..." : "Create group"}
            onPress={onCreate}
            disabled={creating || !userPublicKey}
            buttonStyle={{ marginTop: 16 }}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    descriptionInput: { minHeight: 56 },
    backdrop: {
      flex: 1,
      backgroundColor: sg.sheet.scrim,
    },
    sheet: {
      backgroundColor: sg.nameCard.field.fill,
      borderTopLeftRadius: sg.sheet.surface.radius,
      borderTopRightRadius: sg.sheet.surface.radius,
      paddingTop: sg.space.lg,
      paddingHorizontal: sg.space.page,
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: sg.row.avatarFill,
      alignSelf: "center",
      marginBottom: sg.space.lg,
    },
    closeBtn: {
      minWidth: sg.size.headerButton,
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
      position: "absolute",
      top: 16,
      right: 20,
      zIndex: 1,
    },
    title: {
      fontSize: sg.type.button.size,
      fontFamily: sg.font.bold,
      color: sg.color.text,
      marginBottom: sg.space.sm,
    },
    fieldLabel: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      marginTop: sg.space.lg,
      marginBottom: sg.space.xs,
    },
    input: {
      minHeight: sg.size.headerButton,
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: sg.space.md,
      paddingVertical: sg.space.sm,
      fontSize: sg.type.rowTitle.size,
    },
  }
})
