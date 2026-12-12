import React, { useCallback, useMemo, useState } from "react"
import { ActivityIndicator, SectionList, StyleSheet, Text, View } from "react-native"

import { Screen } from "@app/components/screen"
import { PillButton, SgIcon } from "@app/components/style-guide"
import { useVisaCardStateQuery } from "@app/graphql/generated"
import { useVisaCardLast4, useVisaCardPurchases } from "@app/hooks/use-visa-card"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { groupByDate } from "@app/utils/transactions"

import {
  mergeActivity,
  toVisaCardHistoryPurchase,
  type VisaCardHistoryPurchase,
  type VisaCardLoad,
  type VisaCardViewState,
} from "./view-model"
import { LoadRow, PurchaseRow } from "./visa-card-parts"
import { purchaseSubtitle } from "./visa-card-view"

/** Rows past this one appear without the entrance slide. */
const ANIMATED_ROWS = 8

export type VisaCardHistoryStatus = "loading" | "error" | "ready"

type Props = {
  /** The pages loaded so far, as the server sent them, newest first. */
  purchases: VisaCardViewState["purchases"]
  /** Every load on the card, from its state. */
  loads: ReadonlyArray<VisaCardLoad>
  last4?: string
  status: VisaCardHistoryStatus
  /** The server has an older page. */
  hasMore: boolean
  loadingMore: boolean
  moreFailed: boolean
  refreshing: boolean
  onEndReached: () => void
  onRefresh: () => void
  onRetry: () => void
}

type HistoryLoadRow = VisaCardLoad & { kind: "load"; index: number }
type HistoryPurchaseRow = VisaCardHistoryPurchase & { kind: "purchase"; index: number }
type Row = HistoryLoadRow | HistoryPurchaseRow

/**
 * The card's whole purchase history, drawn like the wallet's own history: rows
 * grouped under Today, Yesterday and then the month, the same row the card
 * screen shows, and a quiet heading with the card's last four digits. Loads
 * sit among the purchases by their time, and, as on the card, an older load
 * waits until the last page has shown every purchase it could belong among.
 * This is the one card screen that scrolls.
 */
