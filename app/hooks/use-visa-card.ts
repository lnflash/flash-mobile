import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { gql, useApolloClient } from "@apollo/client"
import { v4 as uuidv4 } from "uuid"

import {
  useVisaCardFreezeMutation,
  useVisaCardIdentityLinkMutation,
  useVisaCardIssueMutation,
  useVisaCardLoadMutation,
  useVisaCardPurchasesQuery,
  useVisaCardRevealMutation,
  useVisaCardStartMutation,
  useVisaCardStateQuery,
  useVisaCardTestAddMoneyMutation,
  useVisaCardTestPurchaseMutation,
  VisaCardStateDocument,
  type VirtualCardLoadStatus,
  type VisaCardLoadMutation,
} from "@app/graphql/generated"
import { loadErrorHint } from "@app/screens/visa-card-screen/view-model"

/** The home screen's queries that show Cash and recent activity, refetched by name after a load. */
export const HOME_QUERIES = ["homeAuthed"]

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

/** A load the server has started, as the mutation hands it back. */
export type VisaCardStartedLoad = {
  id: string
  amountCents: number
  status: VirtualCardLoadStatus
  createdAt: number
}

/**
 * What one confirm tap came to: the server started a load (its status may
 * already be final), refused it with a code, or could not be reached. A press
 * while a call is still out is ignored and sends nothing. A press for another
 * amount while a key is held sends nothing and names the held amount.
 */
export type VisaCardLoadAttempt =
  | { kind: "started"; load: VisaCardStartedLoad }
  | { kind: "refused"; code?: string | null }
  | { kind: "network" }
  | { kind: "ignored" }
  | { kind: "held"; amountCents: number }

/**
 * Moves dollars from Cash onto the card. One call at a time: a press while a
 * call is out does nothing. The `clientKey` is made at the first confirm and
 * reused for every resend until an outcome is seen, so a lost reply can never
 * become a second load: the server answers a repeated key with the same load.
 * An outcome is a load that is no longer PENDING (in the reply, or later in the
 * cached card state as polling brings it) or a refusal the server named. A
 * network error, or an error the app cannot name, keeps the key. The key is
 * held together with its amount: every resend under it sends that amount, and
 * no other amount goes out until an outcome drops it (`heldCents` says which).
 * The key lives only as long as the screen; after an app kill `lastLoad` shows
 * what happened.
 */
export const useVisaCardLoad = () => {
  const [mutate] = useVisaCardLoadMutation()
  const client = useApolloClient()
  const { data } = useVisaCardStateQuery({ fetchPolicy: "cache-only" })
  const keyRef = useRef<{ key: string; amountCents: number } | undefined>(undefined)
  const [heldCents, setHeldCents] = useState<number>()
  // The load this key started that has not settled yet.
  const openIdRef = useRef<string | undefined>(undefined)
  const inFlightRef = useRef(false)
  const [sending, setSending] = useState(false)

  const lastLoad = data?.virtualCard?.lastLoad
  const lastLoadRef = useRef(lastLoad)
  lastLoadRef.current = lastLoad

  /** An outcome was seen: the key and its amount go together. */
  const dropKey = useCallback(() => {
    keyRef.current = undefined
    setHeldCents(undefined)
  }, [])

  // Not awaited: the load's own reply decides what the screen says, and a
  // refetch that fails must never turn a load the server took into an error.
  const refreshState = useCallback(() => {
    client.refetchQueries({ include: [VisaCardStateDocument] }).catch(() => undefined)
  }, [client])

  // A load moves Cash when it starts and again if it is returned: the home
  // screen's balance and activity read again by name on every reply that started
  // one, on a lost reply that may have, and once more when it settles. Not
  // awaited, and a failure there never reaches this screen.
  const refreshHome = useCallback(() => {
    client.refetchQueries({ include: HOME_QUERIES }).catch(() => undefined)
  }, [client])

  useEffect(() => {
    if (
      openIdRef.current !== undefined &&
      lastLoad?.id === openIdRef.current &&
      lastLoad.status !== "PENDING"
    ) {
      openIdRef.current = undefined
      dropKey()
      refreshHome()
    }
  }, [lastLoad?.id, lastLoad?.status, dropKey, refreshHome])

  /** The server's answer as an attempt, dropping the key once there is an outcome. */
  const settle = useCallback(
    (
      payload: VisaCardLoadMutation["virtualCardLoad"] | undefined,
    ): VisaCardLoadAttempt => {
      if (!payload) {
        refreshHome()
        return { kind: "network" }
      }
      if (payload.load) {
        const started: VisaCardStartedLoad = {
          id: payload.load.id,
          amountCents: payload.load.amountCents,
          status: payload.load.status,
          createdAt: payload.load.createdAt,
        }
        // Cash may have left already, settled or not.
        refreshHome()
        // A refetch may already hold this load settled.
        const seen = lastLoadRef.current
        const settled =
          started.status !== "PENDING" ||
          (seen?.id === started.id && seen.status !== "PENDING")
        if (settled) {
          openIdRef.current = undefined
          dropKey()
        } else {
          openIdRef.current = started.id
        }
        return { kind: "started", load: started }
      }
      const code = payload.errors[0]?.code
      // Only a refusal the app can name is an outcome; anything else may have
      // started a load, so its key stays for the resend.
      if (loadErrorHint(code) !== "generic") dropKey()
      return { kind: "refused", code }
    },
    [dropKey, refreshHome],
  )

  const load = useCallback(
    (amountCents: number): Promise<VisaCardLoadAttempt> => {
      if (inFlightRef.current) return Promise.resolve({ kind: "ignored" as const })
      // A held key goes out only with the amount it was made for.
      const held = keyRef.current
      if (held && held.amountCents !== amountCents) {
        return Promise.resolve({ kind: "held" as const, amountCents: held.amountCents })
      }
      const attempt = held ?? { key: uuidv4(), amountCents }
      if (!held) {
        keyRef.current = attempt
        setHeldCents(attempt.amountCents)
      }
      inFlightRef.current = true
      setSending(true)
      return mutate({
        variables: {
          input: { amountCents: attempt.amountCents, clientKey: attempt.key },
        },
      })
        .then(
          (result) => {
            refreshState()
            return settle(result.data?.virtualCardLoad)
          },
          (): VisaCardLoadAttempt => {
            // A lost reply may have started a load: the state shows it and blocks
            // Load, and home shows the Cash it may have taken.
            refreshState()
            refreshHome()
            return { kind: "network" }
          },
        )
        .finally(() => {
          inFlightRef.current = false
          setSending(false)
        })
    },
    [mutate, refreshState, refreshHome, settle],
  )

  return { load, sending, heldCents }
}
