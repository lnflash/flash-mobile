import { useCallback, useEffect, useRef } from "react"
import { gql, useApolloClient } from "@apollo/client"

import {
  TransactionCounterpartiesDocument,
  TransactionFragment,
  TransactionCounterpartiesQuery,
  TransactionCounterpartiesQueryVariables,
} from "@app/graphql/generated"

gql`
  query transactionCounterparties($first: Int, $after: String) {
    me {
      id
      defaultAccount {
        id
        transactions(first: $first, after: $after) {
          edges {
            node {
              id
              flashCounterpartyUsername
            }
          }
        }
      }
    }
  }
`

/** How long the server gets to look a new row up before the app asks again. */
export const COUNTERPARTY_NAMES_DELAY_MS = 2_500

// Most rows without a name are outside payments, which never get one, so each
// row is asked about once per app run.
const askedIds = new Set<string>()

/**
 * Names the other Flash user on rows that came without one. The server answers
 * a list without waiting for names it has yet to look up; asked again a moment
 * later it has them. They go into the cache, so every list that shows the row
 * picks them up. Rows that stay unnamed, and failed requests, change nothing.
 *
 * Call the returned function with a page's rows and the arguments it was read
 * with.
 */
export const useCounterpartyNames = () => {
  const client = useApolloClient()
  const timers = useRef(new Map<ReturnType<typeof setTimeout>, string[]>())

  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach((ids, timer) => {
        clearTimeout(timer)
        ids.forEach((id) => askedIds.delete(id))
      })
      pending.clear()
    }
  }, [])

  return useCallback(
    (
      rows: readonly TransactionFragment[],
      page: TransactionCounterpartiesQueryVariables,
    ) => {
      const ids = rows
        .filter(
          (tx) =>
            tx.settlementVia.__typename === "SettlementViaLn" &&
            !tx.flashCounterpartyUsername &&
            !askedIds.has(tx.id),
        )
        .map((tx) => tx.id)
      if (ids.length === 0) return
      ids.forEach((id) => askedIds.add(id))

      const timer = setTimeout(async () => {
        timers.current.delete(timer)
        try {
          const { data } = await client.query<
            TransactionCounterpartiesQuery,
            TransactionCounterpartiesQueryVariables
          >({
            query: TransactionCounterpartiesDocument,
            variables: page,
            // The answer holds only part of each row: cached as a list, it
            // would replace the one on screen.
            fetchPolicy: "no-cache",
          })
          const edges = data?.me?.defaultAccount?.transactions?.edges ?? []
          client.cache.batch({
            update: (cache) =>
              edges.forEach(({ node }) => {
                const username = node.flashCounterpartyUsername
                if (!username || !ids.includes(node.id)) return
                // Should a later read lose the name, it may be asked for again.
                askedIds.delete(node.id)
                // Does nothing for a row no longer cached, as after a logout.
                cache.modify({
                  id: cache.identify({ __typename: "Transaction", id: node.id }),
                  fields: { flashCounterpartyUsername: () => username },
                })
              }),
          })
        } catch {
          ids.forEach((id) => askedIds.delete(id))
        }
      }, COUNTERPARTY_NAMES_DELAY_MS)
      timers.current.set(timer, ids)
    },
    [client],
  )
}
