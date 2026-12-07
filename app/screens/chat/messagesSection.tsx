import * as React from "react"
import { useMemo, useState } from "react"
import { Pressable, Text, View } from "react-native"
import { FlatList } from "react-native-gesture-handler"
import Icon from "react-native-vector-icons/Ionicons"

import { Surface } from "@app/components/style-guide/surface"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { Rumor } from "@app/utils/nostr"

import { useChatContext } from "./chatContext"
import { HistoryListItem } from "./historyListItem"
import { useStyles } from "./style"
import { splitConversationsAndRequests } from "./utils"

interface MessagesSectionProps {
  /** Direct message groups, keyed by group id, from convertRumorsToGroups. */
  groups: Map<string, Rumor[]>
  /** The group ids in display order (newest first). */
  groupIds: string[]
  /** Shown when there is neither a conversation nor a request. */
  emptyComponent: React.ReactElement
}

/**
 * The chat tab's direct messages: a "Messages" heading, the conversations,
 * and below them a collapsed "Message requests" row holding the DMs from
 * strangers the user has not answered (see splitConversationsAndRequests).
 */
export const MessagesSection: React.FC<MessagesSectionProps> = ({
  groups,
  groupIds,
  emptyComponent,
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { userPublicKey, contactsEvent } = useChatContext()
  const [showRequests, setShowRequests] = useState(false)

  const { conversations, requests } = useMemo(
    () =>
      splitConversationsAndRequests(groupIds, groups, { userPublicKey, contactsEvent }),
    [groupIds, groups, userPublicKey, contactsEvent],
  )

  const requestsFooter =
    requests.length > 0 ? (
      <View>
        <Pressable
          onPress={() => setShowRequests((shown) => !shown)}
          style={({ pressed }) => [styles.requestsRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityState={{ expanded: showRequests }}
          testID="message-requests-toggle"
        >
          <View style={styles.requestAvatar}>
            <Icon name="mail-unread-outline" size={20} style={styles.requestAvatarIcon} />
          </View>
          <View style={styles.historyText}>
            <Text style={styles.itemText}>{LL.ChatScreen.messageRequests()}</Text>
            <Text style={styles.messageText} numberOfLines={1}>
              {LL.ChatScreen.messageRequestsHint()}
            </Text>
          </View>
          <Text style={styles.requestsCount} testID="message-requests-count">
            {requests.length}
          </Text>
          <Icon
            name={showRequests ? "chevron-down" : "chevron-forward"}
            size={16}
            style={styles.requestAvatarIcon}
          />
        </Pressable>
        {showRequests &&
          requests.map((groupId) => (
            <HistoryListItem key={groupId} item={groupId} groups={groups} isRequest />
          ))}
      </View>
    ) : null

  return (
    <>
      <View style={styles.groupsHeaderRow}>
        <Text style={styles.groupsHeaderText}>{LL.ChatScreen.messagesHeading()}</Text>
      </View>
      <Surface
        look={sg.list.surface}
        style={styles.listCard}
        contentStyle={styles.listCardContent}
      >
        <FlatList
          style={styles.flex}
          contentContainerStyle={styles.listContainer}
          data={conversations}
          ListEmptyComponent={requests.length > 0 ? null : emptyComponent}
          ListFooterComponent={requestsFooter}
          scrollEnabled={true}
          renderItem={({ item }) => <HistoryListItem item={item} groups={groups} />}
          keyExtractor={(item) => item}
        />
      </Surface>
    </>
  )
}
