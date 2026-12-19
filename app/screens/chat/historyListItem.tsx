import { useStyles } from "./style"
import { Image, Pressable, Text, View } from "react-native"
import { nip19, Event } from "nostr-tools"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { ChatStackParamList } from "@app/navigation/stack-param-lists"
import { useCallback, useEffect, useState } from "react"
import { useChatContext } from "./chatContext"
import { Rumor } from "@app/utils/nostr"
import { getLastSeen } from "./utils"
import Icon from "react-native-vector-icons/Ionicons"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"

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

function formatRelativeTime(createdAt: number): string {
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

export const HistoryListItem: React.FC<HistoryListItemProps> = ({
  item,
  groups,
  isRequest = false,
}) => {
  const { profileMap, addEventToProfiles, userPublicKey } = useChatContext()
  const [hasUnread, setHasUnread] = useState(false)
  const [subscribedPubkeys, setSubscribedPubkeys] = useState<Set<string>>(new Set())

  const userPublicKeyVal = userPublicKey || ""
  const selfNote = item.split(",").length === 1

  const navigation = useNavigation<StackNavigationProp<ChatStackParamList, "chatList">>()
  const styles = useStyles()

  // A reduce, not a sort: sorting would reorder the shared array in place,
  // on every render of every row.
  const lastRumor = (groups.get(item) || []).reduce<Rumor | undefined>(
    (newest, r) => (!newest || r.created_at > newest.created_at ? r : newest),
    undefined,
  )

  useEffect(() => {
    const pubkeys = item
      .split(",")
      .filter((p) => !profileMap?.get(p) && !subscribedPubkeys.has(p))
    if (pubkeys.length === 0) return

    pubkeys.forEach((pubkey) => subscribedPubkeys.add(pubkey))
    setSubscribedPubkeys(new Set(subscribedPubkeys))

    nostrRuntime.ensureSubscription(
      `historyProfile:${pubkeys.join(",")}`,
      { kinds: [0], authors: pubkeys },
      (event: Event) => {
        addEventToProfiles(event)
      },
    )
  }, [profileMap, subscribedPubkeys, item])

  useFocusEffect(
    useCallback(() => {
      const checkUnreadStatus = async () => {
        const lastSeen = await getLastSeen(item)
        if (lastRumor && (!lastSeen || lastSeen < lastRumor.created_at)) {
          setHasUnread(true)
        } else {
          setHasUnread(false)
        }
      }
      checkUnreadStatus()
    }, [item, lastRumor?.id]),
  )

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
        {/* Profile Images */}
        {!isRequest &&
          item
            .split(",")
            .filter((p) => p !== userPublicKeyVal)
            .map((p) => (
              <Image
                key={p}
                source={{
                  uri:
                    profileMap?.get(p)?.picture ||
                    "https://pfp.nostr.build/520649f789e06c2a3912765c0081584951e91e3b5f3366d2ae08501162a5083b.jpg",
                }}
                style={styles.profilePicture}
              />
            ))}

        {selfNote && (
          <Image
            key="self-note-image"
            source={{
              uri: "https://cdn.pixabay.com/photo/2016/07/29/21/39/school-1555899_960_720.png",
            }}
            style={styles.selfNotePicture}
          />
        )}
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
                  <Text style={styles.selfNoteText}>Note to Self</Text>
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
            {(profileMap?.get(lastRumor.pubkey)?.name ||
              profileMap?.get(lastRumor.pubkey)?.nip05 ||
              profileMap?.get(lastRumor.pubkey)?.username ||
              nip19.npubEncode(lastRumor.pubkey).slice(0, 9)) + ": "}
            {lastRumor.content.replace(/\s+/g, " ").slice(0, 55)}
            {lastRumor.content.length > 45 ? "..." : ""}
          </Text>
        )}
      </View>

      {/* Unread indicator */}
      {hasUnread && <View style={styles.unreadIndicator} />}
    </Pressable>
  )
}
