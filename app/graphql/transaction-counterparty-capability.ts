import { ApolloLink, Observable } from "@apollo/client"
import { visit, type DocumentNode } from "graphql"
import { loadString, remove, saveString } from "@app/utils/storage"

// `Transaction.flashCounterpartyUsername` is optional metadata that only newer
// servers implement. A server that does not know a field rejects the whole
// query, which would blank Home, Activity and the receipt. So the field is
// sent only to a server whose schema is known to carry it; every other case
// (older server, introspection off, probe failed or slow) drops the selection
// and the app keeps the intra-ledger fallback.
//
// Asking costs a round trip in front of Home's first request, so a yes is
// remembered per server. The next launch sends the field at once and asks
// again in the background, which forgets the yes if the server went back to a
// version without the field. A query that server rejects in the meantime is
// sent again without it.

export const FLASH_COUNTERPARTY_FIELD = "flashCounterpartyUsername"

const PROBE_QUERY =
  'query FlashCounterpartyProbe { __type(name: "Transaction") { fields { name } } }'
const PROBE_TIMEOUT_MS = 4000
const PROBE_RETRY_MS = 60_000

// A server that does not know the field answers with errors that name it, and
// no data: with a 200, or as the body of an HTTP error.
const refusesField = (answer?: {
  data?: unknown
  errors?: readonly { message?: string }[]
}): boolean =>
  !answer?.data &&
  Boolean(answer?.errors?.some((e) => e.message?.includes(FLASH_COUNTERPARTY_FIELD)))

type Probe = (uri: string) => Promise<boolean>

const storageKey = (uri: string) => `counterpartyField:${uri}`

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

  const ask = async () => {
    const answer = await probe(uri)
    if (answer) await saveString(storageKey(uri), "1")
    else await remove(storageKey(uri))
    return answer
  }

  const refreshInBackground = () => {
    ask().then(
      (answer) => {
        supported = Promise.resolve(answer)
      },
      // Offline or slow: keep the remembered answer, the next launch asks again.
      () => undefined,
    )
  }

  const find = async () => {
    if ((await loadString(storageKey(uri))) === "1") {
      refreshInBackground()
      return true
    }
    return ask()
  }

  const isSupported = () => {
    if (!supported || Date.now() >= retryAt) {
      retryAt = Infinity
      supported = find().catch(() => {
        // An offline launch does not establish which fields the server supports.
        retryAt = Date.now() + PROBE_RETRY_MS
        return false
      })
    }
    return supported
  }

  const forget = () => {
    supported = Promise.resolve(false)
    remove(storageKey(uri))
  }

  return new ApolloLink((operation, forward) => {
    if (!hasCounterpartyField(operation.query)) return forward(operation)
    return new Observable((observer) => {
      let inner: { unsubscribe: () => void } | undefined
      let closed = false

      const send = (withField: boolean) => {
        if (!withField) operation.query = stripCounterpartyField(operation.query)
        let refused = false
        const sendWithout = () => {
          refused = true
          forget()
          send(false)
        }
        const subscription = forward(operation).subscribe({
          next: (result) => {
            if (refused) return
            if (withField && refusesField(result)) sendWithout()
            else observer.next(result)
          },
          error: (error) => {
            if (refused) return
            if (withField && refusesField(error?.result)) sendWithout()
            else observer.error(error)
          },
          complete: () => {
            if (!refused) observer.complete()
          },
        })
        // Refused while subscribing: `inner` is already the second request.
        if (!refused) inner = subscription
      }

      isSupported()
        .then((ok) => {
          if (!closed) send(ok)
        })
        .catch((error) => observer.error(error))
      return () => {
        closed = true
        inner?.unsubscribe()
      }
    })
  })
}
