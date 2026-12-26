import { useStyles } from "./style"
import { Pressable, Text, View } from "react-native"
import { nip19 } from "nostr-tools"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { ChatStackParamList } from "@app/navigation/stack-param-lists"
import { useCallback, useState } from "react"
import { useChatContext } from "./chatContext"
import { Rumor } from "@app/utils/nostr"
import { getLastSeen } from "./utils"
import Icon from "react-native-vector-icons/Ionicons"
import { useI18nContext } from "@app/i18n/i18n-react"
import { ChatAvatar } from "./inbox/ChatAvatar"

interface HistoryListItemProps {
  item: string
  groups: Map<string, Rumor[]>
  /**
   * A message request (a stranger the user has not answered): the row shows a
   * neutral placeholder instead of the sender's picture, and no message
   * preview, so nothing the sender chose is shown until the user opens it.
   */
  isRequest?: boolean
}

export function formatRelativeTime(createdAt: number): string {
  const now = Math.floor(Date.now() / 1000)
  const diff = now - createdAt
  if (diff < 60) return "now"
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 172800) return "Yesterday"
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`
  return new Date(createdAt * 1000).toLocaleDateString([], {
    month: "short",
    day: "numeric",
  })
}

/**
 * A conversation's newest message, and whether the user has yet to read it.
 * Without a conversation id there is neither.
 */
export const useLastMessage = (
  groupId: string | undefined,
  groups: Map<string, Rumor[]>,
) => {
  const [hasUnread, setHasUnread] = useState(false)

  // A reduce, not a sort: sorting would reorder the shared array in place,
  // on every render of every row.
  const lastRumor = ((groupId && groups.get(groupId)) || []).reduce<Rumor | undefined>(
    (newest, r) => (!newest || r.created_at > newest.created_at ? r : newest),
    undefined,
  )

  useFocusEffect(
    useCallback(() => {
      const checkUnreadStatus = async () => {
        const lastSeen = groupId ? await getLastSeen(groupId) : 0
        if (lastRumor && (!lastSeen || lastSeen < lastRumor.created_at)) {
          setHasUnread(true)
        } else {
          setHasUnread(false)
        }
      }
      checkUnreadStatus()
    }, [groupId, lastRumor?.id]),
  )

  return { lastRumor, hasUnread }
}

/** The line under a conversation's name: who wrote the message, and its start. */
export const messagePreview = (rumor: Rumor, profileMap?: Map<string, NostrProfile>) =>
  (profileMap?.get(rumor.pubkey)?.name ||
    profileMap?.get(rumor.pubkey)?.nip05 ||
    profileMap?.get(rumor.pubkey)?.username ||
    nip19.npubEncode(rumor.pubkey).slice(0, 9)) +
  ": " +
  rumor.content.replace(/\s+/g, " ").slice(0, 55) +
  (rumor.content.length > 45 ? "..." : "")

export const HistoryListItem: React.FC<HistoryListItemProps> = ({
  item,
  groups,
  isRequest = false,
}) => {
  // The profiles are fetched once for the whole list by the screen that shows
  // it (ChatInbox), not by each row.
  const { profileMap, userPublicKey } = useChatContext()
  const { LL } = useI18nContext()
  const { lastRumor, hasUnread } = useLastMessage(item, groups)

  const userPublicKeyVal = userPublicKey || ""
  const selfNote = item.split(",").length === 1

  const navigation = useNavigation<StackNavigationProp<ChatStackParamList, "chatList">>()
  const styles = useStyles()

  return (
    <Pressable
      key={item}
      onPress={() =>
        navigation.navigate("messages", {
          groupId: item,
        })
      }
      style={({ pressed }) => [styles.historyRow, pressed && styles.pressed]}
      accessibilityRole="button"
      testID={isRequest ? `message-request-${item}` : `conversation-${item}`}
    >
      <View style={styles.avatarRow}>
        {isRequest && (
          <View style={styles.requestAvatar} testID="message-request-avatar">
            <Icon name="person" size={20} style={styles.requestAvatarIcon} />
          </View>
        )}
        {!isRequest &&
          item
            .split(",")
            .filter((p) => p !== userPublicKeyVal)
            .slice(0, 3)
            .map((p) => {
              const profile = profileMap?.get(p)
              return (
                <ChatAvatar
                  key={p}
                  uri={profile?.picture}
                  name={profile?.name || profile?.username || profile?.nip05}
                />
              )
            })}
        {selfNote && <ChatAvatar name={LL.ChatScreen.noteToSelf()} />}
      </View>

      {/* Names and last message */}
      <View style={styles.historyText}>
        <View style={styles.listItemHeader}>
          <View style={styles.nameColumn}>
            <View style={styles.nameRow}>
              <Text style={styles.itemText}>
                {item
                  .split(",")
                  .filter((p) => p !== userPublicKeyVal)
                  .map((pubkey) => {
                    const profile = profileMap?.get(pubkey)
                    return (
                      profile?.nip05 ||
                      profile?.name ||
                      profile?.username ||
                      nip19.npubEncode(pubkey).slice(0, 9) + ".."
                    )
                  })
                  .join(", ")}
              </Text>
              {selfNote && (
                <>
                  <Text style={styles.selfNoteText}>{LL.ChatScreen.noteToSelf()}</Text>
                  <Icon
                    name="checkmark-done-circle-outline"
                    size={20}
                    style={styles.verifiedIcon}
                  />
                </>
              )}
            </View>
          </View>
          {lastRumor && (
            <Text style={styles.timestamp}>
              {formatRelativeTime(lastRumor.created_at)}
            </Text>
          )}
        </View>

        {lastRumor && !isRequest && (
          <Text style={styles.messageText} numberOfLines={1}>
            {messagePreview(lastRumor, profileMap)}
          </Text>
        )}
      </View>

      {/* Unread indicator */}
      {hasUnread && <View style={styles.unreadIndicator} />}
    </Pressable>
  )
}
