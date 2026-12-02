import { ApolloLink, Observable } from "@apollo/client"
import { visit, type DocumentNode } from "graphql"

// `Transaction.flashCounterpartyUsername` is optional metadata that only newer
// servers implement. A server that does not know a field rejects the whole
// query, which would blank Home, Activity and the receipt. So the field is
// sent only to a server whose schema is known to carry it; every other case
// (older server, introspection off, probe failed or slow) drops the selection
// and the app keeps the intra-ledger fallback.

export const FLASH_COUNTERPARTY_FIELD = "flashCounterpartyUsername"

const PROBE_QUERY =
  'query FlashCounterpartyProbe { __type(name: "Transaction") { fields { name } } }'
const PROBE_TIMEOUT_MS = 4000
const PROBE_RETRY_MS = 60_000

type Probe = (uri: string) => Promise<boolean>

export const probeCounterpartyField: Probe = async (uri) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(uri, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: PROBE_QUERY }),
      signal: controller.signal,
    })
    if (!response.ok) throw new Error("Counterparty lookup unavailable")
    const body = (await response.json()) as {
      data?: { __type?: { fields?: { name?: unknown }[] | null } | null }
    }
    const fields = body?.data?.__type?.fields
    return (
      Array.isArray(fields) && fields.some((f) => f?.name === FLASH_COUNTERPARTY_FIELD)
    )
  } finally {
    clearTimeout(timer)
  }
}

export const stripCounterpartyField = (document: DocumentNode): DocumentNode =>
  visit(document, {
    Field: (node) => (node.name.value === FLASH_COUNTERPARTY_FIELD ? null : undefined),
  })

export const hasCounterpartyField = (document: DocumentNode): boolean => {
  let found = false
  visit(document, {
    Field: (node) => {
      if (node.name.value === FLASH_COUNTERPARTY_FIELD) found = true
    },
  })
  return found
}

export const createCounterpartyCapabilityLink = (
  uri: string,
  probe: Probe = probeCounterpartyField,
) => {
  let supported: Promise<boolean> | undefined
  let retryAt = Infinity
  const isSupported = () => {
    if (!supported || Date.now() >= retryAt) {
      retryAt = Infinity
      supported = probe(uri).catch(() => {
        // An offline launch does not establish which fields the server supports.
        retryAt = Date.now() + PROBE_RETRY_MS
        return false
      })
    }
    return supported
  }

  return new ApolloLink((operation, forward) => {
    if (!hasCounterpartyField(operation.query)) return forward(operation)
    return new Observable((observer) => {
      let inner: { unsubscribe: () => void } | undefined
      let closed = false
      isSupported()
        .then((ok) => {
          if (closed) return
          if (!ok) operation.query = stripCounterpartyField(operation.query)
          inner = forward(operation).subscribe(observer)
        })
        .catch((error) => observer.error(error))
      return () => {
        closed = true
        inner?.unsubscribe()
      }
    })
  })
}
