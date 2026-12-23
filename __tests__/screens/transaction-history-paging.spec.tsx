import React from "react"
import { RefreshControl, SectionList } from "react-native"
import { GraphQLError } from "graphql"
import { ApolloClient, ApolloLink, ApolloProvider, Observable } from "@apollo/client"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"

import { createCache } from "@app/graphql/cache"
import { TransactionListForDefaultAccountDocument } from "@app/graphql/generated"
import { IsAuthedContextProvider } from "@app/graphql/is-authed-context"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import theme from "@app/rne-theme/theme"
import { USDTransactionHistory } from "@app/screens/transaction-history/USDTransactionHistory"
import { COUNTERPARTY_NAMES_DELAY_MS } from "@app/screens/transaction-history/use-counterparty-names"
import type { UnifiedTransaction } from "@app/types/transactions"

import { graphqlTx } from "../assistant/fakes"

jest.mock("@app/i18n/i18n-react", () => {
  const { i18nObject: i18n } = jest.requireActual("@app/i18n/i18n-util")
  return { useI18nContext: () => ({ LL: i18n("en"), locale: "en" }) }
})
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
jest.mock("@app/screens/usdt-send/usdt-send-activity", () => ({
  UsdtSendActivity: () => null,
}))
jest.mock("@app/components/transaction-item", () => {
  const { Text } = jest.requireActual("react-native")
  return {
    TxItem: ({ tx }: { tx: UnifiedTransaction }) =>
      tx.source === "ibex" ? (
        <Text testID="row">
          {`${tx.transaction.id}:${tx.transaction.flashCounterpartyUsername ?? "-"}`}
        </Text>
      ) : null,
  }
})

loadLocale("en")
const TRY_AGAIN = i18nObject("en").common.tryAgain()

type Variables = { first?: number; after?: string }
type Answer = { rows: string[]; next?: string } | Error

// Each test has its own ids: a row is asked about once per app run.
let test = 0
// The first render compiles the whole screen: over 3 s on a busy machine with a cold cache.
jest.setTimeout(30000)

beforeEach(() => {
  test += 1
  jest.useFakeTimers()
})
afterEach(() => jest.useRealTimers())

const ids = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `t${test}-${from + i}`)

const page = (
  { rows, next }: Exclude<Answer, Error>,
  names: Record<string, string> = {},
) => ({
  me: {
    __typename: "User",
    id: "me",
    defaultAccount: {
      __typename: "ConsumerAccount",
      id: "account",
      transactions: {
        __typename: "TransactionConnection",
        pageInfo: {
          __typename: "PageInfo",
          hasNextPage: next !== undefined,
          hasPreviousPage: false,
          startCursor: null,
          endCursor: next ?? "end",
        },
        edges: rows.map((id) => ({
          __typename: "TransactionEdge",
          cursor: id,
          node: {
            ...graphqlTx({
              id,
              createdAt: 1_700_000_000,
              initiationVia: { __typename: "InitiationViaLn", paymentHash: "" },
              settlementVia: { __typename: "SettlementViaLn", paymentSecret: null },
            }),
            flashCounterpartyUsername: names[id] ?? null,
          },
        })),
      },
    },
  },
})

