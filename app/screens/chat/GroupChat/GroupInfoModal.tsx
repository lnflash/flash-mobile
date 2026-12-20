import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useEffect, useState } from "react"
import {
  Modal,
  View,
  Image,
  ScrollView,
  TouchableOpacity,
  TouchableWithoutFeedback,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from "react-native"
import { Text, makeStyles, useTheme, Button } from "@rneui/themed"
import Icon from "react-native-vector-icons/Ionicons"
import { nip19 } from "nostr-tools"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useNostrGroupChat } from "./GroupChatProvider"
import { GroupMembersModal } from "./GroupMembersModal"

const DEFAULT_AVATAR =
  "https://pfp.nostr.build/520649f789e06c2a3912765c0081584951e91e3b5f3366d2ae08501162a5083b.jpg"

type Props = {
  visible: boolean
  onClose: () => void
  groupMetadata: { name?: string; about?: string; picture?: string }
  adminList: string[]
  // pubkey -> roles (king/bishop) from the relay's 39001 event.
  roleMap?: Map<string, string[]>
  memberCount: number
  profileMap: Map<string, any>
  isAdmin: boolean
}

export const GroupInfoModal: React.FC<Props> = ({
  visible,
  onClose,
  groupMetadata,
  adminList,
  roleMap,
  memberCount,
  profileMap,
  isAdmin,
}) => {
  const styles = useStyles()
  const {
    theme: { colors },
  } = useTheme()
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  const { editMetadata } = useNostrGroupChat()

  const [editing, setEditing] = useState(false)
  const [membersVisible, setMembersVisible] = useState(false)
  const [form, setForm] = useState({
    name: groupMetadata.name || "",
    about: groupMetadata.about || "",
    picture: groupMetadata.picture || "",
  })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!editing) {
      setForm({
        name: groupMetadata.name || "",
        about: groupMetadata.about || "",
        picture: groupMetadata.picture || "",
      })
    }
  }, [groupMetadata.name, groupMetadata.about, groupMetadata.picture, editing])

  const onSave = async () => {
    try {
      setSaving(true)
      await editMetadata({
        name: form.name.trim(),
        about: form.about.trim(),
        picture: form.picture.trim(),
      })
      setEditing(false)
    } catch (e: any) {
      Alert.alert("Failed to update", e?.message || String(e))
    } finally {
      setSaving(false)
    }
  }

  const getDisplayName = (pubkey: string) => {
    const p = profileMap.get(pubkey)
    return p?.name || p?.username || nip19.npubEncode(pubkey).slice(0, 10) + "…"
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
        <View style={{ paddingBottom: insets.bottom + 16 }}>
          {/* Handle bar */}
          <View style={styles.handle} />

          {/* Close button */}
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={8}>
            <Icon name="close" size={22} color={colors.grey2} />
          </TouchableOpacity>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Group avatar + name */}
            <View style={styles.hero}>
              <Image
                source={
                  groupMetadata.picture
                    ? { uri: groupMetadata.picture }
                    : require("../../../assets/images/Flash-Mascot.png")
                }
                style={[styles.avatar, { borderColor: colors.primary }]}
              />
              <Text style={styles.groupName}>
                {groupMetadata.name || LL.ChatScreen.supportGroupName()}
              </Text>
              {groupMetadata.about ? (
                <Text style={styles.groupAbout}>{groupMetadata.about}</Text>
              ) : null}
              <TouchableOpacity
                style={styles.memberBadge}
                activeOpacity={0.7}
                onPress={() => setMembersVisible(true)}
              >
                <Icon name="people-outline" size={14} color={colors.primary} />
                <Text style={[styles.memberCount, { color: colors.primary }]}>
                  {memberCount} {memberCount === 1 ? "member" : "members"}
                </Text>
                <Icon name="chevron-forward" size={14} color={colors.primary} />
              </TouchableOpacity>
              {isAdmin && (
                <View
                  style={[styles.adminBadge, { backgroundColor: colors.primary + "22" }]}
                >
                  <Icon
                    name="shield-checkmark-outline"
                    size={13}
                    color={colors.primary}
                  />
                  <Text style={[styles.adminBadgeText, { color: colors.primary }]}>
                    You are an admin
                  </Text>
                </View>
              )}
              {isAdmin && !editing && (
                <TouchableOpacity
                  style={[styles.editBtn, { borderColor: colors.primary }]}
                  onPress={() => setEditing(true)}
                >
                  <Icon name="create-outline" size={14} color={colors.primary} />
                  <Text style={[styles.editBtnText, { color: colors.primary }]}>
                    Edit metadata
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {editing && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Edit metadata</Text>
                <Text style={styles.fieldLabel}>Name</Text>
                <TextInput
                  style={[
                    styles.input,
                    { color: colors.primary3, borderColor: colors.grey4 },
                  ]}
                  placeholder="Group name"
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
                  placeholder="Description"
                  placeholderTextColor={colors.grey3}
                  multiline
                  value={form.about}
                  onChangeText={(about) => setForm((f) => ({ ...f, about }))}
                />
                <Text style={styles.fieldLabel}>Picture URL</Text>
                <TextInput
                  style={[
                    styles.input,
                    { color: colors.primary3, borderColor: colors.grey4 },
                  ]}
                  placeholder="https://..."
                  placeholderTextColor={colors.grey3}
                  autoCapitalize="none"
                  value={form.picture}
                  onChangeText={(picture) => setForm((f) => ({ ...f, picture }))}
                />
                <View style={styles.editActionsRow}>
                  <Button
                    title="Cancel"
                    type="outline"
                    onPress={() => setEditing(false)}
                    containerStyle={styles.cancelButton}
                  />
                  <Button
                    title={saving ? "Saving..." : "Save"}
                    onPress={onSave}
                    disabled={saving}
                    containerStyle={styles.saveButton}
                  />
                </View>
              </View>
            )}

            {/* Admins section */}
            {adminList.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Admins</Text>
                {adminList.map((pubkey) => {
                  const profile = profileMap.get(pubkey)
                  const roles = roleMap?.get(pubkey) ?? []
                  const roleLabel = roles.length ? roles.join(", ") : "admin"
                  return (
                    <View key={pubkey} style={styles.memberRow}>
                      <Image
                        source={{ uri: profile?.picture || DEFAULT_AVATAR }}
                        style={styles.memberAvatar}
                      />
                      <View style={styles.memberInfo}>
                        <Text style={styles.memberName}>{getDisplayName(pubkey)}</Text>
                        {profile?.nip05 && (
                          <Text style={styles.memberNip05}>{profile.nip05}</Text>
                        )}
                      </View>
                      <View
                        style={[
                          styles.adminTag,
                          { backgroundColor: colors.primary + "22" },
                        ]}
                      >
                        <Icon
                          name="shield-checkmark-outline"
                          size={12}
                          color={colors.primary}
                        />
                        <Text
                          style={[
                            styles.adminTagText,
                            styles.capitalize,
                            { color: colors.primary },
                          ]}
                        >
                          {roleLabel}
                        </Text>
                      </View>
                    </View>
                  )
                })}
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <GroupMembersModal
        visible={membersVisible}
        onClose={() => setMembersVisible(false)}
        profileMap={profileMap}
      />
    </Modal>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    descriptionInput: { minHeight: 56 },
    cancelButton: { flex: 1, marginRight: 6 },
    saveButton: { flex: 1, marginLeft: 6 },
    capitalize: { textTransform: "capitalize" },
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
      maxHeight: "75%",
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
    hero: {
      alignItems: "center",
      paddingTop: sg.space.sm,
      paddingBottom: sg.space.page,
      borderBottomWidth: 0.5,
      borderBottomColor: sg.color.divider,
      marginBottom: sg.space.xl,
    },
    avatar: {
      width: 80,
      height: 80,
      borderRadius: 40,
      borderWidth: 2,
      marginBottom: sg.space.lg,
    },
    groupName: {
      fontSize: 20,
      fontFamily: sg.font.bold,
      color: sg.color.text,
      textAlign: "center",
    },
    groupAbout: {
      fontSize: sg.type.rowTitle.size,
      color: sg.color.textMuted,
      textAlign: "center",
      marginTop: sg.space.tight,
      lineHeight: 20,
    },
    memberBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.xs,
      marginTop: sg.space.md,
    },
    memberCount: {
      fontSize: sg.type.rowTitle.size,
      fontFamily: sg.font.medium,
    },
    adminBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.xs,
      marginTop: sg.space.sm,
      paddingHorizontal: sg.space.md,
      paddingVertical: sg.space.xs,
      borderRadius: 12,
    },
    adminBadgeText: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
    },
    section: {
      marginBottom: 24,
    },
    sectionTitle: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
      color: sg.color.textMuted,
      textTransform: "uppercase",
      letterSpacing: 0.8,
      marginBottom: sg.space.md,
    },
    memberRow: {
      minHeight: sg.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: sg.space.sm,
      borderBottomWidth: 0.5,
      borderBottomColor: sg.color.divider,
    },
    memberAvatar: {
      width: 40,
      height: 40,
      borderRadius: 20,
      marginRight: sg.space.lg,
    },
    memberInfo: {
      flex: 1,
    },
    memberName: {
      fontSize: sg.type.label.size,
      fontFamily: sg.font.medium,
      color: sg.color.text,
    },
    memberNip05: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      marginTop: 1,
    },
    adminTag: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      paddingHorizontal: sg.space.sm,
      paddingVertical: 3,
      borderRadius: 10,
    },
    adminTagText: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
    },
    editBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.xs,
      marginTop: sg.space.md,
      paddingHorizontal: sg.space.md,
      paddingVertical: 5,
      borderRadius: 12,
      borderWidth: 1,
    },
    editBtnText: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
    },
    fieldLabel: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      marginTop: sg.space.md,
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
    editActionsRow: {
      flexDirection: "row",
      marginTop: sg.space.lg,
    },
    devToolsBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.sm,
      paddingVertical: sg.space.md,
      paddingHorizontal: sg.space.lg,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: sg.color.divider,
      marginBottom: sg.space.xl,
    },
    devToolsText: {
      flex: 1,
      fontSize: sg.type.rowTitle.size,
      fontFamily: sg.font.semibold,
    },
  }
})
