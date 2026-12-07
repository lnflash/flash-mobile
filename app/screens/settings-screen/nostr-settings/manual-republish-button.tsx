import { useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useState } from "react"
import { Pressable, ActivityIndicator, Alert, StyleSheet } from "react-native"
import { Text } from "@rneui/themed"
import Ionicons from "react-native-vector-icons/Ionicons"
import { getSigner } from "@app/nostr/signer"
import { pool } from "@app/utils/nostr/pool"
import {
  publishEventToRelays,
  verifyEventOnRelays,
  getPublishingRelays,
} from "@app/utils/nostr/publish-helpers"
import { useI18nContext } from "@app/i18n/i18n-react"

interface ManualRepublishButtonProps {
  username?: string | null
  lnDomain?: string
  onSuccess?: () => void
}

export const ManualRepublishButton: React.FC<ManualRepublishButtonProps> = ({
  username,
  lnDomain = "flashapp.me",
  onSuccess,
}) => {
  const { LL } = useI18nContext()
  const guide = useStyleGuide()
  const [isPublishing, setIsPublishing] = useState(false)

  const handleRepublishProfile = async () => {
    if (!username) {
      Alert.alert("Error", "Username not found. Please set your username first.")
      return
    }

    setIsPublishing(true)

    try {
      let signer
      try {
        signer = await getSigner()
      } catch {
        Alert.alert("Error", "No Nostr key found. Please create a profile first.")
        return
      }

      const pubKey = await signer.getPublicKey()
      const lud16 = `${username}@${lnDomain}`
      const nip05 = `${username}@${lnDomain}`

      console.log("\n🔄 MANUAL PROFILE REPUBLISH")
      console.log("=".repeat(60))
      console.log("Username:", username)
      console.log("Lightning address:", lud16)
      console.log("NIP-05:", nip05)
      console.log("Pubkey:", pubKey)

      // Create profile content
      const profileContent = {
        name: username,
        username: username,
        flash_username: username,
        lud16: lud16,
        nip05: nip05,
        about: `Flash user - ${username}`,
      }

      // Create kind-0 event
      const kind0Event = {
        kind: 0,
        pubkey: pubKey,
        content: JSON.stringify(profileContent),
        tags: [],
        created_at: Math.floor(Date.now() / 1000),
      }

      const signedEvent = await signer.signEvent(kind0Event)
      console.log("Event signed with ID:", signedEvent.id)

      // Get relays and publish
      const relays = getPublishingRelays("profile")
      console.log(`Will publish to ${relays.length} relays`)

      const result = await publishEventToRelays(
        pool,
        signedEvent,
        relays,
        "Manual Profile Republish",
      )

      console.log(`\n✅ Published to ${result.successCount}/${relays.length} relays`)

      // Verify after 2 seconds
      setTimeout(async () => {
        const verification = await verifyEventOnRelays(
          pool,
          signedEvent.id,
          [
            "wss://relay.damus.io",
            "wss://relay.primal.net",
            "wss://relay.islandbitcoin.com",
          ],
          0,
        )

        if (verification.found) {
          Alert.alert(
            "Success!",
            `Profile republished to ${result.successCount} relays and verified on major relays.\n\nLightning address: ${lud16}`,
            [{ text: "OK", onPress: onSuccess }],
          )
        } else {
          Alert.alert(
            "Partial Success",
            `Profile published to ${result.successCount} relays but verification failed. You may need to try again.`,
            [{ text: "OK" }],
          )
        }
      }, 2000)
    } catch (error) {
      console.error("Failed to republish profile:", error)
      Alert.alert("Error", "Failed to republish profile. Please try again.")
    } finally {
      setIsPublishing(false)
    }
  }

  return (
    <Pressable
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: guide.list.surface.fill,
        borderRadius: guide.secondaryButton.surface.radius,
        minHeight: guide.size.headerButton,
        marginTop: 10,
        marginHorizontal: 16,
        opacity: isPublishing ? guide.disabledOpacity : 1,
      }}
      onPress={handleRepublishProfile}
      disabled={isPublishing}
    >
      {isPublishing ? (
        <ActivityIndicator size="small" color={guide.color.text} style={styles.icon} />
      ) : (
        <Ionicons
          name="refresh-outline"
          size={20}
          color={guide.color.text}
          style={styles.icon}
        />
      )}
      <Text style={[styles.label, { color: guide.color.text }]}>
        {isPublishing ? "Publishing..." : "🔧 DEBUG: Republish Profile to Relays"}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  icon: { marginRight: 10 },
  label: { fontWeight: "bold" },
})
