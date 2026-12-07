import React from "react"
import { StyleSheet, View } from "react-native"
import { Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import type { TranslationFunctions } from "@app/i18n/i18n-types"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SendInvalid, SendRefused, type Tracked } from "./usdt-send-engine"
import type { SendSource } from "./usdt-send-access"

/** Shown on every simulated screen, row and detail. Never hidden or dismissable. */
export function SimulationBanner({ source }: { source: SendSource }) {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  return (
    <View
      accessible
      accessibilityRole="alert"
      testID="usdt-send-simulation"
      style={[banner.box, { padding: sg.space.md, borderRadius: sg.space.sm }]}
    >
      <Text style={[banner.text, { fontFamily: sg.font.semibold }]}>
        {source === "device"
          ? LL.UsdtSend.simulationDevice()
          : LL.UsdtSend.simulationServer()}
      </Text>
    </View>
  )
}

export function SimulationTag() {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  return (
    <View style={[banner.box, banner.tag, { paddingHorizontal: sg.space.sm }]}>
      <Text style={[banner.text, banner.tagText, { fontFamily: sg.font.semibold }]}>
        {LL.UsdtSend.simulationTag()}
      </Text>
    </View>
  )
}

export function DetailRow({
  label,
  value,
  testID,
  strong = false,
  first = false,
}: {
  label: string
  value: string
  testID?: string
  strong?: boolean
  first?: boolean
}) {
  const sg = useStyleGuide()
  const topWidth = first ? 0 : StyleSheet.hairlineWidth
  return (
    <View
      style={[
        rows.row,
        {
          minHeight: sg.size.rowHeight,
          gap: sg.space.md,
          borderTopWidth: topWidth,
          borderTopColor: sg.list.surface.borderColor,
        },
      ]}
    >
      <Text
        style={[rows.label, { color: sg.color.textMuted, fontFamily: sg.font.medium }]}
      >
        {label}
      </Text>
      <Text
        selectable
        testID={testID}
        style={[
          rows.value,
          {
            color: sg.color.text,
            fontFamily: strong ? sg.font.semibold : sg.font.medium,
          },
        ]}
      >
        {value}
      </Text>
    </View>
  )
}

export type StatusKey =
  | "checking"
  | "submitting"
  | "pending"
  | "uncertain"
  | "completed"
  | "failed"
  | "refused"

export function statusKey(t: Tracked): StatusKey {
  if (t.kind === "checking") return "checking"
  if (t.kind === "refused") return "refused"
  return t.send.status.toLowerCase() as StatusKey
}

/** The provider's failure code in words; an unknown code is shown as given. */
export function failureText(LL: TranslationFunctions, reason: string) {
  if (reason === "PROVIDER_REJECTED") return LL.UsdtSend.reasonRejected()
  if (reason === "PROVIDER_FAILED") return LL.UsdtSend.reasonFailed()
  return reason
}

/** A person-facing message for a quote or approval error, by code only. */
export function sendErrorText(LL: TranslationFunctions, err: unknown, approving = false) {
  const U = LL.UsdtSend
  if (err instanceof SendInvalid) {
    if (err.code === "ADDRESS") return U.invalidAddress()
    if (err.code === "AMOUNT") return U.invalidAmount()
    if (err.code === "QUOTE") return U.quoteMismatch()
  }
  if (err instanceof SendRefused) {
    switch (err.code) {
      case "QUOTE_EXPIRED":
        return U.quoteExpired()
      case "INVALID_ADDRESS":
        return U.invalidAddress()
      case "INVALID_AMOUNT":
        return U.invalidAmount()
      case "BELOW_MINIMUM":
        return U.belowMinimum()
      case "ABOVE_MAXIMUM":
        return U.aboveMaximum()
      case "INSUFFICIENT_BALANCE":
        return U.insufficientBalance()
      case "FEE_QUOTE_UNAVAILABLE":
        return U.feeUnavailable()
      case "RATE_LIMITED":
        return U.rateLimited()
      case "UNAVAILABLE":
        return U.unavailable()
      case "UNRESOLVED_SEND":
        return U.unresolvedSend()
    }
  }
  return approving ? U.approveFailed() : U.quoteFailed()
}

/** 0x1234…cdef for list rows; detail screens show the full address. */
export const shortAddress = (a: string) => a.slice(0, 6) + "…" + a.slice(-4)

const banner = StyleSheet.create({
  // eslint-disable-next-line react-native/no-color-literals -- a fixed warning fill, the same in both themes so it is never mistaken for a real send
  box: { backgroundColor: "#9A3412" },
  // eslint-disable-next-line react-native/no-color-literals -- white on the fixed warning fill
  text: { color: "#FFFFFF", textAlign: "center" },
  tag: { alignSelf: "flex-start", borderRadius: 4, paddingVertical: 2 },
  tagText: { fontSize: 11 },
})

const rows = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  label: { flexShrink: 0, maxWidth: "45%" },
  value: { flex: 1, textAlign: "right" },
})
