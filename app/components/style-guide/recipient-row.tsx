import React from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { SgIcon } from "./sg-icon"
import { Surface } from "./surface"
import FlashBolt from "./transaction-art/flash-bolt.svg"
import Lightning from "./transaction-art/lightning.svg"

/** How a recipient is reached: inside Flash, or over Lightning. */
export type RecipientRoute = "flash" | "lightning"

/** Rows shown before the card scrolls; the half row says there is more. */
const ROWS_BEFORE_SCROLLING = 4.5

/** The letter a recipient's disc carries. */
export const recipientInitial = (name: string): string => {
  const first = Array.from(name.trim()).find((char) => /[\p{L}\p{N}]/u.test(char))
  return (first ?? "?").toUpperCase()
}

type DiscProps = {
  name: string
  route: RecipientRoute
}

/**
 * A recipient's disc: the lit round surface the header buttons use, carrying
 * the recipient's initial, with a small mark for how they are reached.
 */
export const RecipientDisc: React.FC<DiscProps> = ({ name, route }) => {
  const sg = useStyleGuide()
  const disc = sg.size.rowAvatar
  const badge = sg.size.rowBadge
  const Mark = route === "flash" ? FlashBolt : Lightning
  return (
    <View
      style={{ width: disc, height: disc }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Surface
        look={{ ...sg.headerButton, radius: disc / 2 }}
        style={{ width: disc, height: disc }}
        contentStyle={styles.center}
      >
        <Text
          style={{
            color: sg.headerIcon.color,
            fontFamily: sg.font.semibold,
            fontSize: sg.type.label.size,
          }}
        >
          {recipientInitial(name)}
        </Text>
      </Surface>
      <View
        testID={`recipient-route-${route}`}
        style={[
          styles.badge,
          {
            width: badge,
            height: badge,
            borderRadius: badge / 2,
            borderColor: sg.row.badgeRing,
            backgroundColor: sg.row.badgeRing,
          },
        ]}
      >
        <Mark width={badge} height={badge} />
      </View>
    </View>
  )
}

type RowProps = {
  /** The recipient's name or address. */
  title: string
  /** A quiet second line, such as how they are reached. */
  subtitle: string
  route: RecipientRoute
  onPress: () => void
  /** The first row of a card has no line above it. */
  first?: boolean
  testID?: string
}

/** The recipient row: a disc, a name, a quiet second line and a chevron. */
export const RecipientRow: React.FC<RowProps> = ({
  title,
  subtitle,
  route,
  onPress,
  first,
  testID,
}) => {
  const sg = useStyleGuide()
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle].filter(Boolean).join(", ")}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          minHeight: sg.size.rowHeight,
          gap: sg.space.lg,
          marginLeft: sg.space.xl,
          paddingRight: sg.space.lg,
          paddingVertical: sg.space.tight,
          borderTopColor: sg.color.divider,
        },
        !first && styles.divided,
        pressed && styles.pressed,
      ]}
    >
      <RecipientDisc name={title} route={route} />
      <View style={styles.text}>
        <Text
          numberOfLines={1}
          ellipsizeMode="middle"
          style={{
            color: sg.color.text,
            fontFamily: sg.font.semibold,
            fontSize: sg.type.rowTitle.size,
            lineHeight: sg.type.rowTitle.lineHeight,
          }}
        >
          {title}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            color: sg.color.textMuted,
            fontFamily: sg.font.regular,
            fontSize: sg.type.caption.size,
            lineHeight: sg.type.caption.lineHeight,
          }}
        >
          {subtitle}
        </Text>
      </View>
      <SgIcon name="chevron" size={sg.size.icon.seeAll} look={sg.row.glyph} />
    </Pressable>
  )
}

type CardProps = {
  /** The heading above the card. */
  title: string
  /** How many recipients the card holds, shown beside the heading. */
  count: number
  children: React.ReactNode
  testID?: string
}

/**
 * The recipient card: a heading with a count, and rows on the list surface.
 * The rows scroll inside a fixed height, so a long list never pushes what
 * follows it off the screen.
 */
export const RecipientCard: React.FC<CardProps> = ({
  title,
  count,
  children,
  testID,
}) => {
  const sg = useStyleGuide()
  return (
    <View testID={testID} style={{ gap: sg.space.sm }}>
      <View style={styles.heading}>
        <Text
          accessibilityRole="header"
          style={{
            color: sg.color.text,
            fontFamily: sg.font.semibold,
            fontSize: sg.type.rowTitle.size,
          }}
        >
          {title}
        </Text>
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[
            styles.count,
            {
              color: sg.color.textMuted,
              fontFamily: sg.font.medium,
              fontSize: sg.type.caption.size,
            },
          ]}
        >
          {count}
        </Text>
      </View>
      <Surface look={sg.list.surface}>
        <ScrollView
          style={{ maxHeight: sg.size.rowHeight * ROWS_BEFORE_SCROLLING }}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </Surface>
    </View>
  )
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  count: {
    fontVariant: ["tabular-nums"],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  divided: {
    borderTopWidth: 1,
  },
  pressed: {
    opacity: 0.85,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    flex: 1,
  },
  badge: {
    position: "absolute",
    right: -5,
    bottom: -5,
    borderWidth: 1.5,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
})
