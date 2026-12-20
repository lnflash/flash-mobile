import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { SgIcon } from "./sg-icon"
import { Surface } from "./surface"
import FlashBolt from "./transaction-art/flash-bolt.svg"
import Lightning from "./transaction-art/lightning.svg"

/** How a recipient is reached: inside Flash, or over Lightning. */
export type RecipientRoute = "flash" | "lightning"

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
 * A recipient's disc: a round surface in the accent green, carrying the
 * recipient's initial, with a small mark for how they are reached.
 */
export const RecipientDisc: React.FC<DiscProps> = ({ name, route }) => {
  const sg = useStyleGuide()
  const disc = sg.size.recipientDisc
  const badge = sg.size.rowBadge
  const Mark = route === "flash" ? FlashBolt : Lightning
  return (
    <View
      style={{ width: disc, height: disc }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Surface
        look={{ ...sg.recipient.disc, radius: disc / 2 }}
        style={{ width: disc, height: disc }}
        contentStyle={styles.center}
      >
        <Text
          style={{
            color: sg.recipient.initial,
            fontFamily: sg.font.bold,
            fontSize: sg.type.rowTitle.size,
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
  testID?: string
}

/**
 * The recipient row: a lit pill as tall as Send and Receive, with a green
 * disc, a name, a quiet second line and an arrow that says it goes on.
 */
export const RecipientRow: React.FC<RowProps> = ({
  title,
  subtitle,
  route,
  onPress,
  testID,
}) => {
  const sg = useStyleGuide()
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle].filter(Boolean).join(", ")}
      onPress={onPress}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Surface
        look={sg.recipient.surface}
        style={{ minHeight: sg.size.actionHeight }}
        contentStyle={[
          styles.row,
          {
            gap: sg.space.lg,
            paddingLeft: sg.space.md,
            paddingRight: sg.space.xl,
            paddingVertical: sg.space.md,
          },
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
        <SgIcon name="arrowRight" size={sg.size.icon.seeAll} look={sg.recipient.arrow} />
      </Surface>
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
 * The recipient list: a heading with a count, and one pill per recipient.
 * It grows with its rows; the page it sits on does the scrolling.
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
      <View style={{ gap: sg.space.md }}>{children}</View>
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
