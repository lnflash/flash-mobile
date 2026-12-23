import { useTheme } from "@rneui/themed"
import * as React from "react"
import { useState } from "react"
import { ActivityIndicator, Text, View } from "react-native"

import { Screen } from "../../components/screen"

import { useI18nContext } from "@app/i18n/i18n-react"
import { nip19 } from "nostr-tools"
import { fetchSecretFromLocalStorage } from "@app/utils/nostr"
import { useStyles } from "./style"
import { useChatContext } from "./chatContext"
import { useFocusEffect } from "@react-navigation/native"
import { ImportNsecModal } from "../../components/import-nsec/import-nsec-modal"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useHomeAuthedQuery } from "@app/graphql/generated"
import { ChatInbox } from "./inbox/ChatInbox"

export const NIP17Chat: React.FC = () => {
  const styles = useStyles()
  const {
    theme: { colors },
  } = useTheme()
  const isAuthed = useIsAuthed()
  const { data: dataAuthed } = useHomeAuthedQuery({
    skip: !isAuthed,
    fetchPolicy: "network-only",
    errorPolicy: "all",
  })

  const { resetChat, userPublicKey } = useChatContext()

  const [initialized, setInitialized] = useState(false)
  const [showImportModal, setShowImportModal] = useState<boolean>(false)
  // Nothing sets this yet; kept so the mismatch check reads as it did.
  const [skipMismatchCheck] = useState<boolean>(false)
  const { LL } = useI18nContext()

  // ------------------------
  // Initialize on mount
  // ------------------------
  React.useEffect(() => {
    async function initialize() {
      const secretKeyString = await fetchSecretFromLocalStorage()
      if (!secretKeyString) {
        setShowImportModal(true)
        return
      }

      const accountNpub = dataAuthed?.me?.npub
      if (userPublicKey) {
        const storedNpub = nip19.npubEncode(userPublicKey)
        if (!skipMismatchCheck && accountNpub && storedNpub !== accountNpub) {
          setShowImportModal(true)
        }
      }

      setInitialized(true)
    }

    initialize()
  }, [dataAuthed, userPublicKey, skipMismatchCheck])

  // ------------------------
  // Focus effect for secret key / import modal check
  // ------------------------
  useFocusEffect(
    React.useCallback(() => {
      let isMounted = true
      async function checkSecretKey() {
        if (!isMounted) return
        const secretKeyString = await fetchSecretFromLocalStorage()
        if (!secretKeyString) {
          setShowImportModal(true)
          return
        }
        if (userPublicKey) {
          const accountNpub = dataAuthed?.me?.npub
          const storedNpub = nip19.npubEncode(userPublicKey)
          if (!skipMismatchCheck && accountNpub && storedNpub !== accountNpub) {
            setShowImportModal(true)
          }
        }
      }

      if (initialized) checkSecretKey()

      return () => {
        isMounted = false
      }
    }, [dataAuthed, skipMismatchCheck, initialized, userPublicKey]),
  )

  // ------------------------
  // Render
  // ------------------------
  return (
    <Screen handlesKeyboard style={styles.flex}>
      {userPublicKey && !showImportModal ? (
        <ChatInbox />
      ) : (
        <View style={styles.activityIndicatorContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>{LL.ChatScreen.loadingChat()}</Text>
        </View>
      )}

      <ImportNsecModal
        isActive={showImportModal}
        onCancel={() => setShowImportModal(false)}
        onSubmit={() => resetChat()}
      />
    </Screen>
  )
}
