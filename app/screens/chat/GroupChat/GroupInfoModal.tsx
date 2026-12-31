import React from "react"
import { Modal, Pressable, ScrollView, View } from "react-native"
import { Text, makeStyles } from "@rneui/themed"
import { nip19 } from "nostr-tools"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Icon from "react-native-vector-icons/Ionicons"

import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { useChatContext } from "../chatContext"
import { ChatAvatar } from "../inbox/ChatAvatar"
import { profileNameOf } from "../inbox/inbox-rows"
import type { GroupRoom, RoomState } from "./group-room"
import { Hidden, showEverything } from "./hidden-messages"

type Props = {
  visible: boolean
  onClose: () => void
  room: GroupRoom
  state: RoomState
  hidden: Hidden | undefined
}

/**
 * What the room is and which of the people in it are Flash. There is no list
 * of customers: the server does not give one out.
 */
export const GroupInfoModal: React.FC<Props> = ({
  visible,
  onClose,
  room,
  state: { details, staff },
  hidden,
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const insets = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const { profileMap } = useChatContext()
  const name = details.name ?? LL.GroupChat.name()
  const hasHidden = Boolean(hidden && hidden.messages.length + hidden.people.length > 0)

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + sg.space.lg }]}>
        <Pressable
          style={styles.close}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={LL.common.close()}
          testID="group-info-close"
        >
          <Icon name="close" size={24} color={sg.color.textMuted} />
        </Pressable>
        <ScrollView showsVerticalScrollIndicator={false}>
          <View style={styles.hero}>
            <ChatAvatar uri={details.picture} name={name} size={80} />
            <Text style={styles.name}>{name}</Text>
            {details.about ? <Text style={styles.about}>{details.about}</Text> : null}
          </View>

          {staff.size > 0 ? (
            <Text style={styles.sectionTitle}>{LL.GroupChat.flashTeam()}</Text>
          ) : null}
          {Array.from(staff.keys()).map((pubkey) => {
            const profile = profileMap.get(pubkey)
            const person =
              profileNameOf(profile) || `${nip19.npubEncode(pubkey).slice(0, 12)}…`
            return (
              <View key={pubkey} style={styles.person} testID={`group-staff-${pubkey}`}>
                <ChatAvatar uri={profile?.picture} name={person} />
                <Text style={styles.personName} numberOfLines={1}>
                  {person}
                </Text>
              </View>
            )
          })}

          {hasHidden ? (
            <Pressable
              onPress={() => showEverything(room.userPublicKey)}
              style={styles.person}
              accessibilityRole="button"
              testID="group-show-hidden"
            >
              <Icon name="eye-outline" size={20} color={sg.color.textMuted} />
              <Text style={styles.personName}>{LL.GroupChat.showHidden()}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    backdrop: { flex: 1, backgroundColor: sg.sheet.scrim },
    sheet: {
      maxHeight: "75%",
      backgroundColor: sg.nameCard.field.fill,
      borderTopLeftRadius: sg.sheet.surface.radius,
      borderTopRightRadius: sg.sheet.surface.radius,
      paddingHorizontal: sg.space.page,
    },
    close: {
      alignSelf: "flex-end",
      minWidth: sg.size.headerButton,
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    hero: { alignItems: "center", gap: sg.space.sm, paddingBottom: sg.space.page },
    name: {
      fontSize: 20,
      fontFamily: sg.font.bold,
      color: sg.color.text,
      textAlign: "center",
    },
    about: {
      fontSize: sg.type.rowTitle.size,
      lineHeight: 20,
      fontFamily: sg.font.regular,
      color: sg.color.textMuted,
      textAlign: "center",
    },
    sectionTitle: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
      color: sg.color.textMuted,
    },
    person: {
      minHeight: sg.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
    },
    personName: {
      flex: 1,
      fontSize: sg.type.label.size,
      fontFamily: sg.font.medium,
      color: sg.color.text,
    },
  }
})
