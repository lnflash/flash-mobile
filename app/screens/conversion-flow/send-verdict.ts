import { ApolloClient, gql } from "@apollo/client"

import {
  LnInvoicePaymentSendStatusDocument,
  LnInvoicePaymentSendStatusQuery,
  LnInvoicePaymentSendStatusQueryVariables,
  PaymentSendResult,
} from "@app/graphql/generated"

import type { SendVerdict } from "./run-swap-parts"

/**
 * What the server says became of a Lightning payment it accepted.
 *
 * The pay request answers "pending" within seconds while IBEX is still
 * routing. When IBEX later gives up, nothing reaches the phone: the payment
 * simply never arrives. The backend's `lnInvoicePaymentSendStatus` reads
 * IBEX's verdict back, which is how a swap can end on "failed" instead of
 * "not confirmed".
 *
 * The field is newer than some servers. A server that does not know it
 * rejects the whole query with HTTP 400, which Apollo treats as a network
 * error (five retries and a global toast). So the schema is asked first, with
 * a plain introspection read that goes around Apollo, and the query is only
 * sent to a server that has the field. Anything but a clear answer is
 * "unknown", which the swap treats exactly as it did before this lookup
 * existed.
 */

gql`
  query lnInvoicePaymentSendStatus($input: LnInvoicePaymentSendStatusInput!) {
    lnInvoicePaymentSendStatus(input: $input) {
      errors {
        message
      }
      status
    }
  }
`

export const SEND_STATUS_FIELD = "lnInvoicePaymentSendStatus"
const PROBE_QUERY = 'query SendStatusProbe { __type(name: "Query") { fields { name } } }'
const PROBE_TIMEOUT_MS = 4000

/** true or false is the schema's answer; undefined means the probe could not tell. */
export type SendStatusProbe = (uri: string) => Promise<boolean | undefined>

export const probeSendStatusField: SendStatusProbe = async (uri) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(uri, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: PROBE_QUERY }),
      signal: controller.signal,
    })
    if (!response.ok) return undefined
    const body = (await response.json()) as {
      data?: { __type?: { fields?: { name?: unknown }[] | null } | null }
    }
    const fields = body?.data?.__type?.fields
    if (!Array.isArray(fields)) return undefined
    return fields.some((f) => f?.name === SEND_STATUS_FIELD)
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

// The schema's answer is kept per endpoint for this app run. A probe that
// could not tell is not kept, so the next read asks again.
const known = new Map<string, Promise<boolean | undefined>>()
export const serverReportsSendStatus = async (
  uri: string,
  probe: SendStatusProbe = probeSendStatusField,
): Promise<boolean> => {
  let answer = known.get(uri)
  if (!answer) {
    answer = probe(uri).catch(() => undefined)
    known.set(uri, answer)
  }
  const result = await answer
  if (result === undefined && known.get(uri) === answer) known.delete(uri)
  return result === true
}

/** Tests only. */
export const forgetSendStatusSupport = () => known.clear()

export const readSendVerdict = async ({
  client,
  endpoint,
  walletId,
  paymentRequest,
  probe,
}: {
  client: Pick<ApolloClient<unknown>, "query">
  endpoint: string
  walletId: string
  paymentRequest: string
  probe?: SendStatusProbe
}): Promise<SendVerdict> => {
  try {
    if (!(await serverReportsSendStatus(endpoint, probe))) return "unknown"

    const { data, errors } = await client.query<
      LnInvoicePaymentSendStatusQuery,
      LnInvoicePaymentSendStatusQueryVariables
    >({
      query: LnInvoicePaymentSendStatusDocument,
      variables: { input: { walletId, paymentRequest } },
      // Every read must be the server's answer of that moment.
      fetchPolicy: "no-cache",
      errorPolicy: "all",
    })
    const payload = data?.lnInvoicePaymentSendStatus
    if (errors?.length || payload?.errors?.length) return "unknown"

    switch (payload?.status) {
      case PaymentSendResult.Success:
        return "success"
      case PaymentSendResult.Failure:
        return "failed"
      case PaymentSendResult.Pending:
        return "pending"
      default:
        // null (the server cannot say) and ALREADY_PAID, which this query
        // never returns.
        return "unknown"
    }
  } catch {
    return "unknown"
  }
}
