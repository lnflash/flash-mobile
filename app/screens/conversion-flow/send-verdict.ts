import { gql } from "@apollo/client"
import { print } from "graphql"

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
 *
 * The query itself goes around Apollo too. It is asked every few seconds
 * while a swap waits, often on a poor connection, and through the shared
 * client every failed read would retry five times, raise the global "network
 * error" toast, and could sign the user out on a 401. A status read that
 * fails must do none of that: it is simply "unknown".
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
const READ_TIMEOUT_MS = 8000
/**
 * How long a "this server has no such field" answer is believed. A server
 * upgraded while the app is open is then noticed without a restart. A "yes"
 * is kept for the app run: fields are not taken away again.
 */
export const SEND_STATUS_NO_ANSWER_TTL_MS = 60_000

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

// The schema's answer is kept per endpoint. A probe that could not tell is
// not kept, so the next read asks again, and a "no" is kept only briefly.
const known = new Map<string, { answer: Promise<boolean | undefined>; at: number }>()
export const serverReportsSendStatus = async (
  uri: string,
  probe: SendStatusProbe = probeSendStatusField,
  now: () => number = Date.now,
): Promise<boolean> => {
  let entry = known.get(uri)
  if (entry && now() - entry.at >= SEND_STATUS_NO_ANSWER_TTL_MS) {
    // Old enough that a "no" would have expired. A "yes" is kept.
    const settled = await entry.answer
    if (settled !== true && known.get(uri) === entry) {
      known.delete(uri)
      entry = undefined
    }
  }
  if (!entry) {
    entry = { answer: probe(uri).catch(() => undefined), at: now() }
    known.set(uri, entry)
  }
  const result = await entry.answer
  if (result === undefined && known.get(uri) === entry) known.delete(uri)
  return result === true
}

/** Tests only. */
export const forgetSendStatusSupport = () => known.clear()

type StatusResponse = {
  data?: LnInvoicePaymentSendStatusQuery | null
  errors?: unknown[] | null
}

export const readSendVerdict = async ({
  endpoint,
  headers,
  walletId,
  paymentRequest,
  probe,
}: {
  endpoint: string
  /** The request's credentials, as the app's GraphQL client would send them. */
  headers: () => Promise<Record<string, string>>
  walletId: string
  paymentRequest: string
  probe?: SendStatusProbe
}): Promise<SendVerdict> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS)
  try {
    if (!(await serverReportsSendStatus(endpoint, probe))) return "unknown"

    const variables: LnInvoicePaymentSendStatusQueryVariables = {
      input: { walletId, paymentRequest },
    }
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { ...(await headers()), "content-type": "application/json" },
      body: JSON.stringify({
        query: print(LnInvoicePaymentSendStatusDocument),
        variables,
      }),
      signal: controller.signal,
    })
    if (!response.ok) return "unknown"
    const { data, errors } = (await response.json()) as StatusResponse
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
  } finally {
    clearTimeout(timer)
  }
}