/** The history screen over a server whose answers the test decides. */
const show = ({
  list,
  names = () => page({ rows: [] }),
  cached,
}: {
  list: (variables: Variables) => Answer | Promise<Answer>
  names?: (variables: Variables) => ReturnType<typeof page>
  cached?: Exclude<Answer, Error>
}) => {
  const requests: { name: string; variables: Variables }[] = []
  const cache = createCache()
  if (cached) {
    cache.writeQuery({
      query: TransactionListForDefaultAccountDocument,
      variables: { first: 20 },
      data: page(cached),
    })
  }
  const link = new ApolloLink(
    ({ operationName, variables }) =>
      new Observable((observer) => {
        requests.push({ name: operationName, variables })
        const answer =
          operationName === "transactionCounterparties"
            ? Promise.resolve(names(variables))
            : Promise.resolve(list(variables)).then((result) =>
                result instanceof Error ? result : page(result),
              )
        answer.then((result) => {
          observer.next(
            result instanceof Error
              ? { errors: [new GraphQLError(result.message)] }
              : { data: result },
          )
          observer.complete()
        })
      }),
  )
  const screen = render(
    <ApolloProvider client={new ApolloClient({ cache, link })}>
      <ThemeProvider theme={theme}>
        <IsAuthedContextProvider value={true}>
          <USDTransactionHistory />
        </IsAuthedContextProvider>
      </ThemeProvider>
    </ApolloProvider>,
  )
  // Rows as the list holds them, drawn or not.
  const listed = () =>
    screen
      .UNSAFE_getByType(SectionList)
      .props.sections.flatMap(({ data }: { data: { transaction: { id: string } }[] }) =>
        data.map(({ transaction }) => transaction.id),
      )
  const scrollToEnd = () =>
    act(async () => screen.UNSAFE_getByType(SectionList).props.onEndReached())
  const listRequests = () =>
    requests.filter(({ name }) => name === "transactionListForDefaultAccount")
  return { ...screen, requests, listRequests, listed, scrollToEnd }
}

const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
const settle = () => advance(50)

describe("history paging", () => {
  it("loads 20 rows first and adds a page each time the end is reached", async () => {
    const all = ids(0, 45)
    const screen = show({
      list: ({ after }) => {
        const start = after ? Number(after) : 0
        const next = start + 20
        return {
          rows: all.slice(start, next),
          next: next < all.length ? String(next) : undefined,
        }
      },
    })
    await waitFor(() => expect(screen.listed()).toEqual(all.slice(0, 20)))

    await screen.scrollToEnd()
    await waitFor(() => expect(screen.listed()).toEqual(all.slice(0, 40)))
    await screen.scrollToEnd()
    await waitFor(() => expect(screen.listed()).toEqual(all))
    await screen.scrollToEnd()
    await settle()

    expect(screen.listRequests().map(({ variables }) => variables)).toEqual([
      { first: 20 },
      { first: 20, after: "20" },
      { first: 20, after: "40" },
    ])
  })

  it("shows a failed page as such, keeps the rows, and loads it on Try again", async () => {
    const all = ids(0, 25)
    let fail = true
    const screen = show({
      list: ({ after }) => {
        if (!after) return { rows: all.slice(0, 20), next: "20" }
        return fail ? new Error("down") : { rows: all.slice(20) }
      },
    })
    await waitFor(() => expect(screen.listed()).toHaveLength(20))

    await screen.scrollToEnd()
    await waitFor(() => expect(screen.getByText(TRY_AGAIN)).toBeTruthy())
    expect(screen.listed()).toHaveLength(20)

    await screen.scrollToEnd()
    await settle()
    expect(screen.listRequests()).toHaveLength(2)

    fail = false
    fireEvent.press(screen.getByText(TRY_AGAIN))
    await waitFor(() => expect(screen.listed()).toEqual(all))
    expect(screen.queryByText(TRY_AGAIN)).toBeNull()
  })

  it("waits for the refresh of a saved list, then continues from the fresh one", async () => {
    const saved = ids(100, 20)
    const fresh = ids(0, 40)
    let answerFirst: (answer: Answer) => void = () => undefined
    const screen = show({
      cached: { rows: saved, next: "stale" },
      list: ({ after }) =>
        after
          ? { rows: fresh.slice(20) }
          : new Promise<Answer>((resolve) => {
              answerFirst = resolve
            }),
    })
    await waitFor(() => expect(screen.listed()).toEqual(saved))
    await screen.scrollToEnd()
    expect(screen.listRequests()).toHaveLength(1)

    await act(async () => answerFirst({ rows: fresh.slice(0, 20), next: "20" }))
    await waitFor(() => expect(screen.listed()).toEqual(fresh))
    expect(screen.listRequests()[1].variables.after).toBe("20")
  })

  it("drops a page that arrives after a refresh replaced the list", async () => {
    const old = ids(0, 40)
    const fresh = ids(100, 20)
    let refreshed = false
    let answerPage: (answer: Answer) => void = () => undefined
    const screen = show({
      list: ({ after }) => {
        if (after)
          return new Promise<Answer>((resolve) => {
            answerPage = resolve
          })
        return refreshed ? { rows: fresh } : { rows: old.slice(0, 20), next: "20" }
      },
    })
    await waitFor(() => expect(screen.listed()).toHaveLength(20))
    await screen.scrollToEnd()

    refreshed = true
    await act(async () => screen.UNSAFE_getByType(RefreshControl).props.onRefresh())
    await waitFor(() => expect(screen.listed()).toEqual(fresh))
    await act(async () => answerPage({ rows: old.slice(20) }))
    await settle()
    expect(screen.listed()).toEqual(fresh)
  })

  it("goes on from a refreshed list while the old one's page is still loading, and ignores its failure", async () => {
    const old = ids(0, 20)
    const fresh = ids(100, 40)
    let refreshed = false
    let answerOld: (answer: Answer) => void = () => undefined
    const screen = show({
      list: ({ after }) => {
        if (after === "old")
          return new Promise<Answer>((resolve) => {
            answerOld = resolve
          })
        if (after === "fresh") return { rows: fresh.slice(20) }
        return refreshed
          ? { rows: fresh.slice(0, 20), next: "fresh" }
          : { rows: old, next: "old" }
      },
    })
    await waitFor(() => expect(screen.listed()).toEqual(old))
    await screen.scrollToEnd()

    refreshed = true
    await act(async () => screen.UNSAFE_getByType(RefreshControl).props.onRefresh())
    await waitFor(() => expect(screen.listed()).toEqual(fresh.slice(0, 20)))
    await screen.scrollToEnd()
    await waitFor(() => expect(screen.listed()).toEqual(fresh))

    await act(async () => answerOld(new Error("down")))
    await settle()
    expect(screen.queryByText(TRY_AGAIN)).toBeNull()
    expect(screen.listed()).toEqual(fresh)
  })
})

