import React, { useEffect, useState } from "react"
import { View, ActivityIndicator, Text, Alert } from "react-native"
import { useChatContext, useNostrAccountSync } from "../chat/chatContext"
import { EditProfileUI } from "./edit-profile-ui"
import { makeStyles } from "@rneui/themed"
import { GaloySecondaryButton } from "@app/components/atomic/galoy-secondary-button"
import { useI18nContext } from "@app/i18n/i18n-react" // <- i18n context
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

const EditNostrProfileScreen = () => {
  const { LL } = useI18nContext() // <- use LL
  const { userProfileEvent, refreshUserProfile } = useChatContext()
  useNostrAccountSync()
  const [fallbackToEmpty, setFallbackToEmpty] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)

  const sg = useStyleGuide()
  const styles = useStyles()

  const handleCreateProfileClick = () => {
    const pubkeyMessage = LL.Nostr.createProfilePubkeyMessage()

    Alert.alert(
      LL.Nostr.createProfileTitle(),
      `${LL.Nostr.createProfileWarning()} ${pubkeyMessage} ${LL.Nostr.createProfilePrompt()}`,
      [
        {
          text: LL.common.cancel(),
          style: "cancel",
        },
        {
          text: LL.common.ok(),
          onPress: () => {
            setFallbackToEmpty(true)
          },
        },
      ],
    )
  }

  useEffect(() => {
    if (!userProfileEvent && !fallbackToEmpty) {
      refreshUserProfile()

      // Delay showing the fallback UI by 2 seconds
      const timer = setTimeout(() => {
        setShowPrompt(true)
      }, 5000)

      return () => clearTimeout(timer)
    }
  }, [userProfileEvent, fallbackToEmpty])

  if (!userProfileEvent && !fallbackToEmpty) {
    return (
      <View style={styles.loadingContainer}>
        {!showPrompt ? (
          <ActivityIndicator size="large" color={sg.color.textMuted} />
        ) : (
          <Surface
            look={sg.list.surface}
            style={styles.promptPanel}
            contentStyle={styles.promptContent}
          >
            <ActivityIndicator size="large" color={sg.color.textMuted} />
            <Text style={styles.infoText} accessibilityRole="header">
              {LL.Nostr.profileNotFound()}
            </Text>
            <Text style={styles.infoDetail}>{LL.Nostr.promptToCreateProfile()}</Text>

            <GaloySecondaryButton
              title={LL.Nostr.createProfileButton()}
              onPress={handleCreateProfileClick}
              style={styles.createButton}
            />
          </Surface>
        )}
      </View>
    )
  }

  const profileData = userProfileEvent

  return (
    <View style={styles.container}>
      <EditProfileUI profileEvent={profileData} />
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
    loadingContainer: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: sg.space.page,
      backgroundColor: sg.color.page,
    },
    promptPanel: {
      alignSelf: "stretch",
    },
    promptContent: {
      alignItems: "center",
      padding: sg.space.page + sg.space.xs,
      gap: sg.space.lg,
    },
    infoText: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.button.size,
      color: sg.color.text,
      marginTop: sg.space.sm,
      textAlign: "center",
    },
    infoDetail: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight + sg.space.xs / 2,
      color: sg.color.textMuted,
      textAlign: "center",
    },
    createButton: {
      alignSelf: "stretch",
      minHeight: sg.size.headerButton,
      marginTop: sg.space.sm,
    },
  }
})

export default EditNostrProfileScreen
