import React from "react"
import { Modal, TouchableOpacity, View } from "react-native"
import { Icon, Text, makeStyles, useTheme } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Surface } from "@app/components/style-guide"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

export type TransferOption = {
  icon: string
  title: string
  description: string
  onPress: () => void
  pending?: boolean
}

type Props = {
  visible: boolean
  title: string
  options: TransferOption[]
  onClose: () => void
}

const TransferOptionModal: React.FC<Props> = ({ visible, title, options, onClose }) => {
  const styles = useStyles()
  const guide = useStyleGuide()
  const { colors } = useTheme().theme
  const bottom = useSafeAreaInsets().bottom

  // A pending option keeps its own edge colour, so it still reads as waiting.
  const pendingLook = { ...guide.list.surface, borderColor: colors.warning }

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={[styles.backdrop, { backgroundColor: guide.sheet.scrim }]}
        activeOpacity={1}
        onPress={onClose}
      >
        <Surface
          look={guide.sheet.surface}
          contentStyle={[styles.modalContent, { paddingBottom: bottom || 10 }]}
        >
          <View style={styles.modalHeader}>
            <Text type="h01" style={styles.modalTitle}>
              {title}
            </Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Icon
                name={"close"}
                size={guide.size.icon.header}
                color={guide.headerIcon.color}
                type="ionicon"
              />
            </TouchableOpacity>
          </View>
          {options.map((option, index) => (
            <TouchableOpacity
              key={index}
              style={styles.optionBtn}
              onPress={option.onPress}
            >
              <Surface
                look={option.pending ? pendingLook : guide.list.surface}
                contentStyle={styles.optionContent}
              >
                <View style={styles.optionBadge}>
                  <Icon
                    type="ionicon"
                    name={option.icon}
                    size={guide.size.icon.more}
                    color={guide.row.glyph.color}
                  />
                </View>
                <View style={styles.optionTextWrapper}>
                  <Text type="p1" style={styles.optionTitle}>
                    {option.title}
                  </Text>
                  <Text type="p3" style={styles.optionDesc}>
                    {option.description}
                  </Text>
                </View>
                <Icon
                  type="ionicon"
                  name={"chevron-forward"}
                  size={guide.size.icon.seeAll}
                  color={guide.color.textMuted}
                />
              </Surface>
            </TouchableOpacity>
          ))}
        </Surface>
      </TouchableOpacity>
    </Modal>
  )
}

export default TransferOptionModal

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)
  return {
    backdrop: {
      flex: 1,
      justifyContent: "flex-end",
    },
    modalContent: {
      paddingTop: sg.space.page,
      paddingHorizontal: sg.space.page,
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: sg.space.xl,
    },
    modalTitle: {
      flex: 1,
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },
    closeBtn: {
      minWidth: sg.size.headerButton,
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    optionBtn: {
      marginBottom: sg.space.md,
    },
    optionContent: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.rowHeight + sg.space.xl,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.lg,
    },
    optionBadge: {
      width: sg.size.rowAvatar,
      height: sg.size.rowAvatar,
      borderRadius: sg.size.rowAvatar / 2,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: sg.row.avatarFill,
    },
    optionTextWrapper: {
      flex: 1,
      rowGap: sg.space.xs,
      marginHorizontal: sg.space.lg,
    },
    optionTitle: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },
    optionDesc: {
      color: sg.color.textMuted,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
    },
  }
})
