import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import "react-native-get-random-values"
import * as React from "react"
import { ActivityIndicator, View, TouchableOpacity } from "react-native"
import { RouteProp, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { Screen } from "../../components/screen"
import type {
  ChatStackParamList,
  RootStackParamList,
} from "../../navigation/stack-param-lists"
import { Text, makeStyles, useTheme } from "@rneui/themed"
import Icon from "react-native-vector-icons/Ionicons"
import { nip19 } from "nostr-tools"
import {
  Rumor,
  RelayDeliveryResult,
  getGroupId,
  sendNip17Message,
  sendReaction,
  withSendState,
} from "@app/utils/nostr"
import { useEffect, useMemo, useRef, useState } from "react"
import { useChatContext } from "./chatContext"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { updateLastSeen } from "./utils"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"
import { getSigner } from "@app/nostr/signer"
import { FlatList } from "react-native-gesture-handler"
import { MessageBubble } from "./components/MessageBubble"
import { MessageInput } from "./components/MessageInput"
import { Animated, useKeyboardPaddingStyle } from "@app/hooks/use-keyboard-padding"
import { QuickZapModal } from "@app/components/zaps/quick-zap-modal"
import { sendZap, ZapPayResult } from "@app/utils/nostr/zap"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { useAppConfig } from "@app/hooks/use-app-config"
import {
  HomeAuthedDocument,
  useHomeAuthedQuery,
  useLnInvoicePaymentSendMutation,
} from "@app/graphql/generated"
import { breezSDKInitialized, payLightningBreez } from "@app/utils/breez-sdk/spark"
import { toastShow } from "@app/utils/toast"
import { CHECK_TRANSACTION_HISTORY_MESSAGE } from "@app/screens/send-bitcoin-screen/payment-details/idempotency-support"
import { SUPPORT_CHAT_PUBKEY } from "@app/config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { ChatAvatar } from "./inbox/ChatAvatar"
import { lightningAddressOf, textOf } from "./inbox/inbox-rows"

export type DeliveryInfo = {
  pending: boolean
  results: RelayDeliveryResult[]
}

type MessagesProps = {
  route: RouteProp<ChatStackParamList, "messages">
}

export const Messages: React.FC<MessagesProps> = ({ route }) => {
  const { userPublicKey } = useChatContext()
  return (
    <MessagesScreen userPubkey={userPublicKey || ""} groupId={route.params.groupId} />
  )
}

type MessagesScreenProps = {
  groupId: string
  userPubkey: string
}

function readProfilesFromStore(pubkeys: string[]): Map<string, NostrProfile> {
  const map = new Map<string, NostrProfile>()
  for (const pubkey of pubkeys) {
    const event = nostrRuntime.getEventStore().getLatest(`0:${pubkey}`)
    if (event) {
      try {
        map.set(pubkey, JSON.parse(event.content))
      } catch {
        /* Ignore malformed remote profiles. */
      }
    }
  }
  return map
}

export const MessagesScreen: React.FC<MessagesScreenProps> = ({
  userPubkey,
  groupId,
}) => {
  const { LL } = useI18nContext()
  const {
    theme: { colors, mode },
  } = useTheme()
  const styles = useStyles()
  const sg = useStyleGuide()
  const { rumors, setRumors, reactions, addOptimisticReaction } = useChatContext()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, "Primary">>()
  const insets = useSafeAreaInsets()
  // Android: reanimated turns adjustResize off while the hook is mounted, so the
  // hook pads the composer above the keyboard; see app/hooks/use-keyboard-padding.ts.
  // Screen already pads insets.bottom. On Android 15+ the hook subtracts it from
  // the IME height; on 14 and older the reported height already leaves out the
  // navigation-bar band, so nothing is subtracted there.
  const composerPaddingStyle = useKeyboardPaddingStyle(insets.bottom)
  const { appConfig } = useAppConfig()
  const lnAddressHostname = appConfig.galoyInstance.lnAddressHostname

  const { data: authedData } = useHomeAuthedQuery({ fetchPolicy: "cache-only" })
  const defaultWalletId = authedData?.me?.defaultAccount?.defaultWalletId

  const [lnInvoicePaymentSend] = useLnInvoicePaymentSendMutation({
    refetchQueries: [HomeAuthedDocument],
  })

  // Picks the right payment method at call time — no hardcoding needed.
  // Breez/Spark (advance mode) takes priority when it's already running;
  // otherwise falls back to the Galoy custodial wallet via GraphQL.
  const payInvoice = async (pr: string): Promise<ZapPayResult> => {
    if (breezSDKInitialized) {
      return payLightningBreez(pr)
    }
    if (!defaultWalletId) {
      return { success: false, error: "No wallet found" }
    }
    const result = await lnInvoicePaymentSend({
      variables: { input: { paymentRequest: pr, walletId: defaultWalletId } },
    })
    const errors = result.data?.lnInvoicePaymentSend.errors ?? []
    if (errors.length > 0) {
      return { success: false, error: errors[0].message }
    }
    return { success: true }
  }

  const [replyTo, setReplyTo] = useState<Rumor | null>(null)
  const [deliveryStatus, setDeliveryStatus] = useState<Map<string, DeliveryInfo>>(
    new Map(),
  )
  const [quickZapVisible, setQuickZapVisible] = useState(false)
  const [savedQuickZapAmount, setSavedQuickZapAmount] = useState<number | null>(null)
  const [isZapping, setIsZapping] = useState(false)

  // Load persisted default zap amount on mount
  useEffect(() => {
    AsyncStorage.getItem("@default_zap_amount").then((raw) => {
      if (raw) setSavedQuickZapAmount(Number(raw))
    })
  }, [])

  const pubkeys = groupId.split(",")
  const isGroupChat = pubkeys.length > 2
  const recipientPubkeys = pubkeys.filter((p) => p !== userPubkey)

  // Seed profiles immediately from EventStore, then subscribe for live updates
  const [profileMap, setProfileMap] = useState<Map<string, NostrProfile>>(() =>
    readProfilesFromStore(pubkeys),
  )

  const recipientProfile = profileMap.get(recipientPubkeys[0])

  const doZap = async (amount: number, saveAsDefault: boolean) => {
    if (isZapping) return
    if (saveAsDefault) {
      setSavedQuickZapAmount(amount)
      AsyncStorage.setItem("@default_zap_amount", String(amount))
    }

    const recipientPubkey = recipientPubkeys[0]
    if (!recipientPubkey) return

    const lud16 = recipientProfile?.lud16
    if (!lud16) {
      toastShow({ message: LL.ChatScreen.noLightningAddress(), type: "error" })
      return
    }

    setIsZapping(true)
    // ENG-720: set when the zap's payment may already have left. A retry would
    // fetch a fresh invoice from the LNURL callback and pay the recipient a
    // second time, so isZapping stays true, and the zap and quick-zap buttons
    // stay disabled until the screen remounts.
    let disarm = false
    try {
      const result = await sendZap({
        recipientPubkey,
        lud16,
        amountSats: amount,
        lnAddressHostname,
        payInvoice,
      })

      if (result.success) {
        toastShow({ message: `Zapped ${amount} sats`, type: "success" })
      } else if (result.outcomeUnknown) {
        // The history message, never result.error: that is the SDK's raw
        // message, for the log only.
        disarm = true
        toastShow({ message: CHECK_TRANSACTION_HISTORY_MESSAGE, type: "error" })
      } else {
        toastShow({
          message: result.error || "Payment could not be sent.",
          type: "error",
        })
      }
    } finally {
      if (!disarm) setIsZapping(false)
    }
  }

  const handleQuickZapPress = () => {
    if (isZapping) return
    if (savedQuickZapAmount) {
      doZap(savedQuickZapAmount, false)
    } else {
      setQuickZapVisible(true)
    }
  }
  useEffect(() => {
    // Re-read from EventStore whenever it emits (covers profiles fetched by any screen)
    const unsubStore = nostrRuntime.getEventStore().subscribe(() => {
      setProfileMap(readProfilesFromStore(pubkeys))
    })

    // Ensure relay subscription for profiles not yet in store
    nostrRuntime.ensureSubscription(`messagesProfiles:${pubkeys.join(",")}`, {
      kinds: [0],
      authors: pubkeys,
    })

    return () => {
      unsubStore()
    }
  }, [groupId])

  // Build deduplicated chat rumor list synchronously (no extra render cycle)
  const chatRumors = useMemo(() => {
    const seen = new Set<string>()
    return rumors
      .filter((r) => {
        if (r.kind !== 14) return false
        const participants = r.tags.filter((t) => t[0] === "p").map((t) => t[1])
        return getGroupId([...participants, r.pubkey]) === groupId
      })
      .filter((r) => {
        if (seen.has(r.id)) return false
        seen.add(r.id)
        return true
      })
      .sort((a, b) => a.created_at - b.created_at)
  }, [rumors, groupId])

  useEffect(() => {
    const last = chatRumors[chatRumors.length - 1]
    if (last) updateLastSeen(groupId, last.created_at)
  }, [chatRumors, groupId])

  const getParentRumor = (rumor: Rumor): Rumor | null => {
    const replyTag = rumor.tags.find((t) => t[0] === "e" && t[3] === "reply")
    if (!replyTag) return null
    return rumors.find((r) => r.id === replyTag[1]) || null
  }

  /** Puts this copy of a message in the list, in place of any earlier one. */
  const putRumor = (rumor: Rumor) =>
    setRumors((prev) => {
      const at = prev.findIndex((r) => r.id === rumor.id)
      if (at === -1) return [...prev, rumor]
      const next = [...prev]
      next[at] = rumor
      return next
    })

  const handleSend = async (text: string, replyToId?: string, again?: Rumor) => {
    const signer = await getSigner()
    const result = await sendNip17Message(
      pubkeys,
      text,
      new Map(),
      signer,
      undefined,
      replyToId,
      // Show the message the moment it exists, marked as sending, instead of
      // only after a relay has taken it. The mark is on the message itself,
      // so one cut off by the app closing does not later read as sent.
      (rumor) => {
        putRumor(withSendState(rumor, "pending"))
        setDeliveryStatus((prev) =>
          new Map(prev).set(rumor.id, { pending: true, results: [] }),
        )
      },
      again,
    )

    setDeliveryStatus((prev) =>
      new Map(prev).set(result.rumor.id, {
        pending: false,
        results: result.relayDetails,
      }),
    )

    const taken = result.outputs.some((o) => o.acceptedRelays.length > 0)
    // No relay took it: it stays in the list, marked failed, with a retry.
    putRumor(withSendState(result.rumor, taken ? undefined : "failed"))
  }

  // Messages being sent again right now, so a second tap sends nothing more.
  const retrying = useRef(new Set<string>())

  /**
   * Sends a failed message again under its own id: a recipient who did get
   * the first attempt sees it once. The failed copy stays until the new
   * attempt has an answer, so nothing is lost if this one cannot even start.
   */
  const handleRetry = async (failed: Rumor) => {
    if (retrying.current.has(failed.id)) return
    retrying.current.add(failed.id)
    try {
      const replyTag = failed.tags.find((t) => t[0] === "e" && t[3] === "reply")
      await handleSend(failed.content, replyTag?.[1], failed)
    } catch {
      putRumor(withSendState(failed, "failed"))
    } finally {
      retrying.current.delete(failed.id)
    }
  }

  const handleReaction = (rumor: Rumor, emoji: string) => {
    if (userPubkey) addOptimisticReaction(rumor.id, emoji, userPubkey)
    getSigner().then((signer) =>
      sendReaction(rumor.id, rumor.pubkey, emoji, pubkeys, new Map(), signer),
    )
  }

  const isSupportChat =
    recipientPubkeys.length === 1 && recipientPubkeys[0] === SUPPORT_CHAT_PUBKEY
  const headerTitle = isSupportChat
    ? LL.support.chatTitle()
    : recipientPubkeys
        .map(
          (p) =>
            profileMap.get(p)?.name ||
            profileMap.get(p)?.username ||
            profileMap.get(p)?.lud16 ||
            nip19.npubEncode(p).slice(0, 9) + "..",
        )
        .join(", ")

  const recipientNip05 = textOf(recipientProfile?.nip05)
  // One person, not Support: their profile can be opened and they can be paid.
  const canOpenProfile = !isGroupChat && !isSupportChat && recipientPubkeys.length === 1
  // Only a Lightning address (name@domain) is handed to the send flow. The
  // field is the other person's own text, and the send flow would also read a
  // bare username, an invoice or an on-chain address as someone to pay.
  const lud16 = textOf(recipientProfile?.lud16).trim()
  const payAddress = canOpenProfile ? lightningAddressOf(lud16) : ""

  const chatBg = mode === "dark" ? "#0e1a16" : "#eef5f2"

  return (
    <Screen backgroundColor={sg.color.page}>
      {/* Header */}
      {/* Status-bar offset comes from Screen's SafeAreaView on both platforms
          now (ENG-605); padding insets.top here as well would double it. */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          hitSlop={8}
        >
          <Icon name="arrow-back-outline" size={24} color={colors.primary3} />
        </TouchableOpacity>

        {/* Avatar + name: opens the person's profile */}
        <TouchableOpacity
          style={styles.headerCenter}
          activeOpacity={0.7}
          disabled={!canOpenProfile}
          onPress={() =>
            navigation.navigate("contactDetails", { contactPubkey: recipientPubkeys[0] })
          }
          accessibilityRole="button"
          testID="chat-header-profile"
        >
          <View style={styles.headerAvatar}>
            <ChatAvatar uri={recipientProfile?.picture} name={headerTitle} size={38} />
          </View>
          <View style={styles.headerNameCol}>
            <Text style={styles.headerName} numberOfLines={1}>
              {headerTitle}
            </Text>
            {!isSupportChat && recipientNip05 ? (
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {recipientNip05}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>

        {/* Pay: the normal send flow, with this person already filled in */}
        {payAddress ? (
          <TouchableOpacity
            style={styles.payBtn}
            onPress={() =>
              navigation.navigate("sendBitcoinDestination", { username: payAddress })
            }
            hitSlop={8}
            accessibilityRole="button"
            testID="chat-pay-button"
          >
            <Text style={styles.payText}>{LL.ChatScreen.pay()}</Text>
          </TouchableOpacity>
        ) : null}

        {/* Lightning button: only for someone who has an address to zap */}
        {lud16 ? (
          <TouchableOpacity
            style={[
              styles.lightningBtn,
              {
                backgroundColor: isZapping
                  ? colors.primary + "40"
                  : colors.primary + "18",
              },
            ]}
            onPress={handleQuickZapPress}
            onLongPress={() => !isZapping && setQuickZapVisible(true)}
            disabled={isZapping}
            hitSlop={8}
            testID="chat-zap-button"
          >
            {isZapping ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Icon name="flash" size={20} color={colors.primary} />
            )}
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Message list */}
      <FlatList
        inverted
        data={[...chatRumors].reverse()}
        keyExtractor={(r) => r.id}
        style={{ backgroundColor: chatBg }}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <MessageBubble
            rumor={item}
            isMe={item.pubkey === userPubkey}
            profileMap={profileMap}
            reactions={reactions.get(item.id) || []}
            parentRumor={getParentRumor(item)}
            onReply={(r) => setReplyTo(r)}
            onReact={(emoji) => handleReaction(item, emoji)}
            isGroupChat={isGroupChat}
            deliveryInfo={deliveryStatus.get(item.id)}
            onRetry={() => handleRetry(item)}
          />
        )}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={{ color: colors.grey2 }}>{LL.ChatScreen.noMessagesYet()}</Text>
          </View>
        }
      />

      {/* Input */}
      <Animated.View style={composerPaddingStyle}>
        <MessageInput
          replyTo={replyTo}
          profileMap={profileMap}
          onCancelReply={() => setReplyTo(null)}
          onSend={handleSend}
        />
      </Animated.View>
      <QuickZapModal
        visible={quickZapVisible}
        initialAmount={savedQuickZapAmount}
        recipientName={recipientProfile?.name || recipientProfile?.username}
        onClose={() => setQuickZapVisible(false)}
        onZap={async (amount, saveAsDefault) => {
          await doZap(amount, saveAsDefault)
          setQuickZapVisible(false)
        }}
      />
    </Screen>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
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
      marginRight: sg.space.sm,
      overflow: "hidden",
    },
    headerAvatar: {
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
    payBtn: {
      minHeight: sg.size.headerButton,
      justifyContent: "center",
      paddingHorizontal: sg.space.xl,
      borderRadius: sg.headerButton.radius,
      backgroundColor: sg.color.accent,
      marginRight: sg.space.sm,
    },
    payText: {
      color: sg.color.accentOnFill,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
    },
    lightningBtn: {
      width: sg.size.headerButton,
      height: sg.size.headerButton,
      borderRadius: sg.headerButton.radius,
      justifyContent: "center",
      alignItems: "center",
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
  }
})
