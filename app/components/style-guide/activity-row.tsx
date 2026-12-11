import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { HIDDEN_AMOUNT } from "./amount-text"
import type { TransactionRoute } from "@app/types/transactions"
import { SgIcon } from "./sg-icon"
import { TransactionBadge, routeNames } from "./transaction-badge"
import { Surface } from "./surface"

type RowProps = {
  route: TransactionRoute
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

/** The activity row: a payment route, a name, a time and the amount. */
export const ActivityRow: React.FC<RowProps> = ({
  route,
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
  const displayAmount = hidden ? HIDDEN_AMOUNT : `${incoming ? "+" : "−"}${amount}`
  return (
    <Pressable
      accessibilityLabel={[title, routeNames[route], subtitle, displayAmount]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [
        styles.row,
        {
          minHeight: sg.size.rowHeight,
          paddingVertical: sg.space.xs,
          gap: sg.space.sm,
          paddingRight: sg.space.md,
          borderTopColor: sg.color.divider,
        },
        pressed && styles.pressed,
      ]}
    >
      <TransactionBadge route={route} direction={direction} />
      <View style={styles.text}>
        <Text
          numberOfLines={2}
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
        {displayAmount}
      </Text>
    </Pressable>
  )
}

type CardProps = {
  /** Names the list for screen readers: its heading is a symbol. */
  title: string
  seeAllLabel: string
  onSeeAll: () => void
  /** When given, a tap on the header beside the arrow opens the same list. */
  onHeaderPress?: () => void
  children: React.ReactNode
  testID?: string
}

/** The list card: a clock symbol, a way to see everything, and rows. */
export const ActivityCard: React.FC<CardProps> = ({
  title,
  seeAllLabel,
  onSeeAll,
  onHeaderPress,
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
        {onHeaderPress ? (
          <Pressable
            onPress={onHeaderPress}
            accessibilityRole="header"
            accessibilityLabel={title}
            testID="activity-header"
            style={[styles.headerTap, { height: sg.size.listHeaderHeight }]}
          >
            <SgIcon name="clock" size={sg.size.icon.more} look={sg.list.headerIcon} />
          </Pressable>
        ) : (
          <View accessibilityRole="header" accessibilityLabel={title} accessible>
            <SgIcon name="clock" size={sg.size.icon.more} look={sg.list.headerIcon} />
          </View>
        )}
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
  text: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerTap: {
    flex: 1,
    justifyContent: "center",
  },
})
