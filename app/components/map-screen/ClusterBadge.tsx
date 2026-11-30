import React from "react"
import { StyleSheet, Text, View } from "react-native"

export function ClusterBadge({
  count,
  onLayout,
}: {
  count: number
  onLayout?: () => void
}) {
  return (
    <View collapsable={false} onLayout={onLayout} style={styles.badge}>
      <Text maxFontSizeMultiplier={1.35} style={styles.count}>
        {count}
      </Text>
    </View>
  )
}
export function StreetPin({
  name,
  color,
  onLayout,
}: {
  name: string
  color: string
  onLayout?: () => void
}) {
  return (
    <View collapsable={false} onLayout={onLayout} style={styles.street}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text numberOfLines={1} maxFontSizeMultiplier={1.25} style={styles.streetName}>
        {name}
      </Text>
    </View>
  )
}
const badgeColor = { rim: "#F3FFFA", fill: "#135D4D", text: "#FFFFFF" }
const styles = StyleSheet.create({
  street: {
    width: 104,
    height: 28,
    borderRadius: 14,
    backgroundColor: badgeColor.rim,
    borderColor: badgeColor.fill,
    borderWidth: 1,
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 4 },
  streetName: { flexShrink: 1, fontSize: 12, fontWeight: "600", color: badgeColor.fill },
  badge: {
    minWidth: 38,
    height: 38,
    paddingHorizontal: 5,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: badgeColor.rim,
    backgroundColor: badgeColor.fill,
    alignItems: "center",
    justifyContent: "center",
  },
  count: {
    fontWeight: "700",
    color: badgeColor.text,
    fontSize: 13,
    includeFontPadding: false,
  },
})
