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
      <Text allowFontScaling={false} style={styles.count}>
        {count}
      </Text>
    </View>
  )
}
const badgeColor = { rim: "#F3FFFA", fill: "#135D4D", text: "#FFFFFF" }
const styles = StyleSheet.create({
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
