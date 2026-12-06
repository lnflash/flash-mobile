import React from "react"
import { StyleSheet, View } from "react-native"
import Svg, { Path } from "react-native-svg"

import { useStyleGuide } from "@app/rne-theme/style-guide"
import type { TransactionRoute } from "@app/types/transactions"

import Bitcoin from "./transaction-art/bitcoin.svg"
import FlashBolt from "./transaction-art/flash-bolt.svg"
import Lightning from "./transaction-art/lightning.svg"
import Usdt from "./transaction-art/usdt.svg"

type Props = {
  route: TransactionRoute
  direction: "in" | "out"
}

export const routeNames: Record<TransactionRoute, string> = {
  flash: "Flash",
  lightning: "Lightning",
  bitcoin: "Bitcoin",
  usdt: "USDT",
  unknown: "",
}

const FlashMark = () => (
  <View style={styles.brand}>
    <FlashBolt width={24} height={24} />
  </View>
)

export const TransactionBadge = ({ route, direction }: Props) => {
  const sg = useStyleGuide()
  const incoming = direction === "in"
  const arrow = (
    <Svg width={20} height={16} viewBox="0 0 24 18">
      <Path
        fill={sg.row.routeArrow}
        transform={incoming ? "translate(24 0) scale(-1 1)" : undefined}
        d="M2 8h15.6l-4.3-4.3L14.7 2.3 21.4 9l-6.7 6.7-1.4-1.4 4.3-4.3H2z"
      />
    </Svg>
  )
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`transaction-route-${route}-${direction}`}
      style={[styles.badge, sg.row.routeBadge, route === "unknown" && styles.neutral]}
    >
      {route !== "unknown" && <FlashMark />}
      {arrow}
      {route === "flash" && <FlashMark />}
      {route === "lightning" && <Lightning width={24} height={24} />}
      {route === "bitcoin" && <Bitcoin width={24} height={24} />}
      {route === "usdt" && <Usdt width={24} height={24} />}
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    // The left endpoint represents this wallet in every locale.
    direction: "ltr",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexShrink: 0,
    width: 82,
    height: 32,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderRadius: 11,
  },
  neutral: { justifyContent: "center" },
  brand: {
    width: 24,
    height: 24,
    borderRadius: 7,
    overflow: "hidden",
  },
})
