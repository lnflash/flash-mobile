import React, { useState, useEffect, useCallback } from "react"
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Linking,
} from "react-native"
import { makeStyles } from "@rneui/themed"
import {
  RouteProp,
  useFocusEffect,
  useNavigation,
  useRoute,
} from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { ChatStackParamList, RootStackParamList } from "@app/navigation/stack-param-lists"
import Icon from "react-native-vector-icons/Ionicons"
import Clipboard from "@react-native-clipboard/clipboard"

import { Screen } from "../../components/screen"
import { useI18nContext } from "@app/i18n/i18n-react"
import { nip19, Event } from "nostr-tools"
import { saveJson } from "@app/utils/storage"

import { FeedItem } from "@app/components/nostr-feed/FeedItem"
import { ExplainerVideo } from "@app/components/explainer-video"
import ChatIcon from "@app/assets/icons/chat.svg"
import ArrowUp from "@app/assets/icons/arrow-up.svg"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { useChatContext } from "./chatContext"
import { useBusinessMapMarkersQuery } from "@app/graphql/generated"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"
import { removeFromContactList } from "@app/utils/nostr"
import { getSigner } from "@app/nostr/signer"

type ContactDetailsRouteProp = RouteProp<ChatStackParamList, "contactDetails">

const ContactDetailsScreen: React.FC = () => {
  const route = useRoute<ContactDetailsRouteProp>()
  const navigation =
    useNavigation<StackNavigationProp<ChatStackParamList, "contactDetails">>()
  const sg = useStyleGuide()
  const styles = useStyles()
  const { LL } = useI18nContext()

  const { profileMap, contactsEvent, setContactsEvent, userPublicKey } = useChatContext()
  const { contactPubkey } = route.params
  const profile = profileMap?.get(contactPubkey)
  const npub = nip19.npubEncode(contactPubkey)
  const postsKey = `posts:${contactPubkey}`
  // Posts, reposts, and profiles
  const [posts, setPosts] = useState<Event[]>(() => {
    return nostrRuntime
      .getAllEvents()
      .filter((e) => e.pubkey === contactPubkey && (e.kind === 1 || e.kind === 6))
      .sort((a, b) => b.created_at - a.created_at)
  })

  const [loadingPosts, setLoadingPosts] = useState(posts.length === 0)

  const [repostedEvents, setRepostedEvents] = useState<Map<string, Event>>(new Map())
  const [repostedProfiles, setRepostedProfiles] = useState<Map<string, any>>(new Map())

  // Business check
  const { data: businessMapData } = useBusinessMapMarkersQuery({
    fetchPolicy: "cache-first",
  })
  const businessUsernames =
    businessMapData?.businessMapMarkers.map((m) => m.username) || []
  const isBusiness = profile?.username
    ? businessUsernames.includes(profile.username)
    : false

  const isOwnProfile = userPublicKey === contactPubkey
  const userPubkey = userPublicKey || ""
  const groupId = [userPubkey, contactPubkey].sort().join(",")

  // Copy npub
  const handleCopy = () => {
    if (!npub) return
    Clipboard.setString(npub)
  }

  // Actions
  const [unfollowing, setUnfollowing] = useState(false)
  const handleUnfollow = async () => {
    if (!contactsEvent || unfollowing) return
    setUnfollowing(true)
    try {
      const signer = await getSigner()
      // Built on the newest list the relays hold, never on this phone's copy
      // alone, and nothing is published when that list cannot be confirmed.
      const updated = await removeFromContactList({
        signer,
        hexPubKeysToRemove: [contactPubkey],
        contactsEvent,
      })
      if (!updated) {
        Alert.alert(
          LL.Nostr.Contacts.unfollowFailedTitle(),
          LL.Nostr.Contacts.unfollowFailedBody(),
        )
        return
      }
      setContactsEvent(updated)
      await saveJson(`contacts_event:${updated.pubkey}`, updated)
      navigation.goBack()
    } catch {
      Alert.alert(
        LL.Nostr.Contacts.unfollowFailedTitle(),
        LL.Nostr.Contacts.unfollowFailedBody(),
      )
    } finally {
      setUnfollowing(false)
    }
  }

  const handleSendPayment = () => {
    const lud16 = profile?.lud16 || ""
    navigation.navigate("sendBitcoinDestination", { username: lud16 })
  }

  const handleStartChat = () => {
    // Opened from this person's chat: go back to it instead of stacking a
    // second copy of the same conversation.
    const routes = navigation.getState()?.routes ?? []
    const previous = routes[routes.length - 2]
    const cameFromThisChat =
      previous?.name === "messages" &&
      (previous.params as { groupId?: string } | undefined)?.groupId === groupId
    if (cameFromThisChat) {
      navigation.goBack()
      return
    }
    navigation.replace("messages", { groupId })
  }

  // Re-sync posts from runtime store when screen gains focus (e.g. after publishing a new post)
  useFocusEffect(
    useCallback(() => {
      const latest = nostrRuntime
        .getAllEvents()
        .filter((e) => e.pubkey === contactPubkey && (e.kind === 1 || e.kind === 6))
        .sort((a, b) => b.created_at - a.created_at)
      setPosts((prev) => {
        const ids = new Set(prev.map((e) => e.id))
        const newEvents = latest.filter((e) => !ids.has(e.id))
        if (newEvents.length === 0) return prev
        return [...prev, ...newEvents].sort((a, b) => b.created_at - a.created_at)
      })
    }, [contactPubkey]),
  )

  // Subscribe to posts and reposts using nostrRuntime
  useEffect(() => {
    nostrRuntime.ensureSubscription(
      postsKey,
      { kinds: [1, 6], authors: [contactPubkey], limit: 10 },
      (event) => {
        setPosts((prev) => {
          if (prev.find((e) => e.id === event.id)) return prev
          return [...prev, event].sort((a, b) => b.created_at - a.created_at)
        })

        if (event.kind === 6) {
          const pTag = event.tags.find((t) => t[0] === "p")?.[1]
          if (pTag) {
            nostrRuntime.ensureSubscription(
              `profile:${pTag}`,
              { kinds: [0], authors: [pTag], limit: 1 },
              (profileEvent) => {
                setRepostedProfiles((prev) => {
                  const next = new Map(prev)
                  next.set(pTag, JSON.parse(profileEvent.content))
                  return next
                })
              },
            )
          }
        }
      },
      () => {
        setLoadingPosts(false)
      },
    )

    return () => {
      nostrRuntime.releaseSubscription(postsKey)
    }
  }, [contactPubkey])

  return (
    <Screen preset="fixed">
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Banner */}
        {profile?.banner && (
          <Image
            source={{ uri: profile.banner }}
            style={styles.bannerImage}
            resizeMode="cover"
          />
        )}

        {/* Profile identity and actions */}
        <Surface
          look={sg.list.surface}
          style={[styles.panel, !profile?.banner && styles.panelWithoutBanner]}
          contentStyle={styles.identityContent}
        >
          <View style={styles.identityRow}>
            <Surface look={sg.nameCard.avatar.surface} style={styles.profileImageWrapper}>
              <Image
                source={{
                  uri:
                    profile?.picture ||
                    "https://external-content.duckduckgo.com/iu/?u=https%3A%2F%2Fwinaero.com%2Fblog%2Fwp-content%2Fuploads%2F2017%2F12%2FUser-icon-256-blue.png",
                }}
                style={styles.profileImage}
              />
            </Surface>

            <View style={styles.identityText}>
              <View style={styles.nameRow}>
                <Text style={styles.profileName} accessibilityRole="header">
                  {profile?.name || profile?.username || "Nostr User"}
                </Text>
                {isOwnProfile && (
                  <TouchableOpacity
                    onPress={() =>
                      (
                        navigation as unknown as StackNavigationProp<RootStackParamList>
                      ).navigate("EditNostrProfile")
                    }
                    style={styles.iconButton}
                    accessibilityRole="button"
                    accessibilityLabel="Edit profile"
                  >
                    <Icon
                      name="create-outline"
                      size={sg.size.icon.more}
                      color={sg.headerIcon.color}
                    />
                  </TouchableOpacity>
                )}
              </View>
              {isBusiness && (
                <Surface
                  look={sg.cardPill.surface}
                  style={styles.businessBadge}
                  contentStyle={styles.businessBadgeContent}
                >
                  <Icon
                    name="storefront"
                    size={sg.type.caption.size}
                    color={sg.color.text}
                  />
                  <Text style={styles.businessBadgeText}>Business</Text>
                </Surface>
              )}

              <TouchableOpacity
                onPress={handleCopy}
                style={styles.profileNpub}
                accessibilityRole="button"
              >
                <Icon
                  name="key-outline"
                  size={sg.type.caption.size}
                  color={sg.color.textMuted}
                />
                <Text style={styles.npubText}>
                  {npub?.slice(0, 8)}...{npub?.slice(-6)}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {Boolean(profile?.lud16 || profile?.website || profile?.about) && (
            <View style={styles.profileInfoSection}>
              {profile?.lud16 && <Text style={styles.lud16Text}>{profile.lud16}</Text>}
              {profile?.website && (
                <Text style={styles.websiteText}>{profile.website}</Text>
              )}
              {profile?.about && <Text style={styles.aboutText}>{profile.about}</Text>}
            </View>
          )}

          {/* Actions */}
          {!isOwnProfile && (
            <View style={styles.actionsContainer}>
              <TouchableOpacity
                onPress={handleStartChat}
                style={styles.messageButton}
                accessibilityRole="button"
                accessibilityLabel="Message"
              >
                <Surface
                  look={sg.secondaryButton.surface}
                  style={styles.actionSurface}
                  contentStyle={styles.actionContent}
                >
                  <ChatIcon
                    width={sg.size.icon.action}
                    height={sg.size.icon.action}
                    color={sg.secondaryButton.icon.color}
                  />
                </Surface>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSendPayment}
                style={styles.sendButton}
                accessibilityRole="button"
                accessibilityLabel="Send payment"
              >
                <Surface
                  look={sg.primaryButton.surface}
                  style={styles.actionSurface}
                  contentStyle={styles.actionContent}
                >
                  <ArrowUp
                    width={sg.size.icon.action}
                    height={sg.size.icon.action}
                    color={sg.primaryButton.icon.color}
                  />
                </Surface>
              </TouchableOpacity>
            </View>
          )}
        </Surface>

        {/* Posts */}
        <Surface
          look={sg.list.surface}
          style={styles.panel}
          contentStyle={styles.postsSection}
        >
          <View style={styles.postsSectionHeader}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {isBusiness ? "Business Updates" : "Recent Posts"}
            </Text>
            {posts.length > 0 && (
              <Text style={styles.postsCount}>
                {posts.length} {posts.length === 1 ? "post" : "posts"}
              </Text>
            )}
          </View>
          {loadingPosts ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="small" color={sg.color.textMuted} />
              <Text style={styles.loadingText}>Loading...</Text>
            </View>
          ) : posts.length === 0 ? (
            <View style={styles.emptyPostsContainer}>
              <Icon
                name={isBusiness ? "storefront-outline" : "chatbubble-outline"}
                size={sg.size.headerButton}
                color={sg.color.textMuted}
              />
              <Text style={styles.emptyPostsText}>
                {isBusiness ? "No business updates yet" : "No posts yet"}
              </Text>
              <TouchableOpacity
                style={styles.makePostCTA}
                onPress={() => navigation.navigate("makeNostrPost")}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Surface look={sg.prompt.surface} contentStyle={styles.makePostContent}>
                  <Icon
                    name="create-outline"
                    size={sg.size.icon.more}
                    color={sg.prompt.icon.color}
                  />
                  <View style={styles.makePostTextContainer}>
                    <Text style={styles.makePostTitle}>
                      {LL.NostrQuickStart.postHeading()}
                    </Text>
                    <Text style={styles.makePostDesc}>
                      {LL.NostrQuickStart.postDesc()}
                    </Text>
                  </View>
                  <Icon
                    name="chevron-forward"
                    size={sg.size.icon.seeAll}
                    color={sg.prompt.trailing.color}
                  />
                </Surface>
              </TouchableOpacity>
            </View>
          ) : (
            posts.map((post) => (
              <FeedItem
                key={post.id}
                event={post}
                profile={profile}
                compact
                repostedEvent={post.kind === 6 ? repostedEvents.get(post.id) : undefined}
                repostedProfile={
                  post.kind === 6
                    ? repostedProfiles.get(
                        post.tags.find((tag) => tag[0] === "p")?.[1] || "",
                      )
                    : undefined
                }
              />
            ))
          )}
        </Surface>

        {/* Explainer video */}
        <ExplainerVideo
          videoUrl="https://blossom.primal.net/f0d613b379e9855f32822a7286605b0fad32d79ea5b81ed23cf9cdda1da461ef.mp4"
          title="What is nostr?"
          style={styles.explainerVideo}
        />

        {/* CTA button to explore full Nostr experience on Primal */}
        <TouchableOpacity
          style={styles.primalButton}
          onPress={() => Linking.openURL(`https://primal.net/p/${userPubkey}`)}
          activeOpacity={0.8}
          accessibilityRole="link"
        >
          <Surface look={sg.cardPill.surface} contentStyle={styles.primalButtonContent}>
            <View style={styles.primalLogoContainer}>
              <Image
                source={require("@app/assets/images/primal-logo-large.png")}
                style={styles.primalLogo}
                resizeMode="contain"
              />
            </View>
            <View style={styles.primalTextContainer}>
              <Text style={styles.primalTitle}>Explore more on Primal</Text>
              <Text style={styles.primalSubtitle}>
                Full Nostr experience with feeds, notifications & more
              </Text>
            </View>
            <View style={styles.primalArrowContainer}>
              <Icon
                name="arrow-forward"
                size={sg.size.icon.seeAll}
                color={sg.color.textMuted}
              />
            </View>
          </Surface>
        </TouchableOpacity>

        {/* Unfollow */}
        {!isOwnProfile && (
          <Surface
            look={sg.list.surface}
            style={styles.panel}
            contentStyle={styles.dangerZoneContainer}
          >
            <Text style={styles.dangerZoneTitle} accessibilityRole="header">
              {LL.Nostr.Contacts.contactManagement()}
            </Text>
            <TouchableOpacity
              style={styles.unfollowButton}
              onPress={handleUnfollow}
              accessibilityRole="button"
            >
              <Surface
                look={sg.nameCard.pill.error}
                contentStyle={styles.unfollowContent}
              >
                <Icon
                  name="remove-circle"
                  size={sg.size.icon.more}
                  color={sg.nameCard.address.errorName}
                />
                <Text style={styles.unfollowText}>
                  {LL.Nostr.Contacts.unfollowContact()}
                </Text>
              </Surface>
            </TouchableOpacity>
          </Surface>
        )}
      </ScrollView>

      {/* Floating Action Button to create new post */}
      {posts.length > 0 && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => navigation.navigate("makeNostrPost")}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={LL.NostrQuickStart.postHeading()}
        >
          <Surface
            look={sg.secondaryButton.surface}
            style={styles.actionSurface}
            contentStyle={styles.actionContent}
          >
            <Icon
              name="create"
              size={sg.size.icon.header}
              color={sg.secondaryButton.icon.color}
            />
          </Surface>
        </TouchableOpacity>
      )}
    </Screen>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  const caption = {
    fontSize: sg.type.caption.size,
    lineHeight: sg.type.caption.lineHeight,
  }
  return {
    scrollView: { flex: 1, backgroundColor: sg.color.page },
    // Room under the last panel for the floating post button.
    scrollContent: { paddingBottom: sg.size.actionHeight + sg.space.page * 2 },
    bannerImage: {
      width: "100%",
      height: sg.size.heroHeight / 2,
      backgroundColor: sg.row.avatarFill,
    },
    panel: { marginHorizontal: sg.space.page, marginTop: sg.space.xl },
    panelWithoutBanner: { marginTop: sg.space.page },
    identityContent: { padding: sg.space.page, gap: sg.space.lg },
    identityRow: { flexDirection: "row", alignItems: "center", gap: sg.space.xl },
    profileImageWrapper: {
      width: sg.nameCard.avatar.size,
      height: sg.nameCard.avatar.size,
    },
    profileImage: {
      width: sg.nameCard.avatar.size,
      height: sg.nameCard.avatar.size,
      borderRadius: sg.nameCard.avatar.surface.radius,
    },
    identityText: { flex: 1, alignItems: "flex-start" },
    nameRow: { flexDirection: "row", alignItems: "center", gap: sg.space.xs },
    profileName: {
      flexShrink: 1,
      fontFamily: sg.font.bold,
      fontSize: sg.nameCard.label.size,
      letterSpacing: sg.nameCard.label.tracking,
      color: sg.color.text,
    },
    iconButton: {
      minWidth: sg.size.headerButton,
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    businessBadge: { alignSelf: "flex-start" },
    businessBadgeContent: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: sg.space.sm,
      paddingVertical: sg.space.xs,
      gap: sg.space.xs,
    },
    businessBadgeText: {
      ...caption,
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    profileNpub: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.xs,
      minHeight: sg.size.headerButton,
    },
    npubText: {
      ...caption,
      fontFamily: sg.font.medium,
      color: sg.color.textMuted,
      fontVariant: ["tabular-nums" as const],
    },
    profileInfoSection: { gap: sg.space.xs },
    lud16Text: { ...caption, fontFamily: sg.font.medium, color: sg.color.text },
    websiteText: { ...caption, fontFamily: sg.font.regular, color: sg.color.textMuted },
    aboutText: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight + sg.space.xs / 2,
      paddingTop: sg.space.xs,
      color: sg.color.text,
    },
    actionsContainer: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: sg.space.xl,
      paddingTop: sg.space.xs,
    },
    messageButton: { borderRadius: sg.secondaryButton.surface.radius },
    sendButton: { borderRadius: sg.primaryButton.surface.radius },
    actionSurface: { width: sg.size.actionHeight, height: sg.size.actionHeight },
    actionContent: { alignItems: "center", justifyContent: "center" },
    postsSection: { paddingHorizontal: sg.space.lg, paddingBottom: sg.space.lg },
    postsSectionHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      minHeight: sg.size.listHeaderHeight,
      paddingHorizontal: sg.space.sm,
    },
    sectionTitle: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.button.size,
      color: sg.color.text,
    },
    postsCount: {
      ...caption,
      fontFamily: sg.font.medium,
      color: sg.color.textMuted,
      fontVariant: ["tabular-nums" as const],
    },
    loadingContainer: {
      alignItems: "center",
      paddingVertical: sg.space.xl,
      gap: sg.space.sm,
    },
    loadingText: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      color: sg.color.textMuted,
    },
    emptyPostsContainer: {
      alignItems: "center",
      paddingVertical: sg.space.page,
      gap: sg.space.sm,
    },
    emptyPostsText: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.button.size,
      color: sg.color.textMuted,
      textAlign: "center",
      marginBottom: sg.space.sm,
    },
    makePostCTA: { alignSelf: "stretch", borderRadius: sg.prompt.surface.radius },
    makePostContent: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      minHeight: sg.size.promptHeight,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.lg,
    },
    makePostTextContainer: { flex: 1, gap: sg.space.xs / 2 },
    makePostTitle: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    makePostDesc: { ...caption, fontFamily: sg.font.regular, color: sg.color.textMuted },
    explainerVideo: { marginTop: sg.space.xl, marginHorizontal: sg.space.page },
    primalButton: {
      marginTop: sg.space.lg,
      marginHorizontal: sg.space.page,
      borderRadius: sg.cardPill.surface.radius,
    },
    primalButtonContent: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.actionHeight,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.lg,
      gap: sg.space.lg,
    },
    primalLogoContainer: {
      width: sg.size.headerButton,
      height: sg.size.headerButton,
      borderRadius: sg.size.headerButton / 2,
      backgroundColor: sg.row.avatarFill,
      justifyContent: "center",
      alignItems: "center",
    },
    primalLogo: {
      width: sg.size.coinSelected,
      height: sg.size.coinSelected,
      borderRadius: sg.size.coinSelected / 2,
    },
    primalTextContainer: { flex: 1, gap: sg.space.xs / 2 },
    primalTitle: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    primalSubtitle: {
      ...caption,
      fontFamily: sg.font.regular,
      color: sg.color.textMuted,
    },
    primalArrowContainer: {
      width: sg.size.coinSelected,
      height: sg.size.coinSelected,
      justifyContent: "center",
      alignItems: "center",
    },
    fab: {
      position: "absolute",
      right: sg.space.page,
      bottom: sg.space.page,
      borderRadius: sg.secondaryButton.surface.radius,
    },
    dangerZoneContainer: { padding: sg.space.page, gap: sg.space.lg },
    dangerZoneTitle: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.button.size,
      color: sg.color.text,
    },
    unfollowButton: { borderRadius: sg.nameCard.pill.error.radius },
    unfollowContent: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      minHeight: sg.nameCard.pill.height,
      paddingHorizontal: sg.space.xl,
    },
    unfollowText: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      color: sg.nameCard.address.errorName,
    },
  }
})

export default ContactDetailsScreen
