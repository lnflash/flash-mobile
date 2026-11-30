import { useEffect, useState } from "react"
import {
  gql,
  useApolloClient,
  type ApolloClient,
  type NormalizedCacheObject,
} from "@apollo/client"
import { UsdtSendAccountDocument } from "@app/graphql/generated"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAppConfig } from "@app/hooks/use-app-config"
import { graphqlSendTransport } from "./graphql-transport"
import { localSimulation, simulationInThisBuild } from "./local-simulation"
import { serverSupportsUsdtSend, type SendSupportProbe } from "./server-support"
import {
  approvalStore,
  secureJson,
  sendScope,
  simulationOptedIn,
} from "./usdt-send-store"
import {
  makeSender,
  uuidV4,
  type Capability,
  type Sender,
  type SendTransport,
} from "./usdt-send-engine"
import type { SimState } from "./local-simulation"

gql`
  query usdtSendAccount {
    me {
      id
      defaultAccount {
        id
        wallets {
          id
          balance
          walletCurrency
          isExternal
        }
      }
    }
  }
`

/**
 * Production gate. IBEX has not shown that it binds the total debit or
 * recovers a transfer whose answer was lost (send-contract.md §6), so this
 * app refuses a server's LIVE capability. Turning it on is a production
 * decision for the owner, made in code review, not by a server flag.
 */
export const LIVE_SENDS_ENABLED = false

/** Where a send goes: the server's contract, or the simulator on this phone. */
export type SendSource = "server" | "device"

export type SendAccess =
  | { state: "checking" }
  | { state: "unavailable"; signedIn: boolean }
  | {
      state: "ready"
      sender: Sender
      capability: Capability
      source: SendSource
      scope: string
    }

/** A v4 UUID from the platform CSPRNG (react-native-get-random-values, index.js). */
export const newIdempotencyKey = async () => {
  const random = globalThis.crypto?.getRandomValues
  if (typeof random !== "function") throw new Error("No secure random source")
  const bytes = new Uint8Array(16)
  random.call(globalThis.crypto, bytes)
  return uuidV4(Array.from(bytes))
}

/** The signed-in account's scope for the on-device simulation switch. */
export async function accountScope(
  client: ApolloClient<NormalizedCacheObject>,
  endpoint: string,
) {
  const { data } = await client.query({
    query: UsdtSendAccountDocument,
    fetchPolicy: "no-cache",
  })
  const account = data?.me?.defaultAccount
  const wallet = getCashWallet(account?.wallets)
  if (!data?.me?.id || !account || !wallet) return undefined
  return { scope: sendScope(endpoint, account.id, wallet.id), wallet: wallet.id, account }
}

/**
 * Decide, for the signed-in account, whether Send can reach USDT on Ethereum.
 * The on-device simulation wins when this build carries it and this account
 * opted in, so a simulating tester can never reach a LIVE server path by
 * accident: no GraphQL transport is even made. Otherwise the server's
 * capability decides, asked only of a server whose schema has the field; any
 * doubt is "unavailable".
 *
 * Approvals are stored per source. The device simulation and the server keep
 * separate approval lists, so a simulated quote can never be re-submitted to
 * a server, and a server approval is never resumed by the simulator.
 */
export async function resolveUsdtSend(
  client: ApolloClient<NormalizedCacheObject>,
  endpoint: string,
  probe?: SendSupportProbe,
): Promise<SendAccess> {
  const me = await accountScope(client, endpoint)
  if (!me) return { state: "unavailable", signedIn: true }
  let transport: SendTransport
  let source: SendSource
  if (simulationInThisBuild() && (await simulationOptedIn(me.scope))) {
    transport = localSimulation(me.wallet, secureJson<SimState>("simulator." + me.scope))
    source = "device"
  } else {
    if (!(await serverSupportsUsdtSend(endpoint, probe)))
      return { state: "unavailable", signedIn: true }
    transport = graphqlSendTransport(client)
    source = "server"
  }
  const capability = await transport.capability().catch(() => undefined)
  if (!capability || capability.mode === "UNAVAILABLE" || !capability.walletId)
    return { state: "unavailable", signedIn: true }
  // Live sends stay off in this app until a separate production decision,
  // whatever a server says: only simulated sends can be approved.
  if (capability.mode === "LIVE" && !LIVE_SENDS_ENABLED)
    return { state: "unavailable", signedIn: true }
  // The device simulation only ever answers SIMULATED; anything else is a bug.
  if (source === "device" && (capability.mode !== "SIMULATED" || !capability.simulated))
    return { state: "unavailable", signedIn: true }
  const scope =
    source === "device"
      ? "device." + me.scope
      : "server." + sendScope(endpoint, me.account.id, capability.walletId)
  const sender = makeSender({
    scope,
    capability,
    store: approvalStore(scope),
    transport,
    newKey: newIdempotencyKey,
  })
  return { state: "ready", sender, capability, source, scope }
}

export function useUsdtSend(attempt = 0): SendAccess {
  const authed = useIsAuthed()
  const { appConfig } = useAppConfig()
  const endpoint = appConfig.galoyInstance.graphqlUri
  const client = useApolloClient() as ApolloClient<NormalizedCacheObject>
  const [access, setAccess] = useState<SendAccess>({ state: "checking" })
  useEffect(() => {
    if (!authed) {
      setAccess({ state: "unavailable", signedIn: false })
      return undefined
    }
    let current = true
    setAccess({ state: "checking" })
    resolveUsdtSend(client, endpoint)
      .then((next) => current && setAccess(next))
      .catch(() => current && setAccess({ state: "unavailable", signedIn: true }))
    return () => {
      current = false
    }
  }, [authed, client, endpoint, attempt])
  return access
}
