import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useEffect, useRef, useState } from "react"
import { Alert, View, Image, TouchableOpacity } from "react-native"
import { makeStyles, useTheme, Text, Button } from "@rneui/themed"
import { Screen } from "../../../components/screen"
import { FlatList } from "react-native-gesture-handler"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import Icon from "react-native-vector-icons/Ionicons"
import type { StackScreenProps } from "@react-navigation/stack"
import type { RootStackParamList } from "../../../navigation/stack-param-lists"
import {
  useNostrGroupChat,
  GroupMessage,
  NostrGroupChatProvider,
} from "./GroupChatProvider"
import { useGroupRelayUrls } from "./useGroupRelayUrls"
import { useChatContext } from "../chatContext"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"
import { MessageInput } from "../components/MessageInput"
import { Animated, useKeyboardPaddingStyle } from "@app/hooks/use-keyboard-padding"
import { MessageBubble } from "../components/MessageBubble"
import { GroupInfoModal } from "./GroupInfoModal"
import { Rumor } from "@app/utils/nostr"

type SupportGroupChatScreenProps = StackScreenProps<RootStackParamList, "Nip29GroupChat">

const DEFAULT_AVATAR =
  "https://pfp.nostr.build/520649f789e06c2a3912765c0081584951e91e3b5f3366d2ae08501162a5083b.jpg"

function readProfilesFromStore(pubkeys: string[]): Map<string, any> {
  const map = new Map<string, any>()
  for (const pubkey of pubkeys) {
    const event = nostrRuntime.getEventStore().getLatest(`0:${pubkey}`)
    if (event) {
      try {
        map.set(pubkey, JSON.parse(event.content))
      } catch {}
    }
  }
  return map
}

// Convert a GroupMessage to a Rumor-compatible shape for MessageBubble
function toRumor(msg: GroupMessage): Rumor {
  const tags: string[][] = []
  if (msg.replyToId) tags.push(["e", msg.replyToId, "", "reply"])
  return {
    id: msg.id,
    pubkey: msg.authorId,
    content: msg.text,
    created_at: Math.floor(msg.createdAt / 1000),
    kind: 9,
    tags,
  }
}

