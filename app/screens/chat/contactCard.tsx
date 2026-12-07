// ContactCard.tsx
import React from "react"
import { Image, Pressable, View, Text } from "react-native"
import { nip19 } from "nostr-tools"
import { useStyles } from "./style"

interface ContactCardProps {
  item: any
  profileMap?: Map<string, NostrProfile>
  isSelf?: boolean
  onPress: () => void
}

const ContactCard: React.FC<ContactCardProps> = ({
  item,
  profileMap,
  isSelf,
  onPress,
}) => {
  const styles = useStyles()

  const getContactMetadata = (contact: any) => {
    let profile = profileMap?.get(contact.pubkey || "")
    let displayName
    try {
      displayName =
        profile?.nip05 ||
        profile?.name ||
        profile?.username ||
        nip19.npubEncode(contact.pubkey!).slice(0, 9) + ".."
    } catch (e) {
      displayName = contact.pubkey.slice(0, 9) + "..."
    }
    return {
      displayName:
        profile?.name ||
        profile?.username ||
        nip19.npubEncode(contact.pubkey!).slice(0, 12) + "...",
      nip05: profile?.nip05,
    }
  }

  const metadata = getContactMetadata(item)

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.contactRow,
        isSelf && styles.contactSelfRow,
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
    >
      <Image
        source={{
          uri:
            profileMap?.get(item.pubkey!)?.picture ||
            "https://pfp.nostr.build/520649f789e06c2a3912765c0081584951e91e3b5f3366d2ae08501162a5083b.jpg",
        }}
        style={styles.profilePicture}
      />
      <View style={styles.contactText}>
        <View style={styles.nameRow}>
          <Text style={styles.contactName} numberOfLines={2}>
            {metadata.displayName}
          </Text>
          {isSelf && (
            <View style={styles.contactSelfBadge}>
              <Text style={styles.contactSelfText}>You</Text>
            </View>
          )}
        </View>
        {metadata.nip05 && (
          <Text style={styles.contactMeta} numberOfLines={1}>
            {metadata.nip05}
          </Text>
        )}
      </View>
    </Pressable>
  )
}

export default ContactCard
