import { gql, type ApolloClient, type NormalizedCacheObject } from "@apollo/client"
import {
  UsdtSendCapabilityDocument,
  UsdtSendOneDocument,
  UsdtSendListDocument,
  UsdtSendQuoteDocument,
  UsdtSendSubmitDocument,
  type UsdtSendCapabilityQuery,
  type UsdtSendListQuery,
  type UsdtSendOneQuery,
  type UsdtSendOneQueryVariables,
  type UsdtSendQuoteMutation,
  type UsdtSendQuoteMutationVariables,
  type UsdtSendSubmitMutation,
  type UsdtSendSubmitMutationVariables,
} from "@app/graphql/generated"
import {
  SendRefused,
  type Capability,
  type Send,
  type SendTransport,
} from "./usdt-send-engine"

// build/R/orders/send-contract.md, v2 (backend schema). The server decides LIVE,
// SIMULATED or UNAVAILABLE; every payload says whether it is simulated.
gql`
  fragment usdtSendFields on UsdtSend {
    id
    simulated
    status
    network
    asset
    address
    amount
    fee
    total
    quoteId
    createdAt
    updatedAt
    txHash
    failureReason
  }
  query usdtSendCapability {
    usdtSendCapability {
      mode
      simulated
      walletId
      minAmount
      maxAmount
      simulatedBalance
      unavailableReason
    }
  }
  mutation usdtSendQuote($input: UsdtSendQuoteCreateInput!) {
    usdtSendQuoteCreate(input: $input) {
      errors {
        code
      }
      quote {
        id
        simulated
        network
        asset
        address
        amount
        fee
        total
        expiresAt
      }
    }
  }
  mutation usdtSendSubmit($input: UsdtSendSubmitInput!) {
    usdtSendSubmit(input: $input) {
      errors {
        code
      }
      send {
        ...usdtSendFields
      }
    }
  }
  query usdtSendOne($id: ID!) {
    usdtSend(id: $id) {
      errors {
        code
      }
      send {
        ...usdtSendFields
      }
    }
  }
  query usdtSendList {
    usdtSends(first: 50) {
      ...usdtSendFields
    }
  }
`

const unavailable: Capability = {
  mode: "UNAVAILABLE",
  simulated: false,
  walletId: null,
  minAmount: null,
  maxAmount: null,
  simulatedBalance: null,
  unavailableReason: null,
}

/** The server's stated refusal, by code only: messages are not logged or shown. */
function refusal(errors: readonly { code: string }[] | undefined) {
  return errors?.length ? new SendRefused(errors[0].code) : undefined
}

export function graphqlSendTransport(
  client: ApolloClient<NormalizedCacheObject>,
): SendTransport {
  return {
    async capability() {
      const { data } = await client.query<UsdtSendCapabilityQuery>({
        query: UsdtSendCapabilityDocument,
        fetchPolicy: "no-cache",
      })
      const c = data?.usdtSendCapability
      return c
        ? {
            mode: c.mode,
            simulated: c.simulated,
            walletId: c.walletId ?? null,
            minAmount: c.minAmount ?? null,
            maxAmount: c.maxAmount ?? null,
            simulatedBalance: c.simulatedBalance ?? null,
            unavailableReason: c.unavailableReason ?? null,
          }
        : unavailable
    },
    async quote(walletId, address, amount) {
      const { data } = await client.mutate<
        UsdtSendQuoteMutation,
        UsdtSendQuoteMutationVariables
      >({
        mutation: UsdtSendQuoteDocument,
        variables: { input: { walletId, address, amount } },
        fetchPolicy: "no-cache",
      })
      const payload = data?.usdtSendQuoteCreate
      const refused = refusal(payload?.errors)
      if (refused) throw refused
      if (!payload?.quote) throw new Error("No quote")
      return payload.quote
    },
    async submit(quoteId, idempotencyKey) {
      const { data } = await client.mutate<
        UsdtSendSubmitMutation,
        UsdtSendSubmitMutationVariables
      >({
        mutation: UsdtSendSubmitDocument,
        variables: { input: { quoteId, idempotencyKey } },
        fetchPolicy: "no-cache",
      })
      const payload = data?.usdtSendSubmit
      const refused = refusal(payload?.errors)
      if (refused) throw refused
      // No send and no stated error is an unknown outcome, never a refusal.
      if (!payload?.send) throw new Error("No answer")
      return payload.send as Send
    },
    async send(id) {
      const { data } = await client.query<UsdtSendOneQuery, UsdtSendOneQueryVariables>({
        query: UsdtSendOneDocument,
        variables: { id },
        fetchPolicy: "no-cache",
      })
      const payload = data?.usdtSend
      // Unknown or another account's id: { send: null, errors: [NOT_FOUND] }.
      if (payload?.errors.some((e) => e.code === "NOT_FOUND")) return null
      const refused = refusal(payload?.errors)
      if (refused) throw refused
      if (!payload?.send) throw new Error("No answer")
      return payload.send as Send
    },
    async sends() {
      const { data } = await client.query<UsdtSendListQuery>({
        query: UsdtSendListDocument,
        fetchPolicy: "no-cache",
      })
      if (!data?.usdtSends) throw new Error("No list")
      // Rows are raw: the engine verifies each one (verifySend) before use.
      return data.usdtSends as unknown as Send[]
    },
  }
}
