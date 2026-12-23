import { useChatContext, useChatMessages } from "@app/screens/chat/chatContext"
import { getUnreadConversationsCount, subscribeToLastSeen } from "@app/screens/chat/utils"
import { convertRumorsToGroups } from "@app/utils/nostr"
import React, { useEffect, useState } from "react"
import { View, Text, StyleSheet } from "react-native"

const NotificationBadge: React.FC = () => {
  const { userPublicKey, contactsEvent } = useChatContext()
  const { rumors } = useChatMessages()
  const [count, setCount] = useState(0)
  // Recounted when the messages or contacts change, or a conversation is
  // read. It used to recount on every render of the tab bar, reading every
  // storage key each time.
  useEffect(() => {
    let live = true
    const recount = async () => {
      // Message requests (strangers the user has not answered) never count.
      const fetchedCount = await getUnreadConversationsCount(
        convertRumorsToGroups(rumors),
        { userPublicKey, contactsEvent },
      )
      if (live) setCount(fetchedCount)
    }
    recount()
    const unsubscribe = subscribeToLastSeen(recount)
    return () => {
      live = false
      unsubscribe()
    }
  }, [rumors, userPublicKey, contactsEvent])

  if (count <= 0) return null

  return (
    <View style={styles.container}>
      <Text style={styles.text}>{count}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    right: -10,
    top: -5,
    backgroundColor: "green",
    borderRadius: 10,
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    color: "white",
    fontWeight: "bold",
    fontSize: 12,
  },
})

export default NotificationBadge
