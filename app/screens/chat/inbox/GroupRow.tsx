import React, { useCallback, useMemo, useState } from "react"
import { Pressable, Text, View } from "react-native"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { nip19 } from "nostr-tools"

import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

import { useChatContext } from "../chatContext"
import { useHidden, useVisibleMessages } from "../GroupChat/hidden-messages"
import { useGroupRoom } from "../GroupChat/use-group-room"
import { useRoomUnread } from "../GroupChat/use-room-unread"
import { formatRelativeTime } from "../historyListItem"
import { useStyles } from "../style"
import { useFetchProfiles } from "../use-fetch-profiles"
import { ChatAvatar } from "./ChatAvatar"
import { profileNameOf } from "./inbox-rows"

/** More than one line of any phone holds; the row cuts the rest off. */
const PREVIEW_LENGTH = 100

/**
 * The group chat room in the inbox: its newest message, the time of it, and a
 * dot while it is unread. The room is connected only while the inbox is the
 * screen in front. Shown by the inbox only while there is group chat.
 */
export const GroupRow: React.FC = () => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { profileMap, userPublicKey } = useChatContext()

  const [focused, setFocused] = useState(false)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )

  const { room, state } = useGroupRoom(focused)
  const [newest] = useVisibleMessages(state.messages, useHidden(userPublicKey))
  const hasUnread = useRoomUnread(room, newest)
  const authorId = newest?.authorId
  useFetchProfiles(useMemo(() => (authorId ? [authorId] : []), [authorId]))

  const author =
    authorId &&
    (profileNameOf(profileMap.get(authorId)) || nip19.npubEncode(authorId).slice(0, 10))

  const name = state.details.name ?? LL.GroupChat.name()
  return (
    <Pressable
      onPress={() => navigation.navigate("Nip29GroupChat")}
      style={({ pressed }) => [styles.historyRow, pressed && styles.pressed]}
      accessibilityRole="button"
      testID="inbox-group"
    >
      <ChatAvatar uri={state.details.picture} name={name} />
      <View style={styles.historyText}>
        <View style={styles.listItemHeader}>
          <View style={styles.nameColumn}>
            <Text style={styles.itemText} numberOfLines={1}>
              {name}
            </Text>
          </View>
          {newest && (
            <Text style={styles.timestamp}>{formatRelativeTime(newest.createdAt)}</Text>
          )}
        </View>
        <Text style={styles.messageText} numberOfLines={1}>
          {newest
            ? `${author}: ${newest.text.replace(/\s+/g, " ").slice(0, PREVIEW_LENGTH)}`
            : LL.GroupChat.rowHint()}
        </Text>
      </View>
      {hasUnread && <View style={styles.unreadIndicator} testID="inbox-group-unread" />}
    </Pressable>
  )
}
