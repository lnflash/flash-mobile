import React, { useEffect, useMemo, useState } from "react"
import { Pressable, TouchableOpacity, View } from "react-native"
import Clipboard from "@react-native-clipboard/clipboard"
import { useNavigation } from "@react-navigation/native"
import type { StackNavigationProp, StackScreenProps } from "@react-navigation/stack"
import { Text, makeStyles } from "@rneui/themed"
import { FlatList } from "react-native-gesture-handler"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Icon from "react-native-vector-icons/Ionicons"

import { Screen } from "@app/components/screen"
import { Animated, useKeyboardPaddingStyle } from "@app/hooks/use-keyboard-padding"
import { useOpenSupportChat } from "@app/hooks/use-open-support-chat"
import { useI18nContext } from "@app/i18n/i18n-react"
import type { RootStackParamList } from "@app/navigation/stack-param-lists"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { Rumor, withSendState } from "@app/utils/nostr"
import { toastShow } from "@app/utils/toast"

import { useChatContext } from "../chatContext"
import { MessageBubble } from "../components/MessageBubble"
import { MessageInput } from "../components/MessageInput"
import { ChatAvatar } from "../inbox/ChatAvatar"
import { useFetchProfiles } from "../use-fetch-profiles"
import { updateLastSeen } from "../utils"
import { GroupInfoModal } from "./GroupInfoModal"
import type { GroupRoom, RoomState, ShownMessage } from "./group-room"
import { hideMessage, hidePerson, useHidden, useVisibleMessages } from "./hidden-messages"
import { MenuItem, MessageMenu } from "./MessageMenu"
import { canBanAuthor, canRemoveMessage } from "./protocol"
import { failureMessage, refusalMessage } from "./refusal-message"
import { useGroupRoom, useGroupServer } from "./use-group-room"
import { useReportMessage } from "./use-report-message"
import { roomReadKey } from "./use-room-unread"

type Navigation = StackNavigationProp<RootStackParamList>

/** Enough messages to fill a screen, so that scrolling can ask for older ones. */
const FILLS_A_SCREEN = 15
/** Tries that failed in a row before the screen says the room is out of reach. */
const SAY_UNREACHABLE_AFTER = 2

// The bubble the direct messages use takes their kind of message.
const toRumor = (message: ShownMessage): Rumor =>
  withSendState(
    {
      id: message.id,
      pubkey: message.authorId,
      content: message.text,
      // eslint-disable-next-line camelcase
      created_at: message.createdAt,
      kind: 9,
      tags: message.replyToId ? [["e", message.replyToId, "", "reply"]] : [],
    },
    message.sendState,
  )

/** Why the room has nothing new to show, and what the user can do about it. */
const RoomNotice: React.FC<{ room: GroupRoom; state: RoomState }> = ({ room, state }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  const navigation = useNavigation<Navigation>()
  const openSupport = useOpenSupportChat()
  const { status } = state

  if (status.phase === "connecting" && status.failures >= SAY_UNREACHABLE_AFTER) {
    return (
      <View style={styles.notice} testID="group-notice">
        <Text style={styles.noticeText}>{LL.GroupChat.keepsTrying()}</Text>
      </View>
    )
  }
  if (status.phase !== "refused") return null

  const { code } = status.refusal
  const action = (label: string, onPress: () => void, testID: string) => (
    <Pressable
      onPress={onPress}
      style={styles.noticeAction}
      accessibilityRole="button"
      testID={testID}
    >
      <Text style={styles.noticeActionText}>{label}</Text>
    </Pressable>
  )
  return (
    <View style={styles.notice} testID="group-notice">
      <Text style={styles.noticeText}>{refusalMessage(code, LL)}</Text>
      <View style={styles.noticeActions}>
        {code === "notLinked" || code === "signInFailed"
          ? action(
              LL.ChatScreen.chatSettings(),
              () => navigation.navigate("NostrSettingsScreen"),
              "group-notice-settings",
            )
          : null}
        {code === "notActive" || code === "banned" || code === "keyChanges"
          ? action(LL.GroupChat.messageSupport(), openSupport, "group-notice-support")
          : null}
        {action(LL.ChatScreen.retrySend(), () => room.retryNow(), "group-notice-retry")}
      </View>
    </View>
  )
}

