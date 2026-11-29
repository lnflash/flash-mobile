import React, { useState } from "react"
import {
  View,
  TouchableOpacity,
  Linking,
  Animated,
  Image,
  Dimensions,
  Modal,
  ScrollView,
} from "react-native"
import { Text, Avatar, makeStyles } from "@rneui/themed"
import Icon from "react-native-vector-icons/Ionicons"
import { Event } from "nostr-tools"
import { nip19 } from "nostr-tools"
import Video from "react-native-video"

import { Surface } from "@app/components/style-guide/surface"
import { obsidian, styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type FeedItemProps = {
  event: Event
  profile?: {
    name?: string
    picture?: string
    about?: string
  }
  compact?: boolean
  repostedEvent?: Event
  repostedProfile?: {
    name?: string
    picture?: string
    about?: string
  }
}

// Component for rendering individual Nostr posts with support for text, media, reposts, and invoices
export const FeedItem: React.FC<FeedItemProps> = ({
  event,
  profile,
  compact = false,
  repostedEvent,
  repostedProfile,
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const [selectedImage, setSelectedImage] = useState<string | null>(null)
  const [selectedVideo, setSelectedVideo] = useState<string | null>(null)

  // Safety check for required event properties
  if (!event || !event.pubkey || !event.created_at || !event.content) {
    console.error("FeedItem: Invalid event object", event)
    return null
  }

  // Handle reposts (kind 6) by displaying the embedded event and original author's profile
  const isRepost = event.kind === 6
  const displayEvent = isRepost && repostedEvent ? repostedEvent : event
  const displayProfile = isRepost && repostedProfile ? repostedProfile : profile

  const formatTimestamp = (timestamp: number) => {
    try {
      const now = Math.floor(Date.now() / 1000)
      const diff = now - timestamp

      if (diff < 60) return "just now"
      if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
      if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
      if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`
      return new Date(timestamp * 1000).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
    } catch (e) {
      console.error("Error formatting timestamp:", e)
      return "recently"
    }
  }

  const displayName = (() => {
    try {
      return (
        displayProfile?.name || nip19.npubEncode(displayEvent.pubkey).slice(0, 12) + "..."
      )
    } catch (e) {
      console.error("Error encoding displayName:", e)
      return "Nostr User"
    }
  })()

  const reposterName = (() => {
    if (!isRepost) return null
    try {
      return profile?.name || nip19.npubEncode(event.pubkey).slice(0, 12) + "..."
    } catch (e) {
      console.error("Error encoding reposterName:", e)
      return "Nostr User"
    }
  })()

  // Extract media URLs (images/videos) and lightning invoices (LNURL/lnbc) from post content
  const extractMediaAndInvoices = (content: string) => {
    try {
      const imageRegex = /https?:\/\/\S+\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?[^\s]*)?/gi
      const videoRegex = /https?:\/\/\S+\.(mp4|mov|webm|avi)(\?[^\s]*)?/gi
      const imageHostRegex =
        /https?:\/\/(i\.)?nostr\.build\/\S+|https?:\/\/image\.nostr\.build\/\S+|https?:\/\/void\.cat\/\S+|https?:\/\/i\.imgur\.com\/\S+/gi
      const lnurlRegex = /(lnurl[a-zA-Z0-9]+)/gi
      const lightningInvoiceRegex = /(lnbc[a-zA-Z0-9]+)/gi

      let images: string[] = content.match(imageRegex) || []
      const imageHosts = content.match(imageHostRegex) || []
      images = [...images, ...imageHosts]

      const videos = content.match(videoRegex) || []
      const lnurls = content.match(lnurlRegex) || []
      const invoices = content.match(lightningInvoiceRegex) || []

      let textContent = content
      images.forEach((img) => (textContent = textContent.replace(img, "")))
      videos.forEach((vid) => (textContent = textContent.replace(vid, "")))
      lnurls.forEach((lnurl) => (textContent = textContent.replace(lnurl, "")))
      invoices.forEach((inv) => (textContent = textContent.replace(inv, "")))

      return {
        text: textContent.trim(),
        images: [...new Set(images)],
        videos,
        lnurls,
        invoices,
      }
    } catch (e) {
      console.error("Error extracting media and invoices:", e)
      return {
        text: content,
        images: [],
        videos: [],
        lnurls: [],
        invoices: [],
      }
    }
  }

  const media = extractMediaAndInvoices(displayEvent.content)

  // Parse Nostr references (npub, note, nevent, nprofile) found in post content
  const parseNostrReference = (ref: string) => {
    try {
      const cleanRef = ref.replace("nostr:", "")
      const decoded = nip19.decode(cleanRef)

      if (decoded.type === "npub") {
        return { type: "user", id: decoded.data as string }
      } else if (decoded.type === "note") {
        return { type: "note", id: decoded.data as string }
      } else if (decoded.type === "nevent") {
        const data = decoded.data as nip19.EventPointer
        return { type: "event", id: data.id, author: data.author, relays: data.relays }
      } else if (decoded.type === "nprofile") {
        const data = decoded.data as nip19.ProfilePointer
        return { type: "profile", pubkey: data.pubkey, relays: data.relays }
      }
    } catch (e) {
      console.error("Error parsing nostr reference", e)
    }
    return null
  }

  const linkifyText = (text: string) => {
    try {
      const urlRegex = /(https?:\/\/[^\s]+)/g
      const nostrMentionRegex =
        /(nostr:)?(npub1[a-zA-Z0-9]+|note1[a-zA-Z0-9]+|nevent1[a-zA-Z0-9]+|nprofile1[a-zA-Z0-9]+)/g
      const combinedRegex = new RegExp(
        `${urlRegex.source}|${nostrMentionRegex.source}`,
        "g",
      )
      const parts = text.split(combinedRegex).filter(Boolean)

      return parts.map((part, index) => {
        try {
          if (part === "nostr:") {
            return null
          }

          if (urlRegex.test(part) && !part.match(/^(npub|note|nevent|nprofile)/)) {
            return (
              <Text
                key={index}
                style={styles.linkText}
                accessibilityRole="link"
                onPress={() => Linking.openURL(part)}
              >
                {part}
              </Text>
            )
          } else if (part.match(/^(npub1|note1|nevent1|nprofile1)/)) {
            const refData = parseNostrReference(part)
            const displayText = part.slice(0, 8) + "..." + part.slice(-4)

            return (
              <Text key={index} style={styles.mentionText}>
                @{displayText}
              </Text>
            )
          }
          return <Text key={index}>{part}</Text>
        } catch (e) {
          console.error("Error in linkifyText map for part:", part, e)
          return <Text key={index}>{part}</Text>
        }
      })
    } catch (e) {
      console.error("Error in linkifyText:", e)
      return <Text>{text}</Text>
    }
  }

  const handleInvoicePress = (invoice: string) => {
    Linking.openURL(`lightning:${invoice}`)
  }

  try {
    return (
      <>
        <Surface
          look={sg.cardPill.surface}
          style={styles.containerWrapper}
          contentStyle={styles.container}
        >
          {isRepost && reposterName && (
            <View style={styles.repostHeader}>
              <Icon name="repeat" size={sg.size.icon.row} color={sg.color.textMuted} />
              <Text style={styles.repostText}>{reposterName} reposted</Text>
            </View>
          )}

          <View style={styles.header}>
            <View style={styles.avatarRing}>
              <Avatar
                size={sg.size.rowAvatar}
                rounded
                source={
                  displayProfile?.picture ? { uri: displayProfile.picture } : undefined
                }
                title={
                  !displayProfile?.picture
                    ? displayName.charAt(0).toUpperCase()
                    : undefined
                }
                containerStyle={
                  !displayProfile?.picture ? styles.avatarFallback : undefined
                }
                titleStyle={styles.avatarTitle}
              />
            </View>
            <View style={styles.userInfo}>
              <Text style={styles.username} numberOfLines={1}>
                {displayName}
              </Text>
              <View style={styles.timestampContainer}>
                <Icon
                  name="time-outline"
                  size={sg.type.caption.size}
                  color={sg.color.textMuted}
                />
                <Text style={styles.timestamp}>
                  {formatTimestamp(displayEvent.created_at)}
                </Text>
              </View>
            </View>
          </View>

          <View style={compact ? styles.contentCompact : styles.content}>
            {media.text && (
              <Text style={styles.contentText} numberOfLines={compact ? 3 : undefined}>
                {linkifyText(media.text)}
              </Text>
            )}

            {media.images.length > 0 && (
              <View style={styles.mediaContainer}>
                {media.images.slice(0, compact ? 1 : 4).map((imageUrl, index) => (
                  <TouchableOpacity
                    key={index}
                    onPress={() => setSelectedImage(imageUrl)}
                    style={styles.imageWrapper}
                    accessibilityRole="imagebutton"
                    accessibilityLabel="Open image"
                  >
                    <Image
                      source={{ uri: imageUrl }}
                      style={compact ? styles.mediaImageCompact : styles.mediaImage}
                      resizeMode="cover"
                    />
                  </TouchableOpacity>
                ))}
                {compact && media.images.length > 1 && (
                  <Text style={styles.moreImagesText}>
                    +{media.images.length - 1} more
                  </Text>
                )}
              </View>
            )}

            {media.videos.length > 0 && (
              <View style={styles.mediaContainer}>
                {media.videos
                  .slice(0, compact ? 1 : media.videos.length)
                  .map((videoUrl, index) => (
                    <TouchableOpacity
                      key={index}
                      onPress={() => setSelectedVideo(videoUrl)}
                      style={styles.videoWrapper}
                      accessibilityRole="button"
                      accessibilityLabel={compact ? "Play video" : undefined}
                    >
                      <View
                        style={
                          compact
                            ? styles.videoPlaceholderCompact
                            : styles.videoPlaceholder
                        }
                      >
                        <Icon
                          name="play-circle"
                          size={compact ? sg.size.coinSelected : sg.size.headerButton}
                          color={sg.color.textMuted}
                        />
                        {!compact && <Text style={styles.videoText}>Video</Text>}
                      </View>
                    </TouchableOpacity>
                  ))}
              </View>
            )}

            {!compact && (media.invoices.length > 0 || media.lnurls.length > 0) && (
              <View style={styles.invoiceContainer}>
                {media.invoices.map((invoice, index) => (
                  <TouchableOpacity
                    key={index}
                    style={styles.invoiceButton}
                    onPress={() => handleInvoicePress(invoice)}
                    accessibilityRole="link"
                  >
                    <Surface
                      look={sg.secondaryButton.surface}
                      contentStyle={styles.invoiceContent}
                    >
                      <Icon name="flash" size={sg.size.icon.row} color={sg.color.text} />
                      <Text style={styles.invoiceText}>Pay Lightning Invoice</Text>
                      <Icon
                        name="open-outline"
                        size={sg.size.icon.row}
                        color={sg.color.textMuted}
                      />
                    </Surface>
                  </TouchableOpacity>
                ))}
                {media.lnurls.map((lnurl, index) => (
                  <TouchableOpacity
                    key={index}
                    style={styles.invoiceButton}
                    onPress={() => Linking.openURL(`lightning:${lnurl}`)}
                    accessibilityRole="link"
                  >
                    <Surface
                      look={sg.secondaryButton.surface}
                      contentStyle={styles.invoiceContent}
                    >
                      <Icon name="flash" size={sg.size.icon.row} color={sg.color.text} />
                      <Text style={styles.invoiceText}>Zap Request</Text>
                      <Icon
                        name="open-outline"
                        size={sg.size.icon.row}
                        color={sg.color.textMuted}
                      />
                    </Surface>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </Surface>

        {/* Image Modal */}
        <Modal
          visible={selectedImage !== null}
          transparent={true}
          onRequestClose={() => setSelectedImage(null)}
          animationType="fade"
        >
          <View style={styles.modalContainer}>
            <TouchableOpacity
              style={styles.modalCloseButton}
              onPress={() => setSelectedImage(null)}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Surface
                look={obsidian.headerButton}
                contentStyle={styles.modalCloseContent}
              >
                <Icon
                  name="close"
                  size={obsidian.size.icon.header}
                  color={obsidian.headerIcon.color}
                />
              </Surface>
            </TouchableOpacity>
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              maximumZoomScale={3}
              minimumZoomScale={1}
            >
              {selectedImage && (
                <Image
                  source={{ uri: selectedImage }}
                  style={styles.modalImage}
                  resizeMode="contain"
                />
              )}
            </ScrollView>
          </View>
        </Modal>

        {/* Video Modal */}
        <Modal
          visible={selectedVideo !== null}
          transparent={true}
          onRequestClose={() => setSelectedVideo(null)}
          animationType="fade"
        >
          <View style={styles.modalContainer}>
            <TouchableOpacity
              style={styles.modalCloseButton}
              onPress={() => setSelectedVideo(null)}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Surface
                look={obsidian.headerButton}
                contentStyle={styles.modalCloseContent}
              >
                <Icon
                  name="close"
                  size={obsidian.size.icon.header}
                  color={obsidian.headerIcon.color}
                />
              </Surface>
            </TouchableOpacity>
            {selectedVideo && (
              <View style={styles.videoPlayerContainer}>
                <Video
                  source={{ uri: selectedVideo }}
                  style={styles.videoPlayer}
                  controls={true}
                  resizeMode="contain"
                  paused={false}
                  onError={(error) => console.error("Video error:", error)}
                />
              </View>
            )}
          </View>
        </Modal>
      </>
    )
  } catch (e) {
    console.error("Error rendering FeedItem:", e)
    console.error("Error stack:", e instanceof Error ? e.stack : e)
    return (
      <Surface
        look={sg.nameCard.pill.error}
        style={styles.containerWrapper}
        contentStyle={styles.container}
      >
        <Text style={styles.errorText}>Error displaying post</Text>
      </Surface>
    )
  }
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    containerWrapper: {
      marginVertical: sg.space.tight,
    },
    container: {
      paddingVertical: sg.space.lg,
      paddingHorizontal: sg.space.lg,
    },
    repostHeader: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: sg.space.sm,
      gap: sg.space.tight,
    },
    repostText: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      color: sg.color.textMuted,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: sg.space.sm,
    },
    avatarRing: {
      borderRadius: sg.size.rowAvatar / 2,
      backgroundColor: sg.row.avatarFill,
    },
    avatarFallback: {
      backgroundColor: sg.row.avatarFill,
    },
    avatarTitle: {
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    userInfo: {
      marginLeft: sg.space.lg,
      flex: 1,
      gap: sg.space.xs / 2,
    },
    username: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      color: sg.color.text,
    },
    timestampContainer: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.xs,
    },
    timestamp: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      color: sg.color.textMuted,
      fontVariant: ["tabular-nums" as const],
    },
    content: {
      marginBottom: sg.space.xs,
    },
    contentCompact: {
      marginBottom: 0,
    },
    contentText: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      lineHeight: sg.type.rowTitle.lineHeight + sg.space.xs,
      color: sg.color.text,
    },
    linkText: {
      color: sg.color.text,
      textDecorationLine: "underline",
    },
    mentionText: {
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    mediaContainer: {
      marginTop: sg.space.lg,
      borderRadius: sg.space.lg,
      overflow: "hidden",
    },
    imageWrapper: {
      marginBottom: sg.space.sm,
    },
    mediaImage: {
      width: "100%",
      height: sg.size.heroHeight - sg.size.rowHeight * 1.5,
      borderRadius: sg.space.lg,
      backgroundColor: sg.row.avatarFill,
    },
    mediaImageCompact: {
      width: "100%",
      height: sg.size.heroHeight / 2,
      borderRadius: sg.space.sm,
      backgroundColor: sg.row.avatarFill,
    },
    moreImagesText: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      color: sg.color.textMuted,
      marginTop: sg.space.xs,
      fontVariant: ["tabular-nums" as const],
    },
    videoWrapper: {
      marginBottom: sg.space.sm,
    },
    videoPlaceholder: {
      width: "100%",
      height: sg.size.heroHeight - sg.size.rowHeight * 1.5,
      borderRadius: sg.space.lg,
      backgroundColor: sg.row.avatarFill,
      justifyContent: "center",
      alignItems: "center",
    },
    videoPlaceholderCompact: {
      width: "100%",
      height: sg.size.heroHeight / 2,
      borderRadius: sg.space.sm,
      backgroundColor: sg.row.avatarFill,
      justifyContent: "center",
      alignItems: "center",
    },
    videoText: {
      marginTop: sg.space.sm,
      fontFamily: sg.font.medium,
      fontSize: sg.type.rowTitle.size,
      color: sg.color.textMuted,
    },
    invoiceContainer: {
      marginTop: sg.space.lg,
      gap: sg.space.sm,
    },
    invoiceButton: {
      borderRadius: sg.secondaryButton.surface.radius,
    },
    invoiceContent: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.cardPillHeight,
      paddingHorizontal: sg.space.xl,
      gap: sg.space.sm,
    },
    invoiceText: {
      flex: 1,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
      color: sg.color.text,
    },
    errorText: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.rowTitle.size,
      color: sg.nameCard.address.errorName,
    },
    // The media viewer is always a dark field, so it takes Obsidian's values.
    modalContainer: {
      flex: 1,
      backgroundColor: obsidian.color.page,
      justifyContent: "center",
      alignItems: "center",
    },
    modalCloseButton: {
      position: "absolute",
      top: obsidian.size.headerHeight - obsidian.space.xs * 3,
      right: obsidian.space.page,
      zIndex: 10,
      borderRadius: obsidian.headerButton.radius,
    },
    modalCloseContent: {
      width: obsidian.size.headerButton,
      height: obsidian.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    modalScrollContent: {
      flexGrow: 1,
      justifyContent: "center",
      alignItems: "center",
    },
    modalImage: {
      width: Dimensions.get("window").width,
      height: Dimensions.get("window").height,
    },
    videoPlayerContainer: {
      width: Dimensions.get("window").width,
      height: Dimensions.get("window").height * 0.6,
      justifyContent: "center",
      alignItems: "center",
    },
    videoPlayer: {
      width: "100%",
      height: "100%",
    },
  }
})
