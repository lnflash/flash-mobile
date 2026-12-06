import React, { useEffect, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Text } from "@rneui/themed"
import { useIsFocused, useNavigation } from "@react-navigation/native"
import type { StackNavigationProp } from "@react-navigation/stack"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import type { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { useUsdtSend, type SendAccess } from "./usdt-send-access"
import { formatUsdt, type Tracked } from "./usdt-send-engine"
import { SimulationTag, shortAddress, statusKey } from "./usdt-send-parts"

/**
 * Ethereum USDT sends, as their own section above Activity's ledger list.
 * Kept apart from the history rows on purpose: simulated sends must never
 * look like ledger entries, and the history lane owns those rows.
 */
export function UsdtSendActivity() {
  const access = useUsdtSend()
  const { data } = useHideBalanceQuery()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  return (
    <UsdtSendActivityView
      access={access}
      hideAmount={Boolean(data?.hideBalance)}
      onOpen={(t) =>
        navigation.navigate(
          "usdtSendDetail",
          t.approval
            ? { quoteId: t.approval.quoteId }
            : { sendId: t.kind === "send" ? t.send.id : undefined },
        )
      }
    />
  )
}

export function UsdtSendActivityView({
  access,
  hideAmount,
  onOpen,
}: {
  access: SendAccess
  hideAmount: boolean
  onOpen: (t: Tracked) => void
}) {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const focused = useIsFocused()
  const [items, setItems] = useState<Tracked[]>([])
  const sender = access.state === "ready" ? access.sender : undefined
  useEffect(() => {
    if (!sender || !focused) return undefined
    let alive = true
    sender
      .list()
      .then((list) => alive && setItems(list))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [sender, focused])
  if (!sender || items.length === 0) return null

  return (
    <View
      testID="usdt-send-activity"
      style={{ paddingTop: sg.space.lg, gap: sg.space.sm }}
    >
      <Text
        style={[
          rows.heading,
          {
            color: sg.color.textMuted,
            fontFamily: sg.font.semibold,
            fontSize: sg.type.caption.size,
          },
        ]}
      >
        {LL.UsdtSend.activityTitle()}
      </Text>
      {items.map((t) => {
        const quote = t.approval?.quote
        const send = t.kind === "send" ? t.send : undefined
        const address = send?.address ?? quote?.address ?? ""
        const total = send?.total ?? quote?.total
        const simulated = send?.simulated ?? quote?.simulated
        const id = t.approval?.quoteId ?? send?.id ?? address
        // Only a send the provider took is shown as money out; unknown is unsigned.
        const out =
          send && ["SUBMITTING", "PENDING", "COMPLETED"].includes(send.status) ? "-" : ""
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            testID={"usdt-send-row-" + id}
            onPress={() => onOpen(t)}
            style={[
              rows.row,
              {
                minHeight: sg.size.rowHeight,
                gap: sg.space.md,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: sg.color.divider,
              },
            ]}
          >
            <View style={[rows.grow, rows.tightGap]}>
              <Text style={{ color: sg.color.text, fontFamily: sg.font.medium }}>
                {LL.UsdtSend.activityRow({ address: shortAddress(address) })}
              </Text>
              <Text style={{ color: sg.color.textMuted, fontSize: sg.type.caption.size }}>
                {LL.UsdtSend.status[statusKey(t)]()}
              </Text>
              {simulated && <SimulationTag />}
            </View>
            <Text style={{ color: sg.color.text, fontFamily: sg.font.semibold }}>
              {total ? (hideAmount ? "••••" : out + formatUsdt(total)) : ""}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const rows = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  grow: { flex: 1 },
  tightGap: { gap: 2 },
  heading: { letterSpacing: 0.4 },
})
