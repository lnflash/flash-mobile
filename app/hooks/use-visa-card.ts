import { gql } from "@apollo/client"

import {
  useVisaCardFreezeMutation,
  useVisaCardIdentityLinkMutation,
  useVisaCardIssueMutation,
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
