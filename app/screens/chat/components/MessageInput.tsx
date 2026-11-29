import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "@app/components/style-guide/surface"
import React, { useState } from "react"
import { View, TextInput, TouchableOpacity, Text } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import ReactNativeHapticFeedback from "react-native-haptic-feedback"
import { nip19 } from "nostr-tools"
import { Rumor } from "@app/utils/nostr"
import { makeStyles, useTheme } from "@rneui/themed"

import { INPUT_PADDING_V, MAX_BOX_HEIGHT, MIN_BOX_HEIGHT } from "./composer-height"

type Props = {
  onSend: (text: string, replyToId?: string) => void
  replyTo: Rumor | null
  onCancelReply: () => void
  profileMap: Map<string, any>
}

export const MessageInput: React.FC<Props> = ({
  onSend,
  replyTo,
  onCancelReply,
  profileMap,
}) => {
  const [text, setText] = useState("")
  const {
    theme: { colors },
  } = useTheme()
  const styles = useStyles()
  const sg = useStyleGuide()

  const handleSend = () => {
    const trimmed = text.trim()
    if (!trimmed) return
    ReactNativeHapticFeedback.trigger("impactMedium", { enableVibrateFallback: true })
    onSend(trimmed, replyTo?.id)
    setText("")
    onCancelReply()
  }

  const replyAuthorProfile = replyTo ? profileMap.get(replyTo.pubkey) : null
  const replyAuthorName = replyTo
    ? replyAuthorProfile?.name ||
      replyAuthorProfile?.username ||
      nip19.npubEncode(replyTo.pubkey).slice(0, 10)
    : null

  return (
    <View style={styles.container}>
      {replyTo && (
        <View style={styles.replyBar}>
          <View style={styles.replyContent}>
            <Text style={styles.replyLabel}>Replying to {replyAuthorName}</Text>
            <Text style={styles.replyText} numberOfLines={1}>
              {replyTo.content}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onCancelReply}
            style={styles.replyClose}
            accessibilityRole="button"
            accessibilityLabel="Cancel reply"
          >
            <Icon name="close" size={18} color={colors.grey3} />
          </TouchableOpacity>
        </View>
      )}

      <Surface
        look={sg.nameCard.pill.normal}
        style={styles.composerShell}
        contentStyle={styles.inputRow}
      >
        {/* No controlled height: Fabric auto-sizes multiline inputs, and a
            state-driven height fights it (visible oscillation on iOS — see
            composer-height.ts). minHeight/maxHeight in the stylesheet bound
            the growth; content scrolls internally past the max. */}
        <TextInput
          style={styles.textInput}
          value={text}
          onChangeText={setText}
          placeholder="Message"
          placeholderTextColor={sg.color.textMuted}
          multiline
          maxLength={2000}
        />
        <TouchableOpacity
          style={[
            styles.sendButton,
            { backgroundColor: text.trim() ? sg.color.accent : sg.row.avatarFill },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !text.trim() }}
          onPress={handleSend}
          disabled={!text.trim()}
        >
          <Icon
            name="send"
            size={18}
            color={text.trim() ? sg.color.accentOnFill : sg.color.textMuted}
          />
        </TouchableOpacity>
      </Surface>
    </View>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    container: {
      borderTopWidth: 0.5,
      borderTopColor: sg.color.divider,
    },
    replyBar: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: sg.row.avatarFill,
      borderLeftWidth: 3,
      borderLeftColor: sg.color.textMuted,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.tight,
    },
    replyContent: {
      flex: 1,
    },
    replyLabel: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    replyText: {
      fontSize: sg.type.caption.size,
      color: sg.color.textMuted,
    },
    replyClose: {
      padding: sg.space.xs,
    },
    composerShell: { marginHorizontal: sg.space.lg, marginVertical: sg.space.xs },
    inputRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      backgroundColor: "transparent",
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.sm,
    },
    textInput: {
      flex: 1,
      minHeight: MIN_BOX_HEIGHT,
      maxHeight: MAX_BOX_HEIGHT,
      fontSize: sg.type.label.size,
      color: sg.color.text,
      paddingHorizontal: sg.space.lg,
      paddingVertical: INPUT_PADDING_V,
      borderRadius: 20,
      backgroundColor: sg.row.avatarFill,
      marginRight: sg.space.sm,
    },
    sendButton: {
      width: sg.size.headerButton,
      height: sg.size.headerButton,
      borderRadius: sg.headerButton.radius,
      justifyContent: "center",
      alignItems: "center",
    },
  }
})
