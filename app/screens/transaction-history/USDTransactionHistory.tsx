import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { SectionList, View } from "react-native"
import { BarIndicator } from "react-native-indicators"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Text, makeStyles } from "@rneui/themed"

// components
import { Screen } from "@app/components/screen"
import { TxItem } from "../../components/transaction-item"
import { Loading } from "@app/contexts/ActivityIndicatorContext"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// graphql
import {
  TransactionListForDefaultAccountQuery,
  useTransactionListForDefaultAccountQuery,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"

// types
import { getTransactionId, getTransactionTimestamp } from "@app/types/transactions"

// utils
import { GaloySecondaryButton } from "@app/components/atomic/galoy-secondary-button"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { groupByDate } from "@app/utils/transactions"
import { useCounterpartyNames } from "./use-counterparty-names"
import { UsdtSendActivity } from "@app/screens/usdt-send/usdt-send-activity"

/** Rows per page: one screenful and a little more, so the first draw is quick. */
export const HISTORY_PAGE_SIZE = 20

export const USDTransactionHistory: React.FC = () => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL, locale } = useI18nContext()

  const { data, error, fetchMore, refetch, loading } =
    useTransactionListForDefaultAccountQuery({
      fetchPolicy: "cache-and-network",
      variables: { first: HISTORY_PAGE_SIZE },
      skip: !useIsAuthed(),
    })

  const transactions = data?.me?.defaultAccount?.transactions
  const nameCounterparties = useCounterpartyNames()

  useEffect(() => {
    if (loading) return
    const rows = transactions?.edges?.slice(0, HISTORY_PAGE_SIZE) ?? []
    nameCounterparties(
      rows.map(({ node }) => node),
      { first: HISTORY_PAGE_SIZE },
    )
  }, [loading, transactions, nameCounterparties])

  const [moreState, setMoreState] = useState<"idle" | "loading" | "failed">("idle")
  // The cursor being loaded after, and the one the list ends at now. They part
  // when a refresh replaces the list, which makes the running load stale.
  const loadingAfter = useRef<string | undefined>(undefined)
  const listEnd = useRef<string | null | undefined>(undefined)
  listEnd.current = transactions?.pageInfo.endCursor
  const endReached = useRef(false)

  const loadMore = useCallback(() => {
    const pageInfo = transactions?.pageInfo
    if (!pageInfo?.hasNextPage || !pageInfo.endCursor) return
    if (loadingAfter.current === pageInfo.endCursor) return
    // The first page is being refreshed and will replace this list: its own end
    // is where to go on from. The list does not report its end again by itself.
    if (loading) {
      endReached.current = true
      return
    }

    const after = pageInfo.endCursor
    loadingAfter.current = after
    setMoreState("loading")
    fetchMore({
      variables: { first: HISTORY_PAGE_SIZE, after },
      updateQuery: (previous, { fetchMoreResult }) =>
        appendPage(previous, fetchMoreResult, after),
    })
      .then(({ data: more }) => {
        const edges = more?.me?.defaultAccount?.transactions?.edges ?? []
        nameCounterparties(
          edges.map(({ node }) => node),
          { first: HISTORY_PAGE_SIZE, after },
        )
        return "idle" as const
      })
      .catch((err) => {
        getCrashlytics().recordError(err)
        return listEnd.current === after ? ("failed" as const) : ("idle" as const)
      })
      .then((outcome) => {
        if (loadingAfter.current !== after) return
        loadingAfter.current = undefined
        setMoreState(outcome)
      })
  }, [transactions, loading, fetchMore, nameCounterparties])

  useEffect(() => {
    if (loading || !endReached.current) return
    endReached.current = false
    loadMore()
  }, [loading, loadMore])

  const sections = useMemo(
    () =>
      groupByDate({
        items:
          transactions?.edges?.map((edge) => ({
            source: "ibex" as const,
            transaction: edge.node,
          })) ?? [],
        getTimestamp: getTransactionTimestamp,
        LL,
        locale,
      }),
    [transactions, LL, locale],
  )

  useEffect(() => {
    if (error) getCrashlytics().recordError(error)
  }, [error])

  if (error && !transactions) {
    return (
      <Screen backgroundColor={sg.color.page}>
        <View style={styles.noTransactionView}>
          <Text accessibilityRole="alert" style={styles.noTransactionText}>
            {LL.common.transactionsError()}
          </Text>
          <GaloySecondaryButton
            title={LL.common.tryAgain()}
            loading={loading}
            onPress={() => {
              refetch().catch(() => undefined)
            }}
          />
        </View>
      </Screen>
    )
  }

  if (!transactions) {
    return <Loading />
  }

  const onEndReached = () => {
    // A failed page waits for its Try again button.
    if (moreState !== "failed") loadMore()
  }

  const footer =
    moreState === "loading" ? (
      <View testID="history-loading-more" style={styles.footer}>
        <BarIndicator color={sg.color.accent} count={5} size={20} />
      </View>
    ) : moreState === "failed" ? (
      <View style={styles.footer}>
        <Text accessibilityRole="alert" style={styles.noTransactionText}>
          {LL.common.transactionsError()}
        </Text>
        <GaloySecondaryButton title={LL.common.tryAgain()} onPress={loadMore} />
      </View>
    ) : null

  return (
    <Screen backgroundColor={sg.color.page}>
      <SectionList
        stickySectionHeadersEnabled
        showsVerticalScrollIndicator={false}
        maxToRenderPerBatch={10}
        initialNumToRender={20}
        renderItem={({ item }) => <TxItem key={getTransactionId(item)} tx={item} />}
        renderSectionHeader={({ section: { title } }) => (
          <View style={styles.sectionHeaderContainer}>
            <Text style={styles.sectionHeaderText}>{title}</Text>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.noTransactionView}>
            <SgIcon name="clock" look={sg.row.glyph} size={sg.size.icon.header} />
            <Text style={styles.noTransactionText}>
              {LL.TransactionScreen.noTransaction()}
            </Text>
          </View>
        }
        sections={sections}
        ListHeaderComponent={<UsdtSendActivity />}
        keyExtractor={(item) => getTransactionId(item)}
        ListFooterComponent={footer}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        onRefresh={() => {
          setMoreState("idle")
          refetch().catch(() => undefined)
        }}
        refreshing={loading}
        contentContainerStyle={styles.listContent}
      />
    </Screen>
  )
}