const Room: React.FC<{ room: GroupRoom; state: RoomState }> = ({ room, state }) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  // Android: reanimated turns adjustResize off while the hook is mounted, so the
  // hook pads the composer above the keyboard; see app/hooks/use-keyboard-padding.ts.
  // Screen already pads insets.bottom. On Android 15+ the hook subtracts it from
  // the IME height; on 14 and older the reported height already leaves out the
  // navigation-bar band, so nothing is subtracted there.
  const composerPaddingStyle = useKeyboardPaddingStyle(insets.bottom)
  const navigation = useNavigation<Navigation>()
  const openSupport = useOpenSupportChat()
  const report = useReportMessage()
  const { profileMap } = useChatContext()

  const { details, staff, status } = state
  const me = room.userPublicKey
  const hidden = useHidden(me)
  const messages = useVisibleMessages(state.messages, hidden)
  const canPost = staff.has(me) || details.postingOpen

  const [replyTo, setReplyTo] = useState<Rumor | null>(null)
  const [infoVisible, setInfoVisible] = useState(false)
  const [menuFor, setMenuFor] = useState<ShownMessage | null>(null)

  const people = useMemo(
    () => [...staff.keys(), ...messages.map((message) => message.authorId)],
    [staff, messages],
  )
  const profilesSeen = useFetchProfiles(people)

  // A list that did not grow is not asked for more: with a page of nothing but
  // hidden messages the older ones would be out of reach.
  const loaded = state.messages.length
  const isReady = status.phase === "ready"
  useEffect(() => {
    if (hidden && isReady && messages.length < FILLS_A_SCREEN) room.loadOlder()
  }, [room, hidden, isReady, messages.length, loaded])

  const newestAt = messages[0]?.createdAt
  useEffect(() => {
    if (newestAt !== undefined) updateLastSeen(roomReadKey(room), newestAt)
  }, [room, newestAt])

  const say = (message: string, type: "error" | "success" = "success") =>
    toastShow({ message, currentTranslation: LL, type, autoHide: true })
  /** Runs something the server may refuse, and says why when it does. */
  const attempt = async (action: () => Promise<void>, done?: string) => {
    try {
      await action()
      if (done) say(done)
    } catch (error) {
      say(failureMessage(error, LL), "error")
    }
  }

  const byId = useMemo(
    () => new Map(messages.map((message) => [message.id, message])),
    [messages],
  )
  const parentOf = ({ replyToId }: ShownMessage): Rumor | null => {
    const parent = replyToId ? byId.get(replyToId) : undefined
    return parent ? toRumor(parent) : null
  }

  const reportAndHide = async (message: ShownMessage) => {
    if (!(await report(message))) {
      say(LL.GroupChat.reportFailed(), "error")
      return
    }
    await hideMessage(me, message.id)
    say(LL.GroupChat.reported())
  }

  const menuItems = (message: ShownMessage): MenuItem[] => {
    const items: (MenuItem | false)[] = [
      canPost &&
        !message.sendState && {
          key: "reply",
          label: LL.GroupChat.reply(),
          icon: "return-down-back-outline",
          onPress: () => setReplyTo(toRumor(message)),
        },
      {
        key: "copy",
        label: LL.GroupChat.copyText(),
        icon: "copy-outline",
        onPress: () => Clipboard.setString(message.text),
      },
      canRemoveMessage(message, me, staff) &&
        message.sendState !== "pending" && {
          key: "remove",
          label: LL.GroupChat.removeMessage(),
          icon: "trash-outline",
          // A failed one was never there for anyone else.
          question: message.sendState ? undefined : LL.GroupChat.removeMessageQuestion(),
          onPress: () => attempt(() => room.remove(message.id)),
        },
      canBanAuthor(message, me, staff) && {
        key: "ban",
        label: LL.GroupChat.removePerson(),
        icon: "person-remove-outline",
        question: LL.GroupChat.removePersonQuestion(),
        onPress: () =>
          attempt(() => room.ban(message.authorId), LL.GroupChat.personRemoved()),
      },
      message.authorId !== me && {
        key: "report",
        label: LL.GroupChat.report(),
        icon: "flag-outline",
        question: LL.GroupChat.reportQuestion(),
        onPress: () => reportAndHide(message),
      },
      message.authorId !== me && {
        key: "hide",
        label: LL.GroupChat.hideMessage(),
        icon: "eye-off-outline",
        onPress: () => hideMessage(me, message.id),
      },
      message.authorId !== me &&
        !staff.has(message.authorId) && {
          key: "hide-person",
          label: LL.GroupChat.hidePerson(),
          icon: "person-outline",
          onPress: () => hidePerson(me, message.authorId),
        },
    ]
    return items.filter((item): item is MenuItem => item !== false)
  }

  const name = details.name ?? LL.GroupChat.name()
  return (
    <Screen handlesKeyboard backgroundColor={sg.color.page}>
      {/* Status-bar offset comes from Screen's SafeAreaView on both platforms
          now (ENG-605); padding insets.top here as well would double it. */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={navigation.goBack}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel={LL.common.back()}
        >
          <Icon name="arrow-back-outline" size={24} color={sg.color.text} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerCenter}
          activeOpacity={0.7}
          onPress={() => setInfoVisible(true)}
          accessibilityRole="button"
          testID="group-info-open"
        >
          <ChatAvatar uri={details.picture} name={name} />
          <View style={styles.headerNames}>
            <Text style={styles.headerName} numberOfLines={1}>
              {name}
            </Text>
            {status.phase === "connecting" ? (
              <Text style={styles.headerDetail}>{LL.GroupChat.connecting()}</Text>
            ) : details.about ? (
              <Text style={styles.headerDetail} numberOfLines={1}>
                {details.about}
              </Text>
            ) : null}
          </View>
          <Icon name="information-circle-outline" size={22} color={sg.color.textMuted} />
        </TouchableOpacity>
      </View>

      <RoomNotice room={room} state={state} />

      <FlatList
        inverted
        data={messages}
        extraData={profilesSeen}
        keyExtractor={(message) => message.id}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        onEndReached={() => room.loadOlder()}
        onEndReachedThreshold={0.5}
        renderItem={({ item: message }) => (
          <MessageBubble
            rumor={toRumor(message)}
            isMe={message.authorId === me}
            profileMap={profileMap}
            reactions={[]}
            parentRumor={parentOf(message)}
            onReply={canPost && !message.sendState ? setReplyTo : undefined}
            onReact={() => undefined}
            isGroupChat
            senderBadge={
              staff.has(message.authorId) ? LL.GroupChat.flashTeam() : undefined
            }
            hideSenderPicture={!staff.has(message.authorId)}
            onOpenMenu={() => setMenuFor(message)}
            deliveryInfo={
              message.sendState === "pending" ? { pending: true, results: [] } : undefined
            }
            onRetry={() => attempt(() => room.resend(message.id))}
          />
        )}
        ListEmptyComponent={
          status.phase === "ready" ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{LL.ChatScreen.noMessagesYet()}</Text>
            </View>
          ) : null
        }
      />

      {canPost ? (
        <Animated.View style={composerPaddingStyle}>
          <MessageInput
            replyTo={replyTo}
            profileMap={profileMap}
            onCancelReply={() => setReplyTo(null)}
            onSend={(text, replyToId) => attempt(() => room.send(text, replyToId))}
          />
        </Animated.View>
      ) : (
        <View style={styles.readOnly} testID="group-read-only">
          <Text style={styles.readOnlyText}>{LL.GroupChat.staffOnly()}</Text>
          <Pressable
            onPress={openSupport}
            style={styles.noticeAction}
            accessibilityRole="button"
            testID="group-message-support"
          >
            <Text style={styles.noticeActionText}>{LL.GroupChat.messageSupport()}</Text>
          </Pressable>
        </View>
      )}

      <MessageMenu
        items={menuFor ? menuItems(menuFor) : []}
        onClose={() => setMenuFor(null)}
      />
      <GroupInfoModal
        visible={infoVisible}
        onClose={() => setInfoVisible(false)}
        room={room}
        state={state}
        hidden={hidden}
      />
    </Screen>
  )
}

