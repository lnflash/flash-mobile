import React from "react"
import { ScrollView, TouchableOpacity, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import Icon from "react-native-vector-icons/Ionicons"

import { Surface } from "@app/components/style-guide/surface"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { testProps } from "@app/utils/testProps"

import { PaidRecipient } from "./known-recipients"

type Props = {
  recipients: readonly PaidRecipient[]
  onSelect: (recipient: PaidRecipient) => void
}

/**
 * The people and Lightning addresses this account has paid before, under the
 * Send screen's destination field. Tapping one fills the field.
 *
 * The list scrolls inside a fixed height so a long history never pushes the
 * Next button off the screen.
 */
export const PaidBeforeList: React.FC<Props> = ({ recipients, onSelect }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()

  if (recipients.length === 0) return null

  return (
    <View {...testProps("paid-before-list")}>
      <Text style={styles.title}>{LL.SendBitcoinDestinationScreen.paidBefore()}</Text>
      <Surface look={sg.list.surface} style={styles.surface}>
        <ScrollView
          style={styles.scroll}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          {recipients.map((recipient, index) => (
            <TouchableOpacity
              key={recipient.key}
              {...testProps(`paid-before-${recipient.destination}`)}
              accessibilityRole="button"
              accessibilityLabel={recipient.destination}
              style={[styles.row, index > 0 && styles.rowDivider]}
              onPress={() => onSelect(recipient)}
            >
              <View style={styles.avatar}>
                <Icon
                  name={recipient.kind === "flash" ? "person-outline" : "flash-outline"}
                  size={18}
                  color={sg.row.glyph.color}
                />
              </View>
              <Text style={styles.name} numberOfLines={1} ellipsizeMode="middle">
                {recipient.destination}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </Surface>
    </View>
  )
}

const ROWS_BEFORE_SCROLLING = 4.5

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  title: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.rowTitle.size,
    color: sg.color.text,
    marginBottom: sg.space.sm,
  },
  surface: {
    width: "100%",
  },
  scroll: {
    // Half a row shows at the cut, so it is plain there is more to scroll to.
    maxHeight: sg.size.rowHeight * ROWS_BEFORE_SCROLLING,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: sg.size.rowHeight,
    paddingHorizontal: sg.space.lg,
    gap: sg.space.md,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: sg.row.avatarBorder,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: sg.row.avatarFill,
    borderWidth: 1,
    borderColor: sg.row.avatarBorder,
  },
  name: {
    flex: 1,
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
    color: sg.color.text,
  },
}))
