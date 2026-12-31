import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import React, { useRef, useState } from "react"
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  GestureResponderEvent,
  Modal,
  ScrollView,
} from "react-native"
import { Swipeable } from "react-native-gesture-handler"
import Icon from "react-native-vector-icons/Ionicons"
import { nip19 } from "nostr-tools"
import { Rumor, sendStateOf } from "@app/utils/nostr"
import { ChatAvatar } from "../inbox/ChatAvatar"
import { profileNameOf } from "../inbox/inbox-rows"
import { ReactionPicker } from "./ReactionPicker"
import type { ReactionEntry } from "../chatContext"
import { makeStyles, useTheme } from "@rneui/themed"
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import type { DeliveryInfo } from "@app/screens/chat/messages"

type Props = {
  rumor: Rumor
  isMe: boolean
  profileMap: Map<string, any>
  reactions: ReactionEntry[]
  parentRumor: Rumor | null
  /** Without it the message cannot be swiped to reply to. */
  onReply?: (rumor: Rumor) => void
  onReact: (emoji: string) => void
  isGroupChat?: boolean
  /** Shown beside the sender's name in a group: what they are there. */
  senderBadge?: string
  /**
   * The sender's picture is left out in a group of strangers: fetching it
   * would tell whoever hosts it who is reading.
   */
  hideSenderPicture?: boolean
  /** What a long press opens, in place of the reactions. */
  onOpenMenu?: () => void
  deliveryInfo?: DeliveryInfo
  /** Offered on a message of the user's own that no relay took. */
  onRetry?: () => void
}

const formatTime = (createdAt: number) =>
  new Date(createdAt * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })

// Only text its owner chose as a name: a profile is any JSON, and one whose
// name is not text must not take the screen down for everyone in the chat.
const nameOf = (pubkey: string, profileMap: Props["profileMap"]) =>
  profileNameOf(profileMap.get(pubkey)) || nip19.npubEncode(pubkey).slice(0, 10)

const MAX_AVATARS = 3
const AVATAR_SIZE = 32

function groupReactions(
  reactions: ReactionEntry[],
): { emoji: string; count: number; reactors: string[]; pending: boolean }[] {
  const map = new Map<string, { reactors: string[]; allPending: boolean }>()
  for (const r of reactions) {
    const entry = map.get(r.emoji) || { reactors: [], allPending: true }
    if (!entry.reactors.includes(r.reactor)) entry.reactors.push(r.reactor)
    if (!r.pending) entry.allPending = false
    map.set(r.emoji, entry)
  }
  return Array.from(map.entries()).map(([emoji, { reactors, allPending }]) => ({
    emoji,
    count: reactors.length,
    reactors,
    pending: allPending,
  }))
}

