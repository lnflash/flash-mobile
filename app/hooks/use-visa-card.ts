import { useCallback, useMemo, useRef, useState } from "react"
import { gql } from "@apollo/client"

import {
  useVisaCardFreezeMutation,
  useVisaCardIdentityLinkMutation,
  useVisaCardIssueMutation,
  useVisaCardPurchasesQuery,
  useVisaCardRevealMutation,
  useVisaCardStartMutation,
  useVisaCardStateQuery,
  useVisaCardTestAddMoneyMutation,
  useVisaCardTestPurchaseMutation,
} from "@app/graphql/generated"

// Every operation name in this file starts with "VisaCard": the server redacts
// card operations from its logs by that prefix, so renaming one would leak
// card data into logs. The legal name is always the `legalName` field/variable
// for the same reason.

gql`
  query VisaCardState {
    virtualCard {
      balance {
        availableCents
        currency
        pendingCents
      }
      card {
        brand
        expMonth
        expYear
        id
        last4
        status
      }
      purchases {
        amountCents
        createdAt
        currency
        declineReason
        id
        isCredit
        merchant
        status
      }
      lastLoad {
        amountCents
        createdAt
        id
        status
      }
      loadLimits {
        cashCents
        enabled
        leftTodayCents
        maxCents
        minCents
      }
      loads {
        amountCents
        createdAt
        id
        status
      }
      step
      terms {
        documents {
          kind
          url
        }
        version
      }
      testTools
    }
  }
`

gql`
  query VisaCardPurchases($first: Int, $after: String) {
    virtualCardPurchases(first: $first, after: $after) {
      nextCursor
      purchases {
        amountCents
        createdAt
        currency
        declineReason
        id
        isCredit
        merchant
        status
      }
    }
  }
`

gql`
  query VisaCardGlobals {
    globals {
      virtualCardEnabled
    }
  }
`

gql`
  mutation VisaCardStart(
    $legalName: String!
    $termsVersion: String!
    $acceptTerms: Boolean!
  ) {
    virtualCardStart(
      input: {
        legalName: $legalName
        termsVersion: $termsVersion
        acceptTerms: $acceptTerms
      }
    ) {
      errors {
        message
        code
      }
      state {
        balance {
          availableCents
          currency
          pendingCents
        }
        card {
          brand
          expMonth
          expYear
          id
          last4
          status
        }
        purchases {
          amountCents
          createdAt
          currency
          declineReason
          id
          isCredit
          merchant
          status
        }
        step
        terms {
          documents {
            kind
            url
          }
          version
        }
        testTools
      }
    }
  }
`

gql`
  mutation VisaCardIdentityLink {
    virtualCardIdentityLink {
      errors {
        message
        code
      }
      expiresAt
      url
    }
  }
`

gql`
  mutation VisaCardIssue {
    virtualCardIssue {
      errors {
        message
        code
      }
      state {
        balance {
          availableCents
          currency
          pendingCents
        }
        card {
          brand
          expMonth
          expYear
          id
          last4
          status
        }
        purchases {
          amountCents
          createdAt
          currency
          declineReason
          id
          isCredit
          merchant
          status
        }
        step
        terms {
          documents {
            kind
            url
          }
          version
        }
        testTools
      }
    }
  }
`

gql`
  mutation VisaCardReveal {
    virtualCardReveal {
      errors {
        message
        code
      }
      expiresAt
      url
    }
  }
`

gql`
  mutation VisaCardFreeze($frozen: Boolean!) {
    virtualCardFreeze(input: { frozen: $frozen }) {
      errors {
        message
        code
      }
      state {
        balance {
          availableCents
          currency
          pendingCents
        }
        card {
          brand
          expMonth
          expYear
          id
          last4
          status
        }
        purchases {
          amountCents
          createdAt
          currency
          declineReason
          id
          isCredit
          merchant
          status
        }
        step
        terms {
          documents {
            kind
            url
          }
          version
        }
        testTools
      }
    }
  }
`

gql`
  mutation VisaCardLoad($input: VirtualCardLoadInput!) {
    virtualCardLoad(input: $input) {
      errors {
        code
        message
      }
      load {
        amountCents
        createdAt
        id
        status
      }
    }
  }
`

gql`
  mutation VisaCardTestAddMoney($amountCents: Int!) {
    virtualCardTestAddMoney(input: { amountCents: $amountCents }) {
      errors {
        message
        code
      }
      state {
        balance {
          availableCents
          currency
          pendingCents
        }
        card {
          brand
          expMonth
          expYear
          id
          last4
          status
        }
        purchases {
          amountCents
          createdAt
          currency
          declineReason
          id
          isCredit
          merchant
          status
        }
        step
        terms {
          documents {
            kind
            url
          }
          version
        }
        testTools
      }
    }
  }
`

