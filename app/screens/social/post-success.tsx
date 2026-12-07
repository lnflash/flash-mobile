import React, { useMemo } from "react"
import { View, ScrollView, TouchableOpacity, Linking, Image } from "react-native"
import { Text, makeStyles } from "@rneui/themed"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native"
import { useI18nContext } from "@app/i18n/i18n-react"
import Icon from "react-native-vector-icons/Ionicons"
import { useAppSelector } from "@app/store/redux"
import { FeedItem } from "@app/components/nostr-feed/FeedItem"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { Event, nip19 } from "nostr-tools"
import { useChatContext } from "../chat/chatContext"

type PostSuccessNavigationProp = StackNavigationProp<RootStackParamList, "postSuccess">
type PostSuccessRouteProp = RouteProp<RootStackParamList, "postSuccess">

const PostSuccess = () => {
  const styles = useStyles()
  const navigation = useNavigation<PostSuccessNavigationProp>()
  const route = useRoute<PostSuccessRouteProp>()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { userData } = useAppSelector((state) => state.user)

  const { postContent, userNpub, event } = route.params

  const handleViewProfile = () => {
    const pubkey = extractPubkey(userNpub)
    navigation.navigate("contactDetails", {
      contactPubkey: pubkey,
    })
  }

  const { profileMap } = useChatContext()

  // Extract npub from userNpub string if it's in nip19 format
  const extractPubkey = (npubString: string): string => {
    try {
      if (npubString.startsWith("npub")) {
        const decoded = nip19.decode(npubString)
        return decoded.data as string
      }
      return npubString
    } catch (e) {
      return npubString
    }
  }

  const profile = profileMap?.get(extractPubkey(userNpub))

  const handlePrimalClick = () => {
    Linking.openURL(
      `https://primal.net/e/${nip19.neventEncode({
        ...event,
        relays: [
          "wss://relay.damus.io",
          "wss://relay.primal.net",
          "wss://relay.snort.social",
        ],
      })}`,
    )
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Success status */}
        <Surface
          look={sg.list.surface}
          style={styles.successPanel}
          contentStyle={styles.headerContent}
        >
          <View style={styles.successIconContainer}>
            <Icon
              name="checkmark"
              size={sg.nameCard.field.statusIconSize}
              color={sg.nameCard.field.okIcon.color}
            />
          </View>
          <Text style={styles.headerTitle} accessibilityRole="header">
            {LL.Social.postSuccessTitle()}
          </Text>
          <Text style={styles.headerSubtitle}>{LL.Social.postSuccessSubtitle()}</Text>
        </Surface>

        {/* Post Preview using FeedItem */}
        <View style={styles.postCardWrapper}>
          <FeedItem event={event} profile={profile} compact={false} />
        </View>

        {/* Primal CTA Button */}
        <TouchableOpacity
          style={styles.primalButton}
          onPress={handlePrimalClick}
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

        {/* View Profile Button */}
        <TouchableOpacity
          style={styles.viewProfileButton}
          onPress={handleViewProfile}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Surface
            look={sg.secondaryButton.surface}
            contentStyle={styles.viewProfileContent}
          >
            <Icon
              name="person-outline"
              size={sg.size.icon.more}
              color={sg.secondaryButton.icon.color}
            />
            <Text style={styles.viewProfileText}>Show Recent Posts</Text>
            <Icon
              name="chevron-forward"
              size={sg.size.icon.seeAll}
              color={sg.color.textMuted}
            />
          </Surface>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => navigation.navigate("Primary", { screen: "Home" })}
          style={styles.backHomeButton}
          accessibilityRole="button"
        >
          <Text style={styles.backHomeText}>{LL.common.backHome()}</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    container: {
      flex: 1,
      backgroundColor: sg.color.page,
    },
    successPanel: {
      marginBottom: sg.space.xl,
    },
    headerContent: {
      alignItems: "center",
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.page + sg.space.xs,
      gap: sg.space.sm,
    },
    successIconContainer: {
      width: sg.nameCard.field.status,
      height: sg.nameCard.field.status,
      borderRadius: sg.nameCard.field.status / 2,
      backgroundColor: sg.nameCard.field.okSoft,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: sg.space.xs,
    },
    headerTitle: {
      fontFamily: sg.font.bold,
      fontSize: sg.nameCard.address.size,
      letterSpacing: sg.nameCard.address.nameTracking,
      color: sg.color.text,
      textAlign: "center",
    },
    headerSubtitle: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      color: sg.color.textMuted,
      textAlign: "center",
    },
    scrollView: {
      flex: 1,
    },
    scrollContent: {
      padding: sg.space.page,
      paddingTop: sg.size.headerHeight,
    },
    postCardWrapper: {
      marginBottom: sg.space.xl,
    },
    primalButton: {
      borderRadius: sg.cardPill.surface.radius,
      marginBottom: sg.space.lg,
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
      overflow: "hidden",
    },
    primalLogo: {
      width: sg.size.headerButton,
      height: sg.size.headerButton,
      borderRadius: sg.size.headerButton / 2,
    },
    primalTextContainer: {
      flex: 1,
      gap: sg.space.xs / 2,
    },
    primalTitle: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    primalSubtitle: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      color: sg.color.textMuted,
    },
    primalArrowContainer: {
      width: sg.size.coinSelected,
      height: sg.size.coinSelected,
      justifyContent: "center",
      alignItems: "center",
    },
    viewProfileButton: {
      borderRadius: sg.secondaryButton.surface.radius,
      marginBottom: sg.space.sm,
    },
    viewProfileContent: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.actionHeight,
      paddingHorizontal: sg.space.page,
      gap: sg.space.lg,
    },
    viewProfileText: {
      flex: 1,
      fontFamily: sg.font[sg.secondaryButton.weight],
      fontSize: sg.type.button.size,
      color: sg.secondaryButton.text,
    },
    backHomeButton: {
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    backHomeText: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.button.size,
      color: sg.color.textMuted,
      textDecorationLine: "underline",
    },
  }
})

export default PostSuccess