const InnerGroupChat: React.FC = () => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const {
    theme: { colors, mode },
  } = useTheme()
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  // Android: reanimated turns adjustResize off while the hook is mounted, so the
  // hook pads the composer above the keyboard; see app/hooks/use-keyboard-padding.ts.
  // Screen already pads insets.bottom. On Android 15+ the hook subtracts it from
  // the IME height; on 14 and older the reported height already leaves out the
  // navigation-bar band, so nothing is subtracted there.
  const composerPaddingStyle = useKeyboardPaddingStyle(insets.bottom)
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const {
    messages,
    isMember,
    isAdmin,
    canModerate,
    isKing,
    adminList,
    roleMap,
    knownMembers,
    sendMessage,
    requestJoin,
    removeMessage,
    removeMember,
    setRole,
    groupMetadata,
  } = useNostrGroupChat()
  const { userPublicKey } = useChatContext()
  const [replyTo, setReplyTo] = useState<Rumor | null>(null)
  const [infoVisible, setInfoVisible] = useState(false)

  // Profile loading via EventStore (same pattern as messages.tsx)
  const subscribedPubkeys = useRef<Set<string>>(new Set())
  const [profileMap, setProfileMap] = useState<Map<string, any>>(new Map())

  useEffect(() => {
    const unsubStore = nostrRuntime.getEventStore().subscribe(() => {
      const pubkeys = Array.from(subscribedPubkeys.current)
      setProfileMap(readProfilesFromStore(pubkeys))
    })
    return () => {
      unsubStore()
    }
  }, [])

  // Subscribe to profiles for any new authors/members/admins we haven't seen yet
  useEffect(() => {
    const candidates = [
      ...messages.filter((m) => !m.isSystem).map((m) => m.authorId),
      ...knownMembers,
      ...adminList,
    ]
    const newPubkeys = candidates.filter(
      (id, i, arr) => !subscribedPubkeys.current.has(id) && arr.indexOf(id) === i,
    )

    if (newPubkeys.length === 0) return

    newPubkeys.forEach((pk) => subscribedPubkeys.current.add(pk))

    nostrRuntime.ensureSubscription(
      `groupProfiles:${[...subscribedPubkeys.current].sort().join(",")}`,
      { kinds: [0], authors: [...subscribedPubkeys.current] },
    )

    setProfileMap(readProfilesFromStore([...subscribedPubkeys.current]))
  }, [messages, knownMembers, adminList])

  const chatBg = mode === "dark" ? "#0e1a16" : "#eef5f2"

  const handleAdminPress = (msg: GroupMessage) => {
    const isOwnMessage = msg.authorId === userPublicKey
    const targetIsAdmin = adminList.includes(msg.authorId)
    const options: {
      text: string
      onPress: () => void
      style?: "destructive" | "cancel"
    }[] = []

    // Delete is available to any moderator (king or bishop).
    if (canModerate) {
      options.push({
        text: "Delete Message",
        style: "destructive",
        onPress: () => removeMessage(msg.id),
      })
    }

    if (!isOwnMessage) {
      // Removing users and promoting roles are king-only actions.
      if (isKing) {
        options.push({
          text: "Remove User",
          style: "destructive",
          onPress: () => {
            Alert.alert("Remove User", "Remove this user from the group?", [
              { text: "Cancel", style: "cancel" },
              {
                text: "Remove",
                style: "destructive",
                onPress: () => removeMember(msg.authorId),
              },
            ])
          },
        })

        if (!targetIsAdmin) {
          options.push({
            text: "Make Bishop",
            onPress: () => {
              Alert.alert(
                "Make Bishop",
                "Grant this user moderator (bishop) permissions?",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Make Bishop", onPress: () => setRole(msg.authorId, "bishop") },
                ],
              )
            },
          })
          options.push({
            text: "Make King",
            onPress: () => {
              Alert.alert("Make King", "Grant this user full admin (king) permissions?", [
                { text: "Cancel", style: "cancel" },
                { text: "Make King", onPress: () => setRole(msg.authorId, "king") },
              ])
            },
          })
        }
      }
    }

    options.push({ text: "Cancel", style: "cancel", onPress: () => {} })

    Alert.alert("Admin Actions", undefined, options)
  }

  // Build a map of rumor-shaped messages for parent lookup
  const rumorMap = new Map(
    messages.filter((m) => !m.isSystem).map((m) => [m.id, toRumor(m)]),
  )

  const getParentRumor = (rumor: Rumor): Rumor | null => {
    const replyTag = rumor.tags.find((t) => t[0] === "e" && t[3] === "reply")
    if (!replyTag) return null
    return rumorMap.get(replyTag[1]) || null
  }

  return (
    <Screen handlesKeyboard backgroundColor={sg.color.page}>
      {/* Header */}
      {/* Status-bar offset comes from Screen's SafeAreaView on both platforms
          now (ENG-605); padding insets.top here as well would double it. */}
      <View style={styles.header}>
        <TouchableOpacity onPress={navigation.goBack} style={styles.backBtn} hitSlop={8}>
          <Icon name="arrow-back-outline" size={24} color={colors.primary3} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerCenter}
          activeOpacity={0.7}
          onPress={() => setInfoVisible(true)}
        >
          <Image
            source={
              groupMetadata.picture
                ? { uri: groupMetadata.picture }
                : require("../../../assets/images/Flash-Mascot.png")
            }
            style={[styles.headerAvatar, { borderColor: colors.primary }]}
          />
          <View style={styles.headerNameCol}>
            <Text style={styles.headerName} numberOfLines={1}>
              {groupMetadata.name || LL.ChatScreen.supportGroupName()}
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {knownMembers.size} members · tap for info
            </Text>
          </View>
        </TouchableOpacity>
        <Icon
          name="information-circle-outline"
          size={22}
          color={colors.primary}
          style={styles.infoIcon}
        />
      </View>

      {/* Message list */}
      <FlatList
        inverted
        data={messages}
        keyExtractor={(m) => m.id}
        style={{ backgroundColor: chatBg }}
        contentContainerStyle={styles.listContent}
        renderItem={({ item: msg }) => {
          if (msg.isSystem) {
            return (
              <View style={styles.systemRow}>
                <View style={styles.systemPill}>
                  <Text style={styles.systemText}>{msg.text}</Text>
                </View>
              </View>
            )
          }
          const rumor = toRumor(msg)
          return (
            <MessageBubble
              rumor={rumor}
              isMe={msg.authorId === userPublicKey}
              profileMap={profileMap}
              reactions={[]}
              parentRumor={getParentRumor(rumor)}
              onReply={setReplyTo}
              onReact={() => {}}
              isGroupChat
              onAdminPress={
                canModerate || isKing ? () => handleAdminPress(msg) : undefined
              }
            />
          )
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={{ color: colors.grey2 }}>No messages yet</Text>
          </View>
        }
      />

      {/* Input or Join button */}
      <Animated.View style={composerPaddingStyle}>
        {isMember ? (
          <MessageInput
            replyTo={replyTo}
            profileMap={profileMap}
            onCancelReply={() => setReplyTo(null)}
            onSend={(text) => sendMessage(text, replyTo?.id)}
          />
        ) : (
          <View style={styles.joinContainer}>
            <Button title="Request to Join" onPress={requestJoin} />
          </View>
        )}
      </Animated.View>

      <GroupInfoModal
        visible={infoVisible}
        onClose={() => setInfoVisible(false)}
        groupMetadata={groupMetadata}
        adminList={adminList}
        roleMap={roleMap}
        memberCount={knownMembers.size}
        profileMap={profileMap}
        isAdmin={isAdmin}
      />
    </Screen>
  )
}