export const VisaCardHistoryView: React.FC<Props> = ({
  purchases,
  loads,
  last4,
  status,
  hasMore,
  loadingMore,
  moreFailed,
  refreshing,
  onEndReached,
  onRefresh,
  onRetry,
}) => {
  const sg = useStyleGuide()
  const { LL, locale } = useI18nContext()
  const still = useReduceMotion() === true

  // Purchases and loads as one list, newest first. Until the last page has
  // arrived, a load younger than the oldest purchase in hand may still belong
  // above a purchase not yet loaded, so only those are shown.
  const rows = useMemo<Row[]>(
    () =>
      mergeActivity({ purchases, loads, reachedEnd: !hasMore }).map((row, index) =>
        row.kind === "load"
          ? { ...row, index }
          : { ...toVisaCardHistoryPurchase(row), kind: "purchase" as const, index },
      ),
    [purchases, loads, hasMore],
  )

  const sections = useMemo(
    () =>
      groupByDate<Row>({
        items: rows,
        getTimestamp: (row) => row.createdAt,
        LL,
        locale,
      }),
    [rows, LL, locale],
  )

  const muted = {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
  }

  const header = (
    <View
      style={[styles.header, { gap: sg.space.sm, paddingTop: sg.space.sm }]}
      testID="visa-card-history-header"
    >
      <Text
        accessibilityRole="header"
        style={{
          color: sg.color.text,
          fontFamily: sg.font.semibold,
          fontSize: sg.type.label.size,
        }}
      >
        {LL.VisaCard.title()}
      </Text>
      {last4 ? (
        <Text
          accessibilityLabel={last4}
          style={[
            styles.digits,
            {
              color: sg.color.textMuted,
              fontFamily: sg.font.medium,
              fontSize: sg.type.caption.size,
            },
          ]}
          testID="visa-card-history-last4"
        >
          {`•••• ${last4}`}
        </Text>
      ) : null}
    </View>
  )

  const retry = (testID: string, onPress: () => void) => (
    <View style={styles.actionRow}>
      <PillButton
        variant="secondary"
        icon="arrowRight"
        label={LL.common.tryAgain()}
        onPress={onPress}
        testID={testID}
      />
    </View>
  )

  if (status !== "ready") {
    return (
      <View
        style={[styles.root, { paddingHorizontal: sg.space.page }]}
        testID="visa-card-history"
      >
        {header}
        <View style={[styles.center, { gap: sg.space.lg }]}>
          {status === "loading" ? (
            <ActivityIndicator
              color={sg.color.accent}
              testID="visa-card-history-loading"
            />
          ) : (
            <>
              <Text accessibilityRole="alert" style={[styles.centerText, muted]}>
                {LL.VisaCard.errorUnavailable()}
              </Text>
              {retry("visa-card-history-retry", onRetry)}
            </>
          )}
        </View>
      </View>
    )
  }

  let footer: React.ReactElement | null = null
  if (loadingMore) {
    footer = (
      <ActivityIndicator
        color={sg.color.accent}
        style={{ paddingVertical: sg.space.lg }}
        testID="visa-card-history-more"
      />
    )
  } else if (moreFailed) {
    footer = (
      <View style={{ paddingVertical: sg.space.lg }}>
        {retry("visa-card-history-retry-more", onEndReached)}
      </View>
    )
  } else if (!hasMore && rows.length > 0) {
    // The end of the history: a short rule, no words.
    footer = (
      <View
        style={[styles.endWrap, { paddingVertical: sg.space.xl }]}
        testID="visa-card-history-end"
      >
        <View style={[styles.end, { backgroundColor: sg.color.divider }]} />
      </View>
    )
  }

  return (
    <View style={styles.root} testID="visa-card-history">
      <SectionList
        testID="visa-card-history-list"
        stickySectionHeadersEnabled
        showsVerticalScrollIndicator={false}
        maxToRenderPerBatch={10}
        initialNumToRender={20}
        sections={sections}
        keyExtractor={(row) => `${row.kind}-${row.id}`}
        renderItem={({ item }) =>
          item.kind === "load" ? (
            <LoadRow
              load={item}
              index={item.index}
              still={still || item.index >= ANIMATED_ROWS}
              testID={`visa-card-history-row-${item.index}`}
            />
          ) : (
            <PurchaseRow
              purchase={item}
              subtitle={purchaseSubtitle(item, LL)}
              index={item.index}
              still={still || item.index >= ANIMATED_ROWS}
              testID={`visa-card-history-row-${item.index}`}
            />
          )
        }
        renderSectionHeader={({ section: { title } }) => (
          <View
            style={{
              backgroundColor: sg.color.page,
              paddingTop: sg.space.lg,
              paddingBottom: sg.space.sm,
            }}
          >
            <Text
              style={[
                styles.sectionText,
                {
                  color: sg.color.textMuted,
                  fontFamily: sg.font.semibold,
                  fontSize: sg.type.caption.size,
                },
              ]}
            >
              {title}
            </Text>
          </View>
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View
            style={[
              styles.center,
              { gap: sg.space.md, marginVertical: sg.size.headerButton },
            ]}
            testID="visa-card-history-empty"
          >
            <SgIcon name="clock" look={sg.row.glyph} size={sg.size.icon.header} />
            <Text style={[styles.centerText, muted]}>{LL.VisaCard.noPurchases()}</Text>
          </View>
        }
        ListFooterComponent={footer}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        onRefresh={onRefresh}
        refreshing={refreshing}
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: sg.space.page, paddingBottom: sg.space.xxl },
        ]}
      />
    </View>
  )
}

const NO_LOADS: ReadonlyArray<VisaCardLoad> = []

/** The card's loads from its cached state; it never asks the server. */
const useVisaCardLoads = (): ReadonlyArray<VisaCardLoad> => {
  const { data } = useVisaCardStateQuery({ fetchPolicy: "cache-only" })
  return data?.virtualCard?.loads ?? NO_LOADS
}

/**
 * The route: the history hook, the cached card's last four digits and the
 * loads its cached state holds. Paging stays the server's alone.
 */
export const VisaCardHistoryScreen: React.FC = () => {
  const sg = useStyleGuide()
  const last4 = useVisaCardLast4()
  const loads = useVisaCardLoads()
  const history = useVisaCardPurchases()
  const [refreshing, setRefreshing] = useState(false)
  const { refresh, loadMore } = history

  let status: VisaCardHistoryStatus = "loading"
  if (history.loaded) status = "ready"
  else if (history.error && !history.loading) status = "error"

  const onRefresh = useCallback(() => {
    setRefreshing(true)
    refresh()
      .catch(() => undefined)
      .finally(() => setRefreshing(false))
  }, [refresh])

  const onEndReached = useCallback(() => {
    loadMore().catch(() => undefined)
  }, [loadMore])

  const onRetry = useCallback(() => {
    refresh().catch(() => undefined)
  }, [refresh])

  return (
    <Screen backgroundColor={sg.color.page}>
      <VisaCardHistoryView
        purchases={history.purchases}
        loads={loads}
        last4={last4}
        status={status}
        hasMore={history.nextCursor !== null}
        loadingMore={history.loadingMore}
        moreFailed={history.moreFailed}
        refreshing={refreshing}
        onEndReached={onEndReached}
        onRefresh={onRefresh}
        onRetry={onRetry}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  digits: {
    letterSpacing: 1,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  centerText: {
    textAlign: "center",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
  },
  sectionText: {
    letterSpacing: 0.4,
  },
  endWrap: {
    alignItems: "center",
  },
  end: {
    width: 24,
    height: 2,
    borderRadius: 1,
  },
})
