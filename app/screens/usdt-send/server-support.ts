// Does this server's schema carry USDT Send? Today's production server does
// not, and a server that does not know a field rejects the whole query with
// HTTP 400. Through Apollo that 400 is a network error: the retry link sends
// it five times and the global error handler shows a toast. USD Activity and
// every Ethereum address typed into Send ask for the capability, so ordinary
// users would see that toast. The probe goes around Apollo with a plain
// introspection read and no credentials. Anything but a clear "yes" (older
// server, introspection off, timeout) means the server path stays closed.

const PROBE_QUERY = 'query UsdtSendProbe { __type(name: "Query") { fields { name } } }'
const PROBE_TIMEOUT_MS = 4000
export const USDT_SEND_FIELD = "usdtSendCapability"

/** true or false is the schema's answer; undefined means the probe could not tell. */
export type SendSupportProbe = (uri: string) => Promise<boolean | undefined>

export const probeUsdtSendField: SendSupportProbe = async (uri) => {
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
    return fields.some((f) => f?.name === USDT_SEND_FIELD)
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

// The schema's answer is kept per endpoint for this app run. A probe that
// could not tell is not kept, so a later screen asks again; until then the
// answer is "no".
const known = new Map<string, Promise<boolean | undefined>>()
export async function serverSupportsUsdtSend(
  uri: string,
  probe: SendSupportProbe = probeUsdtSendField,
): Promise<boolean> {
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
export const forgetUsdtSendSupport = () => known.clear()
