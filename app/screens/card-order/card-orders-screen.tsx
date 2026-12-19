import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native"
import { useFocusEffect } from "@react-navigation/native"
import { StackScreenProps } from "@react-navigation/stack"
import { Text, makeStyles } from "@rneui/themed"

import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide/surface"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { CardOrderSummary, fetchOrderSummary } from "./card-order-checks"
import { SavedCardOrder, forgetOrders, readSavedOrders } from "./card-order-history"
import { readStagingLogin } from "./staging-login"

type Props = StackScreenProps<RootStackParamList, "CardOrders">

type Row = SavedCardOrder & { summary?: CardOrderSummary }

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

// The eCash Card orders placed from this phone (card-order-history.ts), each
// with where it stands now. Tapping one opens its status page. An order that
// can no longer be paid, or that the order service no longer has, is
// forgotten; an order with no answer this time stays.
export const CardOrdersScreen: React.FC<Props> = ({ navigation }) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const stagingInstance = appConfig.galoyInstance.id !== "Main"
  const [rows, setRows] = useState<Row[] | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )

  const load = useCallback(async () => {
    const saved = await readSavedOrders()
    if (!alive.current) return
    setRows((prev) =>
      saved.map((o) => ({ ...o, summary: prev?.find((p) => p.id === o.id)?.summary })),
    )
    const basicAuth = stagingInstance
      ? await readStagingLogin().catch(() => undefined)
      : undefined
    const summaries = await Promise.all(
      saved.map((o) => fetchOrderSummary({ orderId: o.id, basicAuth })),
    )
    const gone = saved.filter((_, i) => summaries[i].state === "gone").map((o) => o.id)
    if (gone.length) await forgetOrders(gone)
    if (!alive.current) return
    setRows(
      saved
        .map((o, i) => ({ ...o, summary: summaries[i] }))
        .filter((o) => o.summary.state !== "gone"),
    )
  }, [stagingInstance])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load]),
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    if (alive.current) setRefreshing(false)
  }, [load])

  const statusText = (summary?: CardOrderSummary): string => {
    switch (summary?.state) {
      case "awaitingPayment":
        return LL.CardOrderScreen.statusAwaitingPayment()
      case "paid":
        return LL.CardOrderScreen.statusPaid()
      case "shipped":
        return LL.CardOrderScreen.statusShipped()
      case "delivered":
        return LL.CardOrderScreen.statusDelivered()
      case "unknown":
        return LL.CardOrderScreen.statusUnknown()
      default:
        return LL.CardOrderScreen.statusChecking()
    }
  }

  const renderRow = ({ item }: { item: Row }) => {
    const s = item.summary
    const when = new Date(s?.createdAt || item.savedAt).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
    const detail = [
      s?.cards
        ? s.cards === 1
          ? LL.CardOrderScreen.oneCard()
          : LL.CardOrderScreen.cardCount({ count: s.cards })
        : null,
      typeof s?.totalCents === "number" ? money(s.totalCents) : null,
      when,
    ]
      .filter(Boolean)
      .join(" · ")
    const ok = s?.state === "paid" || s?.state === "shipped" || s?.state === "delivered"
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityHint={LL.CardOrderScreen.openOrder()}
        onPress={() => navigation.push("CardOrder", { orderId: item.id })}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        testID={`card-order-${item.id}`}
      >
        <View
          style={[styles.statusDot, ok ? styles.statusDotOk : null]}
          importantForAccessibility="no"
        />
        <View style={styles.rowText}>
          <Text type="p1" numberOfLines={1} style={styles.rowTitle}>
            {statusText(s)}
          </Text>
          <Text type="p3" color={sg.color.textMuted} style={styles.rowStatus}>
            {detail}
          </Text>
        </View>
        <Text type="p3" color={sg.color.textMuted} style={styles.rowId}>
          {item.id.toUpperCase()}
        </Text>
      </Pressable>
    )
  }

  return (
    <Screen preset="fixed" backgroundColor={sg.color.page}>
      <View style={styles.container}>
        {rows === null && (
          <ActivityIndicator style={styles.spinner} color={sg.color.textMuted} />
        )}
        {rows !== null && rows.length === 0 && (
          <Text type="p2" color={sg.color.textMuted} style={styles.empty}>
            {LL.CardOrderScreen.noOrders()}
          </Text>
        )}
        {rows !== null && rows.length > 0 && (
          <>
            <View style={styles.listSurface}>
              <Surface look={sg.list.surface} style={StyleSheet.absoluteFill} />
              <FlatList
                style={styles.listViewport}
                data={rows}
                keyExtractor={(item) => item.id}
                renderItem={renderRow}
                onRefresh={onRefresh}
                refreshing={refreshing}
                contentContainerStyle={styles.list}
                ItemSeparatorComponent={() => <View style={styles.separator} />}
              />
            </View>
            <Text type="p3" color={sg.color.textMuted} style={styles.note}>
              {LL.CardOrderScreen.ordersOnThisPhone()}
            </Text>
          </>
        )}
      </View>
    </Screen>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    container: {
      flex: 1,
      paddingHorizontal: sg.space.page,
      paddingTop: sg.space.xl,
      gap: sg.space.lg,
    },
    spinner: { marginTop: sg.space.page + sg.space.lg },
    empty: {
      textAlign: "center",
      fontFamily: sg.font.regular,
      marginTop: sg.space.page + sg.space.lg,
      paddingHorizontal: sg.space.page,
    },
    note: {
      textAlign: "center",
      fontFamily: sg.font.regular,
      paddingHorizontal: sg.space.page,
    },
    listSurface: { flexShrink: 1 },
    listViewport: { borderRadius: sg.list.surface.radius, overflow: "hidden" },
    list: { paddingVertical: sg.space.sm },
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.md,
      gap: sg.space.lg,
    },
    rowPressed: { opacity: 0.6 },
    statusDot: {
      width: sg.space.sm,
      height: sg.space.sm,
      borderRadius: sg.space.xs,
      backgroundColor: sg.color.textMuted,
    },
    statusDotOk: { backgroundColor: sg.row.inAmount },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: sg.color.divider,
      marginLeft: sg.space.xl + sg.space.sm + sg.space.lg,
    },
    rowText: { flex: 1, gap: sg.space.xs / 2 },
    rowTitle: {
      color: sg.color.text,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
    },
    rowStatus: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      fontVariant: ["tabular-nums"],
    },
    rowId: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.caption.size,
      fontVariant: ["tabular-nums"],
    },
  }
})

export default CardOrdersScreen
