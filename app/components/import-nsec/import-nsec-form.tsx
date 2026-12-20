import React, { useState } from "react"
import { Input, makeStyles } from "@rneui/themed"
import { View, Alert } from "react-native"
import { useHomeAuthedQuery, useUserUpdateNpubMutation } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { importNsec } from "./utils"
import { getPublicKey, nip19 } from "nostr-tools"
import { PrimaryBtn } from "../buttons"
import { useI18nContext } from "@app/i18n/i18n-react"
import { usePersistentStateContext } from "@app/store/persistent-state"

interface NsecInputFormProps {
  onSubmit: (nsec: string, success: boolean) => void
}

export const NsecInputForm: React.FC<NsecInputFormProps> = ({ onSubmit }) => {
  const [nsec, setNsec] = useState<string>("")
  const [error, setError] = useState<string | null>(null)
  const [userUpdateNpubMutation] = useUserUpdateNpubMutation()
  const isAuthed = useIsAuthed()
  const { data: dataAuthed } = useHomeAuthedQuery({
    skip: !isAuthed,
    fetchPolicy: "cache-first",
    errorPolicy: "all",
  })
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { persistentState, updateState } = usePersistentStateContext()

  const handleInputChange = (text: string) => {
    setNsec(text)
    setError(null)
  }

  const handleSubmit = async () => {
    const success = await importNsec(nsec, {
      onError: setError,
      updateFlashBackend: async () => {
        const { data } = await userUpdateNpubMutation({
          variables: {
            input: {
              npub: nip19.npubEncode(getPublicKey(nip19.decode(nsec).data as Uint8Array)),
            },
          },
        })
        // A refused key (NPUB_NOT_AVAILABLE) is not this account's to own.
        return (data?.userUpdateNpub?.errors ?? []).length === 0
      },
      accountId: dataAuthed?.me?.id,
    })
    if (success) {
      // With chat off there is no Chat tab, so an imported key would seem to
      // have done nothing. Say so and offer the switch; never flip it unasked.
      if (persistentState.chatEnabled) {
        Alert.alert(LL.ChatScreen.keyImported())
      } else {
        Alert.alert(LL.ChatScreen.keyImported(), LL.ChatScreen.chatOffAfterImport(), [
          { text: LL.ChatScreen.notNow(), style: "cancel" },
          {
            text: LL.ChatScreen.turnOnChat(),
            onPress: () =>
              updateState((state) =>
                state ? { ...state, chatEnabled: true } : undefined,
              ),
          },
        ])
      }
    }
    onSubmit(nsec, success)
  }
  return (
    <View style={styles.form}>
      <Input
        value={nsec}
        onChangeText={handleInputChange}
        placeholder="nsec1..."
        placeholderTextColor={sg.color.textMuted}
        errorMessage={error || ""}
        containerStyle={styles.inputContainer}
        inputContainerStyle={styles.inputContainerStyle}
        inputStyle={styles.input}
        labelStyle={styles.inputLabel}
        errorStyle={styles.errorText}
      />
      <PrimaryBtn label={"Submit"} onPress={handleSubmit} />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    form: {
      gap: sg.space.xl,
    },
    inputContainer: {
      width: "100%",
      maxWidth: "100%",
      paddingHorizontal: 0,
      margin: 0,
    },
    inputContainerStyle: {
      minHeight: sg.size.rowHeight,
      borderRadius: sg.size.rowHeight / 2,
      borderWidth: sg.nameCard.field.border,
      borderBottomWidth: sg.nameCard.field.border,
      borderColor: sg.nameCard.field.idleBorder,
      backgroundColor: sg.nameCard.field.fill,
      boxShadow: sg.nameCard.field.shadow,
      paddingHorizontal: sg.space.xl,
    },
    inputLabel: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
      color: sg.color.textMuted,
      marginBottom: sg.space.xs,
      marginTop: sg.space.xs,
    },
    input: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.button.size,
      color: sg.color.text,
      minHeight: sg.size.rowHeight,
      paddingVertical: 0,
      paddingHorizontal: 0,
    },
    errorText: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      color: sg.nameCard.danger,
      marginTop: sg.space.xs,
    },
  }
})