// A group opens only while group chat is available (useGroupRelayUrls) and
// the route names a group. Reached in any other way, the route shows nothing,
// connects to nothing and leaves at once.
export const SupportGroupChatScreen: React.FC<SupportGroupChatScreenProps> = ({
  route,
  navigation,
}) => {
  const relayUrls = useGroupRelayUrls()
  const groupId = route.params?.groupId
  const canOpen = relayUrls.length > 0 && Boolean(groupId)

  useEffect(() => {
    if (canOpen) return
    if (navigation.canGoBack()) {
      navigation.goBack()
    } else {
      navigation.reset({ index: 0, routes: [{ name: "Primary" }] })
    }
  }, [canOpen, navigation])

  if (!canOpen) return null
  return (
    <NostrGroupChatProvider groupId={groupId} relayUrls={relayUrls}>
      <InnerGroupChat />
    </NostrGroupChatProvider>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    infoIcon: { marginLeft: 4 },
    header: {
      minHeight: sg.size.headerHeight,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: sg.space.lg,
      paddingBottom: sg.space.md,
      borderBottomWidth: 0.5,
      borderBottomColor: sg.color.divider,
      backgroundColor: sg.nameCard.field.fill,
    },
    backBtn: {
      minWidth: sg.size.headerButton,
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
      padding: sg.space.xs,
      marginRight: sg.space.xs,
    },
    headerCenter: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      overflow: "hidden",
    },
    headerAvatar: {
      width: 38,
      height: 38,
      borderRadius: 19,
      borderWidth: 1.5,
      marginRight: sg.space.md,
    },
    headerNameCol: {
      flex: 1,
    },
    headerName: {
      fontSize: sg.type.button.size,
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    headerSubtitle: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      marginTop: 1,
    },
    listContent: {
      paddingHorizontal: sg.space.xs,
      paddingVertical: sg.space.sm,
    },
    emptyContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingTop: 60,
    },
    systemRow: {
      alignItems: "center",
      marginVertical: sg.space.tight,
      paddingHorizontal: sg.space.xl,
    },
    systemPill: {
      backgroundColor: sg.row.avatarFill,
      borderRadius: 12,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.xs,
    },
    systemText: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
      textAlign: "center",
    },
    joinContainer: {
      padding: sg.space.xl,
      alignItems: "center",
      backgroundColor: sg.nameCard.field.fill,
      borderTopWidth: 0.5,
      borderTopColor: sg.color.divider,
    },
  }
})