describe("names on new rows", () => {
  const nameRequests = (screen: ReturnType<typeof show>) =>
    screen.requests.filter(({ name }) => name === "transactionCounterparties")

  it("draws rows at once and names them a moment later, page by page", async () => {
    const all = ids(0, 22)
    const screen = show({
      list: ({ after }) =>
        after ? { rows: all.slice(20) } : { rows: all.slice(0, 20), next: "20" },
      names: ({ after }) =>
        after
          ? page({ rows: all.slice(20) }, { [all[21]]: "carol" })
          : page({ rows: all.slice(0, 20) }, { [all[0]]: "bob" }),
    })
    await waitFor(() => expect(screen.getByText(`${all[0]}:-`)).toBeTruthy())
    expect(nameRequests(screen)).toHaveLength(0)

    await advance(COUNTERPARTY_NAMES_DELAY_MS)
    await waitFor(() => expect(screen.getByText(`${all[0]}:bob`)).toBeTruthy())
    // The rest of the list is as it was, cursors and all.
    expect(screen.listed()).toHaveLength(20)

    await screen.scrollToEnd()
    await waitFor(() => expect(screen.listed()).toEqual(all))
    await advance(COUNTERPARTY_NAMES_DELAY_MS)
    expect(nameRequests(screen).map(({ variables }) => variables)).toEqual([
      { first: 20 },
      { first: 20, after: "20" },
    ])
  })

  it("asks about a row once, and not after the screen closed", async () => {
    const rows = ids(0, 3)
    const first = show({ list: () => ({ rows }) })
    await waitFor(() => expect(first.listed()).toHaveLength(3))
    first.unmount()
    await advance(10_000)
    expect(nameRequests(first)).toHaveLength(0)

    const second = show({ list: () => ({ rows }) })
    await waitFor(() => expect(second.listed()).toHaveLength(3))
    await advance(10_000)
    expect(nameRequests(second)).toHaveLength(1)

    const third = show({ list: () => ({ rows }) })
    await waitFor(() => expect(third.listed()).toHaveLength(3))
    await advance(10_000)
    expect(nameRequests(third)).toHaveLength(0)
  })
})
