import { useStyles } from "./style"
import { Image, Pressable, Text, TouchableOpacity, View } from "react-native"
import { useNavigation, CommonActions } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { ChatStackParamList } from "@app/navigation/stack-param-lists"
import { nip19 } from "nostr-tools"
import { useChatContext } from "./chatContext"
import { addToContactList } from "@app/utils/nostr"
import Icon from "react-native-vector-icons/Ionicons"
import { getContactsFromEvent } from "./utils"
import { useState } from "react"
import { ActivityIndicator } from "react-native"
import { getSigner } from "@app/nostr/signer"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { saveJson } from "@app/utils/storage"

// Featured profile detection
import { isFeaturedPubkey } from "@app/utils/featured-profile"
import { logFeaturedProfileSelected } from "@app/utils/analytics"

interface SearchListItemProps {
  item: Chat
}
export const SearchListItem: React.FC<SearchListItemProps> = ({ item }) => {
  const { contactsEvent, setContactsEvent, userPublicKey } = useChatContext()
  const [isLoading, setIsLoading] = useState(false)

  const isUserAdded = () => {
    if (!contactsEvent) return false
    let existingContacts = getContactsFromEvent(contactsEvent)
    return existingContacts.map((p: NostrProfile) => p.pubkey).includes(item.id)
  }

  const styles = useStyles()
  const sg = useStyleGuide()
  const navigation = useNavigation<StackNavigationProp<ChatStackParamList, "chatList">>()

  // Is this the featured profile?
  const isFeaturedProfile = isFeaturedPubkey(item.id)

  const getIcon = () => {
    const itemPubkey = item.groupId.split(",").filter((p) => p !== userPublicKey)[0]
    if (contactsEvent)
      return getContactsFromEvent(contactsEvent).filter((c) => c.pubkey! === itemPubkey)
        .length === 0
        ? "person-add"
        : "checkmark-outline"
    else return "person-add"
  }

  const handleAddContact = async () => {
    if (isUserAdded()) return
    try {
      setIsLoading(true)
      const signer = await getSigner()
      // The user tapped "add contact", so a first list may be started, but
      // only once the relays positively answer that none exists.
      const updatedContacts = await addToContactList({
        signer,
        hexPubKeysToAdd: [item.id],
        contactsEvent,
        createIfNone: true,
      })
      if (updatedContacts) {
        setContactsEvent(updatedContacts)
        await saveJson(`contacts_event:${updatedContacts.pubkey}`, updatedContacts)
      }
    } catch (error) {
      console.error("Error adding contact:", error)
    } finally {
      setIsLoading(false)
    }
  }

  const handlePress = () => {
    if (isFeaturedProfile) {
      logFeaturedProfileSelected({ discoveryMethod: "search" })
      // FeaturedProfileView is registered on the root navigator — dispatch upward
      // so the chat stack's typing stays intact for the normal messages flow.
      navigation.getParent()?.dispatch(
        CommonActions.navigate({
          name: "FeaturedProfileView",
          params: { entryPoint: "search" },
        }),
      )
      return
    }
    navigation.navigate("messages", {
      groupId: item.groupId,
    })
  }

  const avatarUri =
    item.picture ||
    "https://pfp.nostr.build/520649f789e06c2a3912765c0081584951e91e3b5f3366d2ae08501162a5083b.jpg"

  return (
    <Pressable
      key={item.id}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.searchRow,
        isFeaturedProfile && styles.featuredRow,
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
    >
      <View style={styles.searchRowMain}>
        {isFeaturedProfile ? (
          <View style={styles.avatarContainer}>
            <Image source={{ uri: avatarUri }} style={styles.profilePicture} />
            <View style={styles.featuredBadge}>
              <Icon name="key" size={12} color={sg.row.badgeRing} />
            </View>
          </View>
        ) : (
          <Image source={{ uri: avatarUri }} style={styles.profilePicture} />
        )}
        <View style={styles.searchRowText}>
          <Text
            style={[styles.itemText, isFeaturedProfile && styles.featuredTitle]}
            numberOfLines={2}
          >
            {item.alias ||
              item.username ||
              item.name ||
              item.lud16 ||
              nip19.npubEncode(item.id)}
          </Text>
        </View>
      </View>

      {isFeaturedProfile ? (
        <Icon name="arrow-forward" size={24} color={sg.color.text} />
      ) : isLoading ? (
        <ActivityIndicator size="small" color={sg.color.accent} />
      ) : (
        <TouchableOpacity
          onPress={handleAddContact}
          style={styles.searchAction}
          accessibilityRole="button"
          accessibilityLabel={isUserAdded() ? "Contact added" : "Add contact"}
        >
          <Icon name={getIcon()!} size={24} color={sg.color.accent} />
        </TouchableOpacity>
      )}
    </Pressable>
  )
}
