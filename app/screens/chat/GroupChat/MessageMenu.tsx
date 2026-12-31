import React, { useState } from "react"
import { Modal, Pressable } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Icon from "react-native-vector-icons/Ionicons"
import { Text, makeStyles } from "@rneui/themed"

import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

export type MenuItem = {
  key: string
  label: string
  icon: string
  /** Asked in the menu itself before anything happens. */
  question?: string
  onPress: () => void
}

type Props = {
  /** None: the menu is closed. */
  items: MenuItem[]
  onClose: () => void
}

/**
 * What can be done with one message, as a sheet from the bottom. A question is
 * asked in the same sheet: Android's own dialog holds three buttons at most,
 * and iOS can drop a dialog that opens while a sheet closes.
 */
export const MessageMenu: React.FC<Props> = ({ items, onClose }) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const insets = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const [asking, setAsking] = useState<MenuItem | null>(null)

  const close = () => {
    setAsking(null)
    onClose()
  }
  const act = (item: MenuItem) => {
    close()
    item.onPress()
  }

  const row = (item: MenuItem, onPress: () => void) => (
    <Pressable
      key={item.key}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      testID={`group-menu-${item.key}`}
    >
      <Icon name={item.icon} size={20} color={sg.color.textMuted} />
      <Text style={styles.label}>{item.label}</Text>
    </Pressable>
  )

  return (
    <Modal
      visible={items.length > 0}
      transparent
      animationType="slide"
      onRequestClose={close}
    >
      <Pressable style={styles.backdrop} onPress={close} accessible={false}>
        <Pressable
          style={[styles.sheet, { paddingBottom: insets.bottom + sg.space.lg }]}
          accessible={false}
        >
          {asking ? (
            <>
              <Text style={styles.question}>{asking.question}</Text>
              {row({ ...asking, key: "confirm" }, () => act(asking))}
            </>
          ) : (
            items.map((item) =>
              row(item, () => (item.question ? setAsking(item) : act(item))),
            )
          )}
          {row(
            { key: "cancel", label: LL.common.cancel(), icon: "close", onPress: close },
            close,
          )}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    backdrop: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: sg.sheet.scrim,
    },
    sheet: {
      backgroundColor: sg.nameCard.field.fill,
      borderTopLeftRadius: sg.sheet.surface.radius,
      borderTopRightRadius: sg.sheet.surface.radius,
      paddingTop: sg.space.lg,
      paddingHorizontal: sg.space.sm,
    },
    row: {
      minHeight: sg.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      paddingHorizontal: sg.space.lg,
    },
    pressed: { opacity: 0.85 },
    label: {
      flex: 1,
      color: sg.color.text,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
    },
    question: {
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      lineHeight: 22,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.md,
    },
  }
})