export const MessageBubble: React.FC<Props> = ({
  rumor,
  isMe,
  profileMap,
  reactions,
  parentRumor,
  onReply,
  onReact,
  isGroupChat = false,
  senderBadge,
  hideSenderPicture = false,
  onOpenMenu,
  deliveryInfo,
  onRetry,
}) => {
  const {
    theme: { colors },
  } = useTheme()
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const [pickerVisible, setPickerVisible] = useState(false)
  const [pickerPosition, setPickerPosition] = useState({ x: 0, y: 0 })
  const [deliveryModalVisible, setDeliveryModalVisible] = useState(false)
  const swipeableRef = useRef<Swipeable>(null)

  const senderProfile = profileMap.get(rumor.pubkey)
  const senderName = nameOf(rumor.pubkey, profileMap)

  const replyTag = rumor.tags.find((t) => t[0] === "e" && t[3] === "reply")
  const groupedReactions = groupReactions(reactions)

  const handleLongPress = (e: GestureResponderEvent) => {
    if (onOpenMenu) {
      onOpenMenu()
    } else {
      setPickerPosition({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })
      setPickerVisible(true)
    }
  }

  const renderRightActions = () => (
    <View style={styles.swipeAction}>
      <Icon name="return-down-back-outline" size={22} color={colors.grey3} />
    </View>
  )

  const renderLeftActions = () => (
    <View style={styles.swipeAction}>
      <Icon name="return-down-forward-outline" size={22} color={colors.grey3} />
    </View>
  )

  return (
    <>
      <Swipeable
        ref={swipeableRef}
        enabled={Boolean(onReply)}
        renderRightActions={isMe ? renderRightActions : undefined}
        renderLeftActions={!isMe ? renderLeftActions : undefined}
        onSwipeableOpen={() => {
          onReply?.(rumor)
          swipeableRef.current?.close()
        }}
        friction={2}
        rightThreshold={40}
        leftThreshold={40}
      >
        <View style={[styles.row, isMe ? styles.rowSent : styles.rowReceived]}>
          {/* Avatar for received messages in group chats */}
          {!isMe && isGroupChat && (
            <View style={styles.avatar}>
              <ChatAvatar
                uri={hideSenderPicture ? undefined : senderProfile?.picture}
                name={profileNameOf(senderProfile)}
                size={AVATAR_SIZE}
              />
            </View>
          )}

          <View
            style={[styles.bubbleWrapper, deliveryInfo?.pending && styles.bubblePending]}
          >
            {/* Sender name in group chats */}
            {!isMe && isGroupChat && (
              <View style={styles.senderRow}>
                <Text style={styles.senderName} numberOfLines={1}>
                  {senderName}
                </Text>
                {/* A shape of its own: nobody can write one into their name. */}
                {senderBadge ? (
                  <View style={styles.senderBadge}>
                    <Icon
                      name="shield-checkmark"
                      size={11}
                      color={sg.color.accentOnFill}
                    />
                    <Text style={styles.senderBadgeText}>{senderBadge}</Text>
                  </View>
                ) : null}
              </View>
            )}

            {/* Quoted reply preview */}
            {replyTag && parentRumor && (
              <View style={styles.replyPreview}>
                <Text style={styles.replyPreviewAuthor}>
                  {nameOf(parentRumor.pubkey, profileMap)}
                </Text>
                <Text style={styles.replyPreviewText} numberOfLines={1}>
                  {parentRumor.content}
                </Text>
              </View>
            )}

            <TouchableOpacity
              onLongPress={handleLongPress}
              activeOpacity={0.85}
              delayLongPress={400}
            >
              <View
                style={[
                  styles.bubble,
                  isMe
                    ? { backgroundColor: sg.tabBar.activeFill }
                    : { backgroundColor: sg.nameCard.field.fill },
                ]}
              >
                <View style={styles.bubbleRow}>
                  {sendStateOf(rumor) === "failed" && (
                    <GaloyIcon
                      name="warning"
                      size={16}
                      color="yellow"
                      style={styles.errorIcon}
                    />
                  )}
                  <Text style={[styles.messageText, isMe && styles.messageTextSent]}>
                    {rumor.content}
                  </Text>
                </View>
                <View style={styles.timestampRow}>
                  <Text style={[styles.timestamp, isMe && styles.timestampSent]}>
                    {formatTime(rumor.created_at)}
                  </Text>
                  {isMe && deliveryInfo && (
                    <TouchableOpacity
                      onPress={() => setDeliveryModalVisible(true)}
                      hitSlop={8}
                      style={styles.deliveryIcon}
                    >
                      {deliveryInfo.pending ? (
                        <Icon
                          name="time-outline"
                          size={11}
                          color="rgba(255,255,255,0.6)"
                        />
                      ) : deliveryInfo.results.some((r) => r.status === "accepted") ? (
                        <Icon
                          name="checkmark-done-outline"
                          size={11}
                          color="rgba(255,255,255,0.7)"
                        />
                      ) : (
                        <Icon
                          name="alert-circle-outline"
                          size={11}
                          color="rgba(255,200,0,0.9)"
                        />
                      )}
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </TouchableOpacity>

            {isMe && sendStateOf(rumor) === "failed" && onRetry ? (
              <TouchableOpacity
                onPress={onRetry}
                hitSlop={8}
                style={styles.retryRow}
                accessibilityRole="button"
                testID="message-retry"
              >
                <Text style={styles.retryText}>
                  {LL.ChatScreen.notSent()}{" "}
                  <Text style={styles.retryAction}>{LL.ChatScreen.retrySend()}</Text>
                </Text>
              </TouchableOpacity>
            ) : null}

            {/* Reaction pills */}
            {groupedReactions.length > 0 && (
              <View
                style={[
                  styles.reactionsRow,
                  isMe ? styles.reactionsRight : styles.reactionsLeft,
                ]}
              >
                {groupedReactions.map(({ emoji, count, reactors, pending }) => (
                  <View
                    key={emoji}
                    style={[styles.reactionPill, pending && styles.reactionPillPending]}
                  >
                    <Text style={styles.reactionEmoji}>{emoji}</Text>
                    {/* Reactor avatars (up to MAX_AVATARS) */}
                    <View style={styles.reactorAvatars}>
                      {reactors.slice(0, MAX_AVATARS).map((pubkey, i) => (
                        <Image
                          key={pubkey}
                          source={{
                            uri:
                              profileMap.get(pubkey)?.picture ||
                              "https://pfp.nostr.build/520649f789e06c2a3912765c0081584951e91e3b5f3366d2ae08501162a5083b.jpg",
                          }}
                          style={[styles.reactorAvatar, { marginLeft: i === 0 ? 4 : -6 }]}
                        />
                      ))}
                    </View>
                    {count > MAX_AVATARS && (
                      <Text style={styles.reactionCount}>+{count - MAX_AVATARS}</Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
      </Swipeable>

      <ReactionPicker
        visible={pickerVisible}
        onSelect={onReact}
        onClose={() => setPickerVisible(false)}
        position={pickerPosition}
      />

      {isMe && deliveryInfo && (
        <Modal
          visible={deliveryModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setDeliveryModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setDeliveryModalVisible(false)}
          >
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Delivery Status</Text>
              {deliveryInfo.pending ? (
                <Text style={styles.modalPending}>Sending…</Text>
              ) : deliveryInfo.results.length === 0 ? (
                <Text style={styles.modalPending}>No relay info available</Text>
              ) : (
                <ScrollView>
                  {deliveryInfo.results.map((r) => (
                    <View key={r.url} style={styles.relayRow}>
                      <Icon
                        name={
                          r.status === "accepted"
                            ? "checkmark-circle-outline"
                            : r.status === "timeout"
                            ? "timer-outline"
                            : "close-circle-outline"
                        }
                        size={16}
                        color={
                          r.status === "accepted"
                            ? "#4caf50"
                            : r.status === "timeout"
                            ? "#ff9800"
                            : "#f44336"
                        }
                        style={{ marginRight: 8 }}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.relayUrl} numberOfLines={1}>
                          {r.url.replace("wss://", "")}
                        </Text>
                        {r.error && r.status !== "accepted" && (
                          <Text style={styles.relayError} numberOfLines={2}>
                            {r.error}
                          </Text>
                        )}
                      </View>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>
          </TouchableOpacity>
        </Modal>
      )}
    </>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    row: {
      flexDirection: "row",
      marginVertical: 2,
      paddingHorizontal: sg.space.lg,
    },
    rowSent: {
      justifyContent: "flex-end",
    },
    rowReceived: {
      justifyContent: "flex-start",
    },
    avatar: {
      marginRight: sg.space.sm,
      alignSelf: "flex-end",
      marginBottom: sg.space.xs,
    },
    bubbleWrapper: {
      maxWidth: "75%",
    },
    bubblePending: {
      opacity: 0.5,
    },
    senderName: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
      color: sg.color.textMuted,
      flexShrink: 1,
      marginLeft: sg.space.xs,
    },
    senderRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.sm,
      marginBottom: 2,
    },
    senderBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.xs,
      paddingHorizontal: sg.space.sm,
      borderRadius: sg.space.sm,
      backgroundColor: sg.color.accent,
    },
    senderBadgeText: {
      fontSize: sg.type.handle.size,
      lineHeight: sg.type.caption.lineHeight,
      fontFamily: sg.font.semibold,
      color: sg.color.accentOnFill,
    },
    replyPreview: {
      backgroundColor: sg.row.avatarFill,
      borderLeftWidth: 3,
      borderLeftColor: sg.color.textMuted,
      borderRadius: 6,
      paddingHorizontal: sg.space.sm,
      paddingVertical: sg.space.xs,
      marginBottom: sg.space.xs,
    },
    replyPreviewAuthor: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    replyPreviewText: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
    },
    bubble: {
      borderRadius: sg.space.xl,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.sm,
    },
    bubbleRow: {
      flexDirection: "row",
      alignItems: "flex-start",
    },
    retryRow: {
      alignSelf: "flex-end",
      paddingVertical: sg.space.xs,
      paddingHorizontal: sg.space.sm,
    },
    retryText: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
    },
    retryAction: {
      fontFamily: sg.font.semibold,
      color: sg.color.accentText,
    },
    messageText: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      color: sg.color.text,
      flexShrink: 1,
    },
    messageTextSent: {
      color: sg.color.text,
    },
    timestamp: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      alignSelf: "flex-end",
    },
    timestampSent: {
      color: sg.color.textMuted,
    },
    errorIcon: {
      marginRight: sg.space.tight,
      marginTop: 2,
    },
    reactionsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      marginTop: 3,
      gap: sg.space.xs,
    },
    reactionsRight: {
      justifyContent: "flex-end",
    },
    reactionsLeft: {
      justifyContent: "flex-start",
    },
    reactionPill: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: sg.row.avatarFill,
      borderRadius: 12,
      paddingHorizontal: sg.space.tight,
      paddingVertical: 2,
    },
    reactionPillPending: {
      opacity: 0.45,
    },
    reactionEmoji: {
      fontSize: sg.type.rowTitle.size,
    },
    reactorAvatars: {
      flexDirection: "row",
      alignItems: "center",
    },
    reactorAvatar: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: sg.nameCard.field.fill,
    },
    reactionCount: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      marginLeft: sg.space.xs,
    },
    swipeAction: {
      justifyContent: "center",
      alignItems: "center",
      width: 60,
      paddingHorizontal: sg.space.lg,
    },
    timestampRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      marginTop: 2,
    },
    deliveryIcon: {
      marginLeft: 3,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: sg.sheet.scrim,
      justifyContent: "center",
      alignItems: "center",
      padding: 24,
    },
    modalCard: {
      backgroundColor: sg.color.page,
      borderRadius: 14,
      padding: sg.space.xl,
      width: "100%",
      maxHeight: 320,
    },
    modalTitle: {
      fontSize: sg.type.label.size,
      fontFamily: sg.font.bold,
      color: sg.color.text,
      marginBottom: sg.space.lg,
    },
    modalPending: {
      fontSize: sg.type.rowTitle.size,
      color: sg.color.textMuted,
      textAlign: "center",
      paddingVertical: sg.space.sm,
    },
    relayRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      paddingVertical: sg.space.tight,
      borderBottomWidth: 0.5,
      borderBottomColor: sg.color.divider,
    },
    relayUrl: {
      fontSize: sg.type.rowTitle.size,
      color: sg.color.text,
      fontFamily: sg.font.medium,
    },
    relayError: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      marginTop: 2,
    },
  }
})