gql`
  mutation VisaCardTestPurchase($amountCents: Int!, $merchant: VirtualCardTestMerchant!) {
    virtualCardTestPurchase(input: { amountCents: $amountCents, merchant: $merchant }) {
      errors {
        message
        code
      }
      state {
        balance {
          availableCents
          currency
          pendingCents
        }
        card {
          brand
          expMonth
          expYear
          id
          last4
          status
        }
        purchases {
          amountCents
          createdAt
          currency
          declineReason
          id
          isCredit
          merchant
          status
        }
        step
        terms {
          documents {
            kind
            url
          }
          version
        }
        testTools
      }
    }
  }
`

/**
 * The server's complete card state, refetched from the network while the
 * cached copy keeps rendering. Consumers poll while `toVisaCardView` reports
 * `waiting` (issuing or identity checking) and stop once the step settles.
 */
export const useVisaCard = () => {
  const { data, error, loading, refetch, startPolling, stopPolling } =
    useVisaCardStateQuery({
      fetchPolicy: "cache-and-network",
      notifyOnNetworkStatusChange: true,
    })

  return { state: data?.virtualCard, error, loading, refetch, startPolling, stopPolling }
}

/** The card's last four digits from the cached card state; never asks the server. */
export const useVisaCardLast4 = (): string | undefined => {
  const { data } = useVisaCardStateQuery({ fetchPolicy: "cache-only" })
  return data?.virtualCard?.card?.last4 ?? undefined
}

/** Rows per page of the card's purchase history. */
export const VISA_CARD_HISTORY_PAGE = 20

/** Keeps the first row for each id: the provider can repeat a row across pages. */
export const uniqueById = <T extends { id: string }>(rows: ReadonlyArray<T>): T[] => {
  const seen = new Set<string>()
  return rows.filter((row) => {
    if (seen.has(row.id)) return false
    seen.add(row.id)
    return true
  })
}

/**
 * The card's whole purchase history, newest first, a page at a time. The first
 * page is refetched from the network while the cached copy renders; `loadMore`
 * asks for the next older page while the server returns a cursor, and appends
 * it without repeating a row. A refresh starts again from the newest page.
 */
export const useVisaCardPurchases = () => {
  const { data, error, loading, refetch, fetchMore } = useVisaCardPurchasesQuery({
    variables: { first: VISA_CARD_HISTORY_PAGE },
    fetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: true,
  })
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  // Closes the window in which a second end-of-list event repeats the request.
  const inFlight = useRef(false)

  const page = data?.virtualCardPurchases
  const nextCursor = page?.nextCursor ?? null
  const purchases = useMemo(() => uniqueById(page?.purchases ?? []), [page])

  const loadMore = useCallback((): Promise<void> => {
    if (!nextCursor || inFlight.current) return Promise.resolve()
    inFlight.current = true
    setLoadingMore(true)
    setMoreFailed(false)
    return fetchMore({
      variables: { first: VISA_CARD_HISTORY_PAGE, after: nextCursor },
      updateQuery: (previous, { fetchMoreResult }) => {
        if (!fetchMoreResult) return previous
        const older = fetchMoreResult.virtualCardPurchases
        return {
          ...previous,
          virtualCardPurchases: {
            ...older,
            purchases: uniqueById([
              ...previous.virtualCardPurchases.purchases,
              ...older.purchases,
            ]),
          },
        }
      },
    })
      .then(() => undefined)
      .catch(() => setMoreFailed(true))
      .finally(() => {
        inFlight.current = false
        setLoadingMore(false)
      })
  }, [fetchMore, nextCursor])

  const refresh = useCallback(() => {
    setMoreFailed(false)
    // The query's own variables are still the first page's: fetchMore never changes them.
    return refetch()
  }, [refetch])

  return {
    purchases,
    loaded: Boolean(page),
    nextCursor,
    error,
    loading,
    loadingMore,
    moreFailed,
    loadMore,
    refresh,
  }
}

// Link tokens are one-time secrets: they must never be written to Apollo's
// normalized cache, so these two mutations bypass it entirely, and
// `ignoreResults` keeps them out of the hook's result state too. The caller
// reads the awaited result and hands the URL only to the open sheet.
export const useVisaCardIdentityLink = () =>
  useVisaCardIdentityLinkMutation({ fetchPolicy: "no-cache", ignoreResults: true })

export const useVisaCardReveal = () =>
  useVisaCardRevealMutation({ fetchPolicy: "no-cache", ignoreResults: true })

export const useVisaCardStart = () => useVisaCardStartMutation()
export const useVisaCardIssue = () => useVisaCardIssueMutation()
export const useVisaCardFreeze = () => useVisaCardFreezeMutation()
export const useVisaCardTestAddMoney = () => useVisaCardTestAddMoneyMutation()
export const useVisaCardTestPurchase = () => useVisaCardTestPurchaseMutation()
