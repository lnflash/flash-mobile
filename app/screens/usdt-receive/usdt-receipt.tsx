import React from "react"
import { StyleSheet, Text, useWindowDimensions, View } from "react-native"

import { AmountText } from "@app/components/style-guide/amount-text"
import { HeroSurface } from "@app/components/style-guide/hero-surface"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import { usdtAmount } from "./usdt-format"

export type TransferStage = "DETECTED" | "PAID"

type Props = { stage: TransferStage; amountMinor: number; hidden: boolean }

export function UsdtReceiptHero({ stage, amountMinor, hidden }: Props) {
  const sg = useStyleGuide()
  const { fontScale } = useWindowDimensions()
  const paid = stage === "PAID"
  return (
    <HeroSurface
      height={210 + 64 * Math.max(0, fontScale - 1)}
      contentStyle={[styles.hero, { padding: sg.space.page, gap: sg.space.lg }]}
    >
      <View style={[styles.medallion, { borderColor: sg.color.accent }]}>
        <SgIcon name={paid ? "receive" : "clock"} size={26} look={sg.row.glyph} />
      </View>
      <Text
        accessibilityLiveRegion="polite"
        testID="usdt-receipt-status"
        style={[
          styles.status,
          { color: sg.color.accentText, fontFamily: sg.font.semibold },
        ]}
      >
        {paid ? "Paid" : "Payment detected"}
      </Text>
      <AmountText
        text={usdtAmount(amountMinor)}
        hidden={hidden}
        testID="receipt-primary-amount"
      />
    </HeroSurface>
  )
}

export function UsdtReceiptDetails({ stage }: { stage: TransferStage }) {
  const sg = useStyleGuide()
  const credited = stage === "PAID"
  const labelStyle = { color: sg.color.text, fontFamily: sg.font.medium }
  const valueStyle = { color: sg.color.textMuted, fontFamily: sg.font.semibold }
  return (
    <View>
      <View style={[styles.row, { minHeight: sg.size.rowHeight, gap: sg.space.lg }]}>
        <SgIcon name="chain" size={20} look={sg.row.glyph} />
        <View style={styles.label}>
          <Text style={labelStyle}>Ethereum</Text>
          <Text
            style={{
              color: sg.color.textMuted,
              fontFamily: sg.font.regular,
              fontSize: sg.type.caption.size,
            }}
          >
            ERC-20
          </Text>
        </View>
        <Text style={valueStyle}>Detected</Text>
      </View>
      <View
        style={[
          styles.row,
          {
            minHeight: sg.size.rowHeight,
            gap: sg.space.lg,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: sg.list.surface.borderColor,
          },
        ]}
      >
        <SgIcon name="wallet" size={20} look={sg.row.glyph} />
        <Text style={[styles.label, labelStyle]}>Flash wallet</Text>
        <Text style={[valueStyle, credited && { color: sg.color.accentText }]}>
          {credited ? "Credited" : "Pending"}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  status: { textAlign: "center" },
  hero: { alignItems: "center", justifyContent: "center" },
  medallion: {
    height: 48,
    width: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  label: { flex: 1 },
})
