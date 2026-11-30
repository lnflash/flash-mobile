import React, { useEffect, useMemo } from "react"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { SectionList, View } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Text, makeStyles } from "@rneui/themed"

// components
import { Screen } from "@app/components/screen"
import { TxItem } from "../../components/transaction-item"
import { Loading } from "@app/contexts/ActivityIndicatorContext"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// graphql
import { useTransactionListForDefaultAccountQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"

// types
import { getTransactionId, getTransactionTimestamp } from "@app/types/transactions"

// utils
import { GaloySecondaryButton } from "@app/components/atomic/galoy-secondary-button"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { groupByDate } from "@app/utils/transactions"
import { UsdtSendActivity } from "@app/screens/usdt-send/usdt-send-activity"

export const USDTransactionHistory: React.FC = () => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL, locale } = useI18nContext()

  const { data, error, fetchMore, refetch, loading } =
    useTransactionListForDefaultAccountQuery({
      fetchPolicy: "cache-and-network",
      skip: !useIsAuthed(),
    })

  const transactions = data?.me?.defaultAccount?.transactions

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

  const fetchNextTransactionsPage = () => {
    const pageInfo = transactions?.pageInfo

    if (pageInfo.hasNextPage) {
      fetchMore({
        variables: {
          after: pageInfo.endCursor,
        },
      })
    }
  }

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
        onEndReached={fetchNextTransactionsPage}
        onEndReachedThreshold={0.5}
        onRefresh={refetch}
        refreshing={loading}
        contentContainerStyle={styles.listContent}
      />
    </Screen>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  listContent: {
    flexGrow: 1,
    paddingHorizontal: sg.space.page,
    paddingBottom: sg.space.xxl,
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