/**
 * The group chat room. Reached while there is no group chat, or without a
 * chat key, it shows nothing, connects to nothing and leaves at once.
 */
export const GroupChatScreen: React.FC<
  StackScreenProps<RootStackParamList, "Nip29GroupChat">
> = ({ navigation }) => {
  const hasServer = useGroupServer() !== undefined
  const { room, state } = useGroupRoom(true)
  const canOpen = hasServer && room !== undefined

  useEffect(() => {
    if (canOpen) return
    if (navigation.canGoBack()) {
      navigation.goBack()
    } else {
      navigation.reset({ index: 0, routes: [{ name: "Primary" }] })
    }
  }, [canOpen, navigation])

  return canOpen ? <Room room={room} state={state} /> : null
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    header: {
      minHeight: sg.size.headerHeight,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: sg.space.lg,
      paddingBottom: sg.space.sm,
      borderBottomWidth: 0.5,
      borderBottomColor: sg.color.divider,
      backgroundColor: sg.nameCard.field.fill,
    },
    headerButton: {
      minWidth: sg.size.headerButton,
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    headerCenter: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.md,
      minHeight: sg.size.headerButton,
    },
    headerNames: { flex: 1, minWidth: 0 },
    headerName: {
      fontSize: sg.type.button.size,
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    headerDetail: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.regular,
      color: sg.color.textMuted,
    },
    notice: {
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.md,
      backgroundColor: sg.row.avatarFill,
    },
    noticeText: {
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      fontFamily: sg.font.regular,
      color: sg.color.text,
    },
    noticeActions: { flexDirection: "row", flexWrap: "wrap", gap: sg.space.xl },
    noticeAction: { minHeight: sg.size.headerButton, justifyContent: "center" },
    noticeActionText: {
      fontSize: sg.type.rowTitle.size,
      fontFamily: sg.font.semibold,
      color: sg.color.accentText,
    },
    list: { backgroundColor: sg.color.page },
    listContent: {
      paddingHorizontal: sg.space.xs,
      paddingVertical: sg.space.sm,
    },
    empty: { alignItems: "center", paddingVertical: sg.space.xxl },
    emptyText: {
      fontSize: sg.type.rowTitle.size,
      fontFamily: sg.font.regular,
      color: sg.color.textMuted,
    },
    readOnly: {
      alignItems: "center",
      paddingHorizontal: sg.space.page,
      paddingTop: sg.space.md,
      borderTopWidth: 0.5,
      borderTopColor: sg.color.divider,
    },
    readOnlyText: {
      fontSize: sg.type.rowTitle.size,
      fontFamily: sg.font.regular,
      color: sg.color.textMuted,
      textAlign: "center",
    },
  }
})
