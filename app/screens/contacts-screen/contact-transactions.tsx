import { gql } from "@apollo/client"
import { useI18nContext } from "@app/i18n/i18n-react"
import * as React from "react"
import { SectionList, StyleSheet, Text, View } from "react-native"
import { TxItem } from "../../components/transaction-item"
import { toastShow } from "../../utils/toast"

import { useTransactionListForContactQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { groupTransactionsByDate } from "@app/graphql/transactions"
import { makeStyles } from "@rneui/themed"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

gql`
  query transactionListForContact(
    $username: Username!
    $first: Int
    $after: String
    $last: Int
    $before: String
  ) {
    me {
      id
      contactByUsername(username: $username) {
        transactions(first: $first, after: $after, last: $last, before: $before) {
          ...TransactionList
        }
      }
    }
  }
`

type Props = {
  contactUsername: string
}

export const ContactTransactions = ({ contactUsername }: Props) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL, locale } = useI18nContext()
  const isAuthed = useIsAuthed()
  const { error, data, fetchMore } = useTransactionListForContactQuery({
    variables: { username: contactUsername },
    skip: !isAuthed,
  })

  const transactions = data?.me?.contactByUsername?.transactions

  const sections = React.useMemo(
    () =>
      groupTransactionsByDate({
        txs: transactions?.edges?.map((edge) => edge.node) ?? [],
        LL,
        locale,
      }),
    [transactions, LL],
  )

  if (error) {
    toastShow({
      message: (translations) => translations.common.transactionsError(),
      currentTranslation: LL,
    })
    return <></>
  }

  if (!transactions) {
    return <></>
  }

  const fetchNextTransactionsPage = () => {
    const pageInfo = transactions?.pageInfo

    if (pageInfo.hasNextPage) {
      fetchMore({
        variables: {
          username: contactUsername,
          after: pageInfo.endCursor,
        },
      })
    }
  }

  return (
    <View style={styles.screen}>
      <Surface look={sg.list.surface} style={StyleSheet.absoluteFill} />
      <SectionList
        style={styles.listViewport}
        renderItem={({ item }) => (
          <TxItem key={`txn-${item.id}`} tx={{ source: "ibex", transaction: item }} />
        )}
        initialNumToRender={20}
        renderSectionHeader={({ section: { title } }) => (
          <View style={styles.sectionHeaderContainer}>
            <Text style={styles.sectionHeaderText} accessibilityRole="header">
              {title}
            </Text>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.noTransactionView}>
            <Text style={styles.noTransactionText}>
              {LL.TransactionScreen.noTransaction()}
            </Text>
          </View>
        }
        sections={sections}
        keyExtractor={(item) => item.id}
        onEndReached={fetchNextTransactionsPage}
        onEndReachedThreshold={0.5}
      />
    </View>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    noTransactionText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
      textAlign: "center",
    },

    noTransactionView: {
      alignItems: "center",
      flex: 1,
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.size.listHeaderHeight,
    },

    screen: {
      flex: 1,
    },

    listViewport: {
      borderRadius: sg.list.surface.radius,
      overflow: "hidden",
    },

    sectionHeaderContainer: {
      backgroundColor: sg.color.page,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      minHeight: sg.size.listHeaderHeight - sg.space.lg,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.tight,
    },

    sectionHeaderText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      fontVariant: ["tabular-nums"],
    },
  }
})