/**
 * `previous` with the page after `after` added, or `previous` as it is when the
 * list no longer ends there: a refresh replaced it while the page loaded.
 */
const appendPage = (
  previous: TransactionListForDefaultAccountQuery,
  next: TransactionListForDefaultAccountQuery | undefined,
  after: string,
): TransactionListForDefaultAccountQuery => {
  const list = previous.me?.defaultAccount?.transactions
  const page = next?.me?.defaultAccount?.transactions
  if (!previous.me || !list || !page || list.pageInfo.endCursor !== after) return previous

  const edges = list.edges ?? []
  const ids = new Set(edges.map(({ node }) => node.id))
  return {
    ...previous,
    me: {
      ...previous.me,
      defaultAccount: {
        ...previous.me.defaultAccount,
        transactions: {
          ...page,
          edges: [
            ...edges,
            ...(page.edges ?? []).filter(({ node }) => !ids.has(node.id)),
          ],
        },
      },
    },
  }
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  listContent: {
    flexGrow: 1,
    paddingHorizontal: sg.space.page,
    paddingBottom: sg.space.xxl,
  },
  footer: {
    marginVertical: sg.space.page,
    gap: sg.space.md,
  },
  noTransactionView: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: sg.size.headerButton,
    paddingHorizontal: sg.space.page,
    gap: sg.space.md,
  },
  noTransactionText: {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    textAlign: "center",
  },
  sectionHeaderContainer: {
    backgroundColor: sg.color.page,
    paddingTop: sg.space.lg,
    paddingBottom: sg.space.sm,
  },
  sectionHeaderText: {
    color: sg.color.textMuted,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.caption.size,
    letterSpacing: 0.4,
  },
}))
