import React, { useEffect, useState } from "react"
import { FlatList, Text, View, ActivityIndicator } from "react-native"
import { useStyles } from "./style"
import { useChatContext } from "./chatContext"
import { Event } from "nostr-tools"
import { useNavigation } from "@react-navigation/native"
import { useTheme } from "@rneui/themed"
import { StackNavigationProp } from "@react-navigation/stack"
import { ChatStackParamList } from "@app/navigation/stack-param-lists"
import { UserSearchBar } from "./UserSearchBar"
import { SearchListItem } from "./searchListItem"
import { getContactsFromEvent } from "./utils"
import ContactCard from "./contactCard"
import { useI18nContext } from "@app/i18n/i18n-react"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

const Contacts: React.FC = () => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const [searchedUsers, setSearchedUsers] = useState<Chat[]>([])
  const { profileMap, contactsEvent, addEventToProfiles, userPublicKey } =
    useChatContext()
  const navigation = useNavigation<StackNavigationProp<ChatStackParamList, "chatList">>()
  const { theme } = useTheme()
  const colors = theme.colors
  const { LL } = useI18nContext()

  const [showAltMessage, setShowAltMessage] = useState(false)
  // profileMap is a plain Map that does not re-render anything by itself.
  const [, setProfilesSeen] = useState(0)

  // Show alternative message if loading takes too long
  useEffect(() => {
    const timer = setTimeout(() => setShowAltMessage(true), 3000)
    return () => clearTimeout(timer)
  }, [])

  // Fetch contacts once and subscribe for live updates
  useEffect(() => {
    if (!contactsEvent) return

    const contactPubkeys = contactsEvent.tags.filter((p) => p[0] === "p").map((p) => p[1])
    const subKey = `contacts:${contactPubkeys.join(",")}`

    nostrRuntime.ensureSubscription(
      subKey,
      { kinds: [0], authors: contactPubkeys },
      (event: Event) => {
        addEventToProfiles(event)
        setProfilesSeen((n) => n + 1)
      },
    )
  }, [contactsEvent])

  const ListEmptyContent = (
    <View style={styles.activityIndicatorContainer}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  )

  const NoContactsContent = (
    <View style={styles.emptyStateContainer}>
      <Surface look={sg.list.surface}>
        <View style={styles.emptyCardContent}>
          <Text style={styles.emptyListText}>{LL.Nostr.Contacts.noCantacts()}</Text>
        </View>
      </Surface>
    </View>
  )

  const navigateToContactDetails = (contactPubkey: string) => {
    navigation.navigate("contactDetails", {
      contactPubkey,
    })
  }

  return (
    <View style={styles.flex}>
      <UserSearchBar setSearchedUsers={setSearchedUsers} />

      {searchedUsers.length !== 0 ? (
        <Surface
          look={sg.list.surface}
          style={styles.listCard}
          contentStyle={styles.listCardContent}
        >
          <FlatList
            style={styles.flex}
            contentContainerStyle={styles.listContainer}
            data={searchedUsers}
            ListEmptyComponent={ListEmptyContent}
            renderItem={({ item }) => <SearchListItem item={item} />}
            keyExtractor={(item) => item.id}
          />
        </Surface>
      ) : contactsEvent ? (
        <Surface
          look={sg.list.surface}
          style={styles.listCard}
          contentStyle={styles.listCardContent}
        >
          <FlatList
            style={styles.flex}
            contentContainerStyle={styles.listContainer}
            data={getContactsFromEvent(contactsEvent).sort((a, b) => {
              if (a.pubkey === userPublicKey) return -1
              if (b.pubkey === userPublicKey) return 1
              return 0
            })}
            ListEmptyComponent={NoContactsContent}
            renderItem={({ item }) => (
              <ContactCard
                item={item}
                profileMap={profileMap}
                isSelf={item.pubkey === userPublicKey}
                onPress={() => navigateToContactDetails(item.pubkey)}
              />
            )}
            keyExtractor={(item) => item.pubkey!}
          />
        </Surface>
      ) : (
        <View style={styles.activityIndicatorContainer}>
          {showAltMessage ? (
            <>
              <ActivityIndicator
                size="small"
                color={colors.primary}
                style={{ transform: [{ scale: 0.7 }] }}
              />
              <Text style={styles.loadingText}>{LL.Nostr.Contacts.stillLoading()}</Text>
            </>
          ) : (
            <ActivityIndicator size="large" color={colors.primary} />
          )}
        </View>
      )}
    </View>
  )
}

export default Contacts
