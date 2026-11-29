import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { HIDDEN_AMOUNT } from "./amount-text"
import { SgIcon, SgIconName } from "./sg-icon"
import { Surface } from "./surface"

type RowProps = {
  /** The counterparty's symbol. */
  icon: SgIconName
  direction: "in" | "out"
  /** A name, or what happened when there is no name. */
  title: string
  /** The time, or the state of a payment still on its way. */
  subtitle: string
  /** The amount as formatted, without its sign: the row adds + or −. */
  amount: string
  hidden?: boolean
  onPress: () => void
  testID?: string
}

/** The activity row: a symbol with an in or out badge, a name, a time and the amount. */
export const ActivityRow: React.FC<RowProps> = ({
  icon,
  direction,
  title,
  subtitle,
  amount,
  hidden,
  onPress,
  testID,
}) => {
  const sg = useStyleGuide()
  const incoming = direction === "in"
  const avatar = sg.size.rowAvatar
  const badge = sg.size.rowBadge
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [
        styles.row,
        {
          height: sg.size.rowHeight,
          gap: sg.space.lg,
          paddingRight: sg.space.md,
          borderTopColor: sg.color.divider,
        },
        pressed && styles.pressed,
      ]}
    >
      <View
        style={[
          styles.center,
          styles.avatar,
          {
            width: avatar,
            height: avatar,
            borderRadius: avatar / 2,
            backgroundColor: sg.row.avatarFill,
            borderColor: sg.row.avatarBorder,
          },
        ]}
      >
        <SgIcon name={icon} size={sg.size.icon.row} look={sg.row.glyph} />
        <View
          testID={incoming ? "activity-badge-in" : "activity-badge-out"}
          style={[
            styles.center,
            styles.badge,
            {
              width: badge,
              height: badge,
              borderRadius: badge / 2,
              borderColor: sg.row.badgeRing,
              backgroundColor: incoming ? sg.row.inBadge : sg.row.outBadge,
            },
          ]}
        >
          <SgIcon
            name={incoming ? "receive" : "send"}
            size={sg.size.icon.rowBadge}
            look={{
              color: incoming ? sg.row.inArrow : sg.row.outArrow,
              strokeWidth: sg.row.badgeArrowStroke,
            }}
          />
        </View>
      </View>
      <View style={styles.text}>
        <Text
          numberOfLines={1}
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
      <Text
        numberOfLines={1}
        style={{
          color: incoming ? sg.row.inAmount : sg.row.outAmount,
          fontFamily: sg.font.semibold,
          fontSize: sg.type.label.size,
          fontVariant: ["tabular-nums"],
        }}
      >
        {hidden ? HIDDEN_AMOUNT : `${incoming ? "+" : "−"}${amount}`}
      </Text>
    </Pressable>
  )
}

type CardProps = {
  /** Names the list for screen readers: its heading is a symbol. */
  title: string
  seeAllLabel: string
  onSeeAll: () => void
  children: React.ReactNode
  testID?: string
}

/** The list card: a clock symbol, a way to see everything, and rows. */
export const ActivityCard: React.FC<CardProps> = ({
  title,
  seeAllLabel,
  onSeeAll,
  children,
  testID,
}) => {
  const sg = useStyleGuide()
  return (
    <Surface
      look={sg.list.surface}
      testID={testID}
      contentStyle={{
        paddingLeft: sg.space.xl,
        paddingRight: sg.space.tight,
        paddingBottom: sg.space.tight,
      }}
    >
      <View style={[styles.header, { height: sg.size.listHeaderHeight }]}>
        <View accessibilityRole="header" accessibilityLabel={title} accessible>
          <SgIcon name="clock" size={sg.size.icon.more} look={sg.list.headerIcon} />
        </View>
        <Pressable
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel={seeAllLabel}
          testID="activity-see-all"
          style={[
            styles.center,
            { width: sg.size.listHeaderHeight, height: sg.size.listHeaderHeight },
          ]}
        >
          <SgIcon name="chevron" size={sg.size.icon.seeAll} look={sg.list.seeAll} />
        </Pressable>
      </View>
      {children}
    </Surface>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
  },
  pressed: {
    opacity: 0.85,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatar: {
    borderWidth: 1,
  },
  badge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    borderWidth: 2,
  },
  text: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
})
