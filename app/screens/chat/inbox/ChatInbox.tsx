import React, { useEffect, useMemo, useRef, useState } from "react"
import { FlatList, Keyboard, Pressable, Text, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { makeStyles } from "@rneui/themed"
import { Event, nip19 } from "nostr-tools"

import { Surface } from "@app/components/style-guide/surface"
import { SUPPORT_CHAT_PUBKEY } from "@app/config"
import { useHomeAuthedQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { ChatStackParamList, RootStackParamList } from "@app/navigation/stack-param-lists"
import { nostrRuntime } from "@app/nostr/runtime/NostrRuntime"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { convertRumorsToGroups, getGroupId } from "@app/utils/nostr"
import { testProps } from "@app/utils/testProps"
import {
  listPaidRecipients,
  loadKnownRecipients,
} from "@app/screens/send-bitcoin-screen/known-recipients"

import { useChatContext, useChatMessages } from "../chatContext"
import { CreateGroupModal } from "../GroupChat/CreateGroupModal"
import { useGroupRelayUrls } from "../GroupChat/useGroupRelayUrls"
import { useNip29Groups } from "../GroupChat/useNip29Groups"
import { HistoryListItem } from "../historyListItem"
import { SearchListItem } from "../searchListItem"
import { UserSearchBar, UserSearchBarHandle, UserSearchState } from "../UserSearchBar"
import { ChatAvatar } from "./ChatAvatar"
import {
  InboxFilter,
  InboxGroup,
  InboxRow,
  buildInbox,
  isHexPubkey,
  participantsOf,
  textOf,
} from "./inbox-rows"
import { SupportRow } from "./SupportRow"

/** The most paid-before people listed under the contacts. */
const MAX_PAID_ROWS = 30

/** Profiles are asked for this many people at a time. */
const PROFILE_BATCH = 150

const profileName = (profile: NostrProfile | undefined, pubkey: string) =>
  textOf(profile?.name) ||
  textOf(profile?.username) ||
  textOf(profile?.nip05) ||
  nip19.npubEncode(pubkey).slice(0, 12) + "…"

/**
 * The Chat tab: one list. Flash Support, the user's private conversation with
 * support, is pinned first; then their direct messages, with a chip to narrow
 * the list to message requests. While group chat is available
 * (useGroupRelayUrls) the user's groups come after Support, with a chip of
 * their own. Search finds people and doubles as the contact list, and the
 * user's own picture opens their profile.
 */
export const ChatInbox: React.FC = () => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const navigation = useNavigation<StackNavigationProp<ChatStackParamList, "chatList">>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { profileMap, addEventToProfiles, userPublicKey, contactsEvent } =
    useChatContext()
  const { rumors } = useChatMessages()

  const [chosenFilter, setFilter] = useState<InboxFilter>("all")
  const [searchedUsers, setSearchedUsers] = useState<Chat[]>([])
  const [searchFocused, setSearchFocused] = useState(false)
  const [searchText, setSearchText] = useState("")
  const searchTextRef = useRef("")
  searchTextRef.current = searchText
  const [searchState, setSearchState] = useState<UserSearchState>("idle")
  const [showCreateGroup, setShowCreateGroup] = useState(false)
  // profileMap is a plain Map that does not re-render anything by itself.
  const [profilesSeen, setProfilesSeen] = useState(0)
  const searchRef = useRef<UserSearchBarHandle>(null)

  // No relays means no group chat: no groups, no Groups chip, no New group.
  const groupRelayUrls = useGroupRelayUrls()
  const groupChatAvailable = groupRelayUrls.length > 0
  const myGroups = useNip29Groups(userPublicKey || undefined, groupRelayUrls)
  // Without group chat there is no Groups list to stay on.
  const filter: InboxFilter =
    chosenFilter === "groups" && !groupChatAvailable ? "all" : chosenFilter

  const supportConversationId = userPublicKey
    ? getGroupId([userPublicKey, SUPPORT_CHAT_PUBKEY])
    : undefined

  const conversations = useMemo(() => convertRumorsToGroups(rumors || []), [rumors])
  const inbox = useMemo(
    () =>
      buildInbox(
        {
          conversations,
          supportConversationId,
          groups: groupChatAvailable ? myGroups : [],
          userPublicKey,
          contactsEvent,
        },
        filter,
      ),
    [
      conversations,
      supportConversationId,
      groupChatAvailable,
      myGroups,
      userPublicKey,
      contactsEvent,
      filter,
    ],
  )

  const contactPubkeys = useMemo(
    () =>
      contactsEvent
        ? Array.from(
            new Set(
              contactsEvent.tags
                .filter(
                  (t) => t[0] === "p" && isHexPubkey(t[1]) && t[1] !== userPublicKey,
                )
                .map((t) => t[1]),
            ),
          )
        : [],
    [contactsEvent, userPublicKey],
  )

  const searching = searchFocused || searchText.length > 0

  // The people this account has paid from this phone are contacts too. The
  // record is the app's own and is only read here: showing it publishes
  // nothing and never touches the user's Nostr contact list.
  const isAuthed = useIsAuthed()
  const { data: accountData } = useHomeAuthedQuery({
    skip: !isAuthed,
    fetchPolicy: "cache-first",
    errorPolicy: "all",
  })
  const accountId = accountData?.me?.id
  const [paidKeys, setPaidKeys] = useState<string[]>([])
  // The record belongs to one account: it is dropped the moment the account
  // changes or signs out, and when it cannot be read.
  useEffect(() => setPaidKeys([]), [accountId])
  useEffect(() => {
    if (!searching || !accountId) return undefined
    let current = true
    loadKnownRecipients(accountId)
      .then((keys) => current && setPaidKeys(keys))
      .catch(() => current && setPaidKeys([]))
    return () => {
      current = false
    }
  }, [searching, accountId])
  // Only Flash users: they are looked up by username like anyone typed into
  // the search. An outside lightning address is somewhere to pay, not a chat
  // name, and looking it up would only ask its provider about that person.
  const paidRows = useMemo(
    () =>
      listPaidRecipients(paidKeys, searchText)
        .filter((paid) => paid.kind === "flash")
        .slice(0, MAX_PAID_ROWS),
    [paidKeys, searchText],
  )

  // Android keeps the field focused when the keyboard is closed with Back,
  // which would leave the contact list up with no way back to the inbox.
  // The keyboard covers the bottom of the search list, so the list gets that
  // much room at its end and every row can be scrolled into view above it.
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (event) =>
      setKeyboardHeight(event.endCoordinates?.height ?? 0),
    )
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardHeight(0)
      if (searchTextRef.current === "") searchRef.current?.clear()
    })
    return () => {
      shown.remove()
      hidden.remove()
    }
  }, [])

  // One profile request for everyone in the list (and, while searching, for
  // the contacts), instead of one per row that was never closed.
  const wantedProfiles = useMemo(() => {
    const inList = participantsOf(Array.from(conversations.keys()), userPublicKey)
    const all = searching ? [...inList, ...contactPubkeys] : inList
    return Array.from(new Set(all))
  }, [conversations, userPublicKey, searching, contactPubkeys])
  const wantedKey = wantedProfiles.join(",")

  useEffect(() => {
    if (wantedProfiles.length === 0) return undefined
    const take = (event: Event) => {
      addEventToProfiles(event)
      setProfilesSeen((n) => n + 1)
    }
    // What another screen already fetched never reaches the callback.
    wantedProfiles.forEach((pubkey) => {
      const known = nostrRuntime.getEvent(`0:${pubkey}`)
      if (known && !profileMap.get(pubkey)) take(known)
    })
    const keys: string[] = []
    for (let i = 0; i < wantedProfiles.length; i += PROFILE_BATCH) {
      const authors = wantedProfiles.slice(i, i + PROFILE_BATCH)
      const key = `inboxProfiles:${authors.join(",")}`
      keys.push(key)
      nostrRuntime.ensureSubscription(key, { kinds: [0], authors }, take)
    }
    return () => keys.forEach((key) => nostrRuntime.releaseSubscription(key))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey])

  const contactRows = useMemo(() => {
    const needle = searchText.trim().toLowerCase()
    return contactPubkeys
      .map((pubkey) => {
        const profile = profileMap.get(pubkey) as NostrProfile | undefined
        return { pubkey, profile, name: profileName(profile, pubkey) }
      })
      .filter(
        (c) =>
          !needle ||
          c.name.toLowerCase().includes(needle) ||
          textOf(c.profile?.nip05).toLowerCase().includes(needle) ||
          textOf(c.profile?.lud16).toLowerCase().includes(needle),
      )
      .slice(0, 50)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactPubkeys, searchText, profilesSeen])

  const openGroup = (groupId: string) =>
    rootNavigation.navigate("Nip29GroupChat", { groupId })

  const openChatWith = (pubkey: string) => {
    if (!userPublicKey) return
    searchRef.current?.clear()
    navigation.navigate("messages", { groupId: getGroupId([pubkey, userPublicKey]) })
  }

  const renderGroup = (group: InboxGroup) => {
    const name = group.name || group.groupId
    const role = group.isAdmin ? LL.ChatScreen.groupAdmin() : LL.ChatScreen.groupMember()
    const meta = [role, group.about].filter(Boolean).join(" · ")
    return (
      <Pressable
        onPress={() => openGroup(group.groupId)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        accessibilityRole="button"
        testID={`inbox-group-${group.groupId}`}
      >
        <ChatAvatar uri={group.picture} name={name} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {meta}
          </Text>
        </View>
      </Pressable>
    )
  }

  const renderRow = ({ item }: { item: InboxRow }) => {
    if (item.kind === "support") {
      return <SupportRow groupId={item.groupId} groups={conversations} />
    }
    if (item.kind === "group") return renderGroup(item.group)
    return (
      <HistoryListItem
        item={item.groupId}
        groups={conversations}
        isRequest={item.kind === "request"}
      />
    )
  }

  const chip = (value: InboxFilter, label: string) => {
    const selected = filter === value
    return (
      <Pressable
        key={value}
        onPress={() => setFilter(value)}
        style={[styles.chip, selected && styles.chipSelected]}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        testID={`inbox-filter-${value}`}
      >
        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
          {label}
        </Text>
      </Pressable>
    )
  }

  const listFooter =
    filter === "groups" ? (
      <Pressable
        onPress={() => setShowCreateGroup(true)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        accessibilityRole="button"
        {...testProps("create-group")}
      >
        <View style={styles.addCircle}>
          <Icon name="add" size={22} color={sg.color.accent} />
        </View>
        <Text style={styles.addText}>{LL.ChatScreen.newGroup()}</Text>
      </Pressable>
    ) : null

  const showRequestsChip = inbox.requestCount > 0 || filter === "requests"

  const listEmpty = (
    <Text style={styles.hint} testID="inbox-empty">
      {filter === "requests" ? LL.ChatScreen.noRequests() : LL.ChatScreen.startHint()}
    </Text>
  )

  // Support is always there; the hint is about direct messages.
  const hasDirectMessages = inbox.rows.some(
    (row) => row.kind === "conversation" || row.kind === "request",
  )

  // Looking up your own name is not a person to message or add.
  const foundUsers = searchedUsers.filter((user) => user.id !== userPublicKey)

  // A tapped paid-before person opens as soon as the lookup finds them. The
  // wish is dropped when the lookup finds nobody, or the text is changed.
  const openWhenFound = useRef<string | null>(null)
  useEffect(() => {
    const wanted = openWhenFound.current
    if (!wanted) return
    if (searchText.trim().toLowerCase() !== wanted) {
      openWhenFound.current = null
      return
    }
    const found = searchedUsers.find((user) => user.id !== userPublicKey)
    if (found) {
      openWhenFound.current = null
      openChatWith(found.id)
    } else if (searchState === "none" || searchedUsers.length > 0) {
      openWhenFound.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, searchedUsers, searchState, userPublicKey])

  // With text typed this is a search, and its answer goes above everything
  // else in the list so contacts or paid-before people never hide it.
  let searchNote = ""
  if (searchText.trim() && foundUsers.length === 0) {
    if (searchedUsers.length > 0) {
      // The only match was the user's own name: say so instead of nothing.
      searchNote = LL.ChatScreen.thatsYou()
    } else if (searchState === "none") {
      const query = searchText.trim()
      const paidMatch = paidRows.find((paid) => paid.destination === query.toLowerCase())
      // Someone the account has paid who cannot be found has not set up chat.
      if (paidMatch)
        searchNote = LL.ChatScreen.notOnChatYet({ name: paidMatch.destination })
      // Otherwise "no one found" would sit above the contacts or paid-before
      // people that do match the text, so it shows only when nothing does.
      else if (contactRows.length === 0 && paidRows.length === 0)
        searchNote = LL.ChatScreen.noOneFound({ query })
    }
  }
  // With nothing typed this is the contact list, and the hint is for when
  // there is nobody to list yet.
  const nobodyYet =
    !searchText.trim() && contactRows.length === 0 && paidRows.length === 0

  const me = userPublicKey
    ? (profileMap.get(userPublicKey) as NostrProfile | undefined)
    : undefined

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {LL.ChatScreen.title()}
        </Text>
        <Pressable
          onPress={() =>
            userPublicKey &&
            navigation.navigate("contactDetails", { contactPubkey: userPublicKey })
          }
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={LL.ChatScreen.myProfile()}
          testID="inbox-my-profile"
        >
          <ChatAvatar uri={me?.picture} name={textOf(me?.name) || textOf(me?.username)} />
        </Pressable>
      </View>

      <UserSearchBar
        ref={searchRef}
        setSearchedUsers={setSearchedUsers}
        onFocusChange={setSearchFocused}
        onTextChange={setSearchText}
        onSearchStateChange={setSearchState}
        placeholder={LL.ChatScreen.searchPlaceholder()}
      />

      {searching ? (
        <FlatList
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.listContent,
            keyboardHeight > 0 && { paddingBottom: keyboardHeight },
          ]}
          testID="inbox-search-list"
          data={contactRows}
          keyExtractor={(c) => c.pubkey}
          ListHeaderComponent={
            <>
              {foundUsers.length > 0 && (
                <Surface look={sg.list.surface} style={styles.card}>
                  {foundUsers.map((user) => (
                    <SearchListItem key={user.id} item={user} />
                  ))}
                </Surface>
              )}
              {searchNote ? (
                <Text style={styles.hint} testID="inbox-search-empty">
                  {searchNote}
                </Text>
              ) : null}
              {contactRows.length > 0 ? (
                <Text style={styles.sectionLabel}>{LL.ChatScreen.yourContacts()}</Text>
              ) : null}
            </>
          }
          ListEmptyComponent={
            nobodyYet ? (
              <Text style={styles.hint} testID="inbox-search-empty">
                {LL.ChatScreen.noContactsYet()}
              </Text>
            ) : null
          }
          ListFooterComponent={
            // Hidden once a lookup has found someone, so the result is not buried.
            paidRows.length > 0 && foundUsers.length === 0 ? (
              <>
                <Text style={styles.sectionLabel}>{LL.ChatScreen.peopleYouPaid()}</Text>
                {paidRows.map((paid) => (
                  <Pressable
                    key={paid.key}
                    // One tap: looked up like typed text, and the chat opens
                    // as soon as they are found. If they are not on chat the
                    // search says so.
                    onPress={() => {
                      openWhenFound.current = paid.destination
                      searchRef.current?.search(paid.destination)
                    }}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                    testID={`inbox-paid-${paid.destination}`}
                  >
                    <ChatAvatar name={paid.destination} />
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {paid.destination}
                      </Text>
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        {LL.ChatScreen.paidFlashUser()}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </>
            ) : null
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => openChatWith(item.pubkey)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              accessibilityRole="button"
              testID={`inbox-contact-${item.pubkey}`}
            >
              <ChatAvatar uri={item.profile?.picture} name={item.name} />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.name}
                </Text>
                {textOf(item.profile?.nip05) &&
                textOf(item.profile?.nip05) !== item.name ? (
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {textOf(item.profile?.nip05)}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          )}
        />
      ) : (
        <>
          {/* "All" by itself is no choice to make, so the chips are left out. */}
          {groupChatAvailable || showRequestsChip ? (
            <View style={styles.chips} testID="inbox-filters">
              {chip("all", LL.ChatScreen.filterAll())}
              {groupChatAvailable ? chip("groups", LL.ChatScreen.filterGroups()) : null}
              {showRequestsChip
                ? chip(
                    "requests",
                    inbox.requestCount > 0
                      ? LL.ChatScreen.filterRequestsCount({ count: inbox.requestCount })
                      : LL.ChatScreen.filterRequests(),
                  )
                : null}
            </View>
          ) : null}
          <FlatList
            contentContainerStyle={styles.listContent}
            data={inbox.rows}
            extraData={profilesSeen}
            keyExtractor={(row) => row.key}
            renderItem={renderRow}
            ListFooterComponent={
              <>
                {listFooter}
                {filter !== "groups" && !hasDirectMessages ? listEmpty : null}
              </>
            }
          />
          <Pressable
            onPress={() => searchRef.current?.focus()}
            style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={LL.ChatScreen.newChat()}
            testID="inbox-new-chat"
          >
            <Icon name="add" size={28} color={sg.color.accentOnFill} />
          </Pressable>
        </>
      )}

      {groupChatAvailable ? (
        <CreateGroupModal
          visible={showCreateGroup}
          onClose={() => setShowCreateGroup(false)}
          onCreated={(groupId) => {
            setShowCreateGroup(false)
            openGroup(groupId)
          }}
          relayUrls={groupRelayUrls}
        />
      ) : null}
    </View>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    flex: { flex: 1 },
    header: {
      minHeight: sg.size.headerHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: sg.space.page,
    },
    title: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
      fontSize: 24,
    },
    chips: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: sg.space.sm,
      paddingHorizontal: sg.space.page,
      paddingBottom: sg.space.sm,
    },
    chip: {
      minHeight: 36,
      justifyContent: "center",
      paddingHorizontal: sg.space.xl,
      borderRadius: 18,
      backgroundColor: sg.row.avatarFill,
    },
    chipSelected: { backgroundColor: sg.color.accent },
    chipText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
    },
    chipTextSelected: { color: sg.color.accentOnFill },
    listContent: {
      flexGrow: 1,
      paddingHorizontal: sg.space.sm,
      // Room for the round button over the end of the list.
      paddingBottom: sg.size.actionHeight + sg.space.page,
    },
    card: { marginHorizontal: sg.space.lg, marginBottom: sg.space.sm },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.md,
    },
    rowText: { flex: 1, minWidth: 0 },
    rowTitle: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
    },
    rowMeta: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      marginTop: sg.space.xs,
    },
    sectionLabel: {
      color: sg.color.textMuted,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.caption.size,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.sm,
    },
    hint: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      textAlign: "center",
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.xxl,
    },
    addCircle: {
      width: sg.size.rowAvatar,
      height: sg.size.rowAvatar,
      borderRadius: sg.size.rowAvatar / 2,
      backgroundColor: sg.row.avatarFill,
      alignItems: "center",
      justifyContent: "center",
    },
    addText: {
      color: sg.color.accentText,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
    },
    fab: {
      position: "absolute",
      right: sg.space.page,
      bottom: sg.space.page,
      width: sg.size.rowHeight,
      height: sg.size.rowHeight,
      borderRadius: sg.size.rowHeight / 2,
      backgroundColor: sg.color.accent,
      alignItems: "center",
      justifyContent: "center",
      boxShadow: "0 6px 14px rgba(0, 120, 86, 0.28)",
    },
    pressed: { opacity: 0.85 },
  }
})
