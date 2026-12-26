import React from "react"
import { Pressable, Text, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"

// The same picture the Support chat shows in its own header.
import SupportPicture from "@app/assets/images/Flash-Mascot.png"
import { useOpenSupportChat } from "@app/hooks/use-open-support-chat"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Rumor } from "@app/utils/nostr"

import { useChatContext } from "../chatContext"
import { formatRelativeTime, messagePreview, useLastMessage } from "../historyListItem"
import { useStyles } from "../style"
import { ChatAvatar } from "./ChatAvatar"

type Props = {
  /** The user's private conversation with Flash Support, once their key is known. */
  groupId: string | undefined
  groups: Map<string, Rumor[]>
}

/**
 * Flash Support, pinned first in the inbox: the user's private conversation
 * with support, opened the way every other Support entry opens it. With
 * messages it reads like any conversation row (newest message, its time, the
 * unread dot); without, it says it is pinned.
 */
export const SupportRow: React.FC<Props> = ({ groupId, groups }) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { profileMap } = useChatContext()
  const openSupportChat = useOpenSupportChat()
  const { lastRumor, hasUnread } = useLastMessage(groupId, groups)
  const name = LL.ChatScreen.supportGroupName()

  return (
    <Pressable
      onPress={openSupportChat}
      style={({ pressed }) => [styles.historyRow, pressed && styles.pressed]}
      accessibilityRole="button"
      testID="inbox-support"
    >
      <ChatAvatar name={name} fallback={SupportPicture} />
      <View style={styles.historyText}>
        <View style={styles.listItemHeader}>
          <View style={styles.nameColumn}>
            <Text style={styles.itemText} numberOfLines={1}>
              {name}
            </Text>
          </View>
          {lastRumor && (
            <Text style={styles.timestamp}>
              {formatRelativeTime(lastRumor.created_at)}
            </Text>
          )}
        </View>
        <Text style={styles.messageText} numberOfLines={1}>
          {lastRumor ? messagePreview(lastRumor, profileMap) : LL.ChatScreen.pinned()}
        </Text>
      </View>
      {hasUnread && <View style={styles.unreadIndicator} testID="inbox-support-unread" />}
      <Icon name="pin" size={14} color={sg.color.textMuted} />
    </Pressable>
  )
}
