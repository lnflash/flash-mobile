// eslint-disable-next-line import/no-extraneous-dependencies -- ships with jest; this repo types the ambient `test` as mocha's, so only this import types `.each`
import { test } from "@jest/globals"
import AsyncStorage from "@react-native-async-storage/async-storage"
import type { ApolloClient, NormalizedCacheObject } from "@apollo/client"
import {
  UsdtSendAccountDocument,
  UsdtSendCapabilityDocument,
} from "@app/graphql/generated"
import { resolveUsdtSend } from "@app/screens/usdt-send/usdt-send-access"
import {
  forgetUsdtSendSupport,
  probeUsdtSendField,
  serverSupportsUsdtSend,
} from "@app/screens/usdt-send/server-support"
import {
  approvalStore,
  sendScope,
  setSimulationOptIn,
} from "@app/screens/usdt-send/usdt-send-store"

// The on-device simulation needs a build that carries it (__DEV__ or
// USDT_SEND_SIMULATION=true) and a per-account opt-in.
const mockEnv: { USDT_SEND_SIMULATION?: string } = {}
jest.mock("@env", () => ({
  get USDT_SEND_SIMULATION() {
    return mockEnv.USDT_SEND_SIMULATION
  },
}))

const ENDPOINT = "https://api.test.flashapp.me/graphql"
const TO = "0x52908400098527886E0F7030069857D2E4169EE7"
const ACCOUNT = "acct-1"
const WALLET = "usdt-wallet-1"

type Global = { __DEV__?: boolean; fetch?: unknown }
const g = globalThis as unknown as Global

function fakeClient(capability?: object) {
  const query = jest.fn(async ({ query: doc }: { query: unknown }) => {
    if (doc === UsdtSendAccountDocument)
      return {
        data: {
          me: {
            id: "me",
            defaultAccount: {
              id: ACCOUNT,
              wallets: [
                { id: WALLET, balance: 0, walletCurrency: "USDT", isExternal: false },
              ],
            },
          },
        },
      }
    if (doc === UsdtSendCapabilityDocument)
      return { data: { usdtSendCapability: capability } }
    throw new Error("unexpected query")
  })
  const mutate = jest.fn(async () => {
    throw new Error("the server must not be called")
  })
  return {
    client: { query, mutate } as unknown as ApolloClient<NormalizedCacheObject>,
    query,
    mutate,
  }
}

const deviceScope = sendScope(ENDPOINT, ACCOUNT, WALLET)
let realDev: boolean | undefined
let realFetch: unknown

beforeEach(async () => {
  realDev = g.__DEV__
  realFetch = g.fetch
  mockEnv.USDT_SEND_SIMULATION = undefined
  forgetUsdtSendSupport()
  await AsyncStorage.clear()
})
afterEach(() => {
  g.__DEV__ = realDev
  g.fetch = realFetch
})

describe("the on-device simulation never reaches a server", () => {
  test("opted in on a build that carries it: the whole journey makes no server call", async () => {
    g.__DEV__ = false
    mockEnv.USDT_SEND_SIMULATION = "true"
    const fetchSpy = jest.fn(async () => {
      throw new Error("no network in the device simulation")
    })
    g.fetch = fetchSpy
    await setSimulationOptIn(deviceScope, true)
    const { client, query, mutate } = fakeClient({ mode: "LIVE", simulated: false })
    const probe = jest.fn(async () => true)

    const access = await resolveUsdtSend(client, ENDPOINT, probe)
    if (access.state !== "ready") throw new Error("expected ready")
    expect(access.source).toBe("device")
    expect(access.capability).toMatchObject({ mode: "SIMULATED", simulated: true })
    expect(access.scope).toBe("device." + deviceScope)

    const quote = await access.sender.quote(TO, "10.00")
    expect(quote.simulated).toBe(true)
    const approved = await access.sender.approve(quote)
    expect(approved.kind === "send" && approved.send.simulated).toBe(true)
    await access.sender.resume(quote.id)
    await access.sender.list()

    // Only the account read (to find the scope) touched Apollo.
    expect(query.mock.calls.map(([o]) => o.query)).toEqual([UsdtSendAccountDocument])
    expect(mutate).not.toHaveBeenCalled()
    expect(probe).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()

    // Its approvals live apart from the server's list for the same account.
    expect(await approvalStore("device." + deviceScope).list()).toHaveLength(1)
    expect(
      await approvalStore("server." + sendScope(ENDPOINT, ACCOUNT, WALLET)).list(),
    ).toHaveLength(0)
  })

  test.each(["SIMULATED", "LIVE"])(
    "a flagless release ignores a saved opt-in and never asks a %s server",
    async (mode) => {
      g.__DEV__ = false
      await setSimulationOptIn(deviceScope, true)
      const { client, query, mutate } = fakeClient({
        mode,
        simulated: mode === "SIMULATED",
        walletId: WALLET,
      })
      const probe = jest.fn(async () => true)
      expect(await resolveUsdtSend(client, ENDPOINT, probe)).toEqual({
        state: "unavailable",
        signedIn: true,
      })
      expect(query).not.toHaveBeenCalled()
      expect(probe).not.toHaveBeenCalled()
      expect(mutate).not.toHaveBeenCalled()
    },
  )

  test.each([
    { mode: "SIMULATED", simulated: false },
    { mode: "SIMULATED" },
    { mode: "LIVE", simulated: true },
    { mode: "UNKNOWN", simulated: true },
  ])("a preview refuses an inconsistent server capability %o", async (capability) => {
    g.__DEV__ = false
    mockEnv.USDT_SEND_SIMULATION = "true"
    const { client, mutate } = fakeClient({ ...capability, walletId: WALLET })
    expect((await resolveUsdtSend(client, ENDPOINT, async () => true)).state).toBe(
      "unavailable",
    )
    expect(mutate).not.toHaveBeenCalled()
  })

  test("not opted in: the server path is used, and only if the server has the field", async () => {
    g.__DEV__ = false
    mockEnv.USDT_SEND_SIMULATION = "true"
    const none = fakeClient()
    expect(await resolveUsdtSend(none.client, ENDPOINT, async () => false)).toEqual({
      state: "unavailable",
      signedIn: true,
    })
    // Today's server: the capability query is never sent, so no 400, no retry, no toast.
    expect(none.query.mock.calls.map(([o]) => o.query)).toEqual([UsdtSendAccountDocument])

    forgetUsdtSendSupport()
    const server = fakeClient({
      mode: "SIMULATED",
      simulated: true,
      walletId: WALLET,
      minAmount: "1.00",
      maxAmount: "1000.00",
      simulatedBalance: "500.00",
      unavailableReason: null,
    })
    const access = await resolveUsdtSend(server.client, ENDPOINT, async () => true)
    if (access.state !== "ready") throw new Error("expected ready")
    expect(access.source).toBe("server")
    expect(access.scope).toBe("server." + sendScope(ENDPOINT, ACCOUNT, WALLET))

    // A server that says LIVE is refused by this build: live sends stay off.
    forgetUsdtSendSupport()
    const live = fakeClient({
      mode: "LIVE",
      simulated: false,
      walletId: WALLET,
      minAmount: "1.00",
      maxAmount: null,
      simulatedBalance: null,
      unavailableReason: null,
    })
    expect(await resolveUsdtSend(live.client, ENDPOINT, async () => true)).toEqual({
      state: "unavailable",
      signedIn: true,
    })
    expect(live.mutate).not.toHaveBeenCalled()

    forgetUsdtSendSupport()
    const off = fakeClient({ mode: "UNAVAILABLE", simulated: false, walletId: null })
    expect((await resolveUsdtSend(off.client, ENDPOINT, async () => true)).state).toBe(
      "unavailable",
    )
  })
})

describe("server support probe", () => {
  const respond = (body: unknown, ok = true) =>
    jest.fn(async () => ({ ok, json: async () => body }))

  test("reads the schema without credentials and answers only a clear yes", async () => {
    const yes = respond({
      data: { __type: { fields: [{ name: "usdtSendCapability" }] } },
    })
    g.fetch = yes
    expect(await probeUsdtSendField(ENDPOINT)).toBe(true)
    const [, init] = yes.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.headers).toEqual({ "content-type": "application/json" })

    g.fetch = respond({ data: { __type: { fields: [{ name: "me" }] } } })
    expect(await probeUsdtSendField(ENDPOINT)).toBe(false)
    g.fetch = respond({ errors: [{ message: "introspection disabled" }] }, false)
    expect(await probeUsdtSendField(ENDPOINT)).toBeUndefined()
    g.fetch = jest.fn(async () => {
      throw new Error("offline")
    })
    expect(await probeUsdtSendField(ENDPOINT)).toBeUndefined()
  })

  test("keeps the schema's answer, asks again after an unclear one", async () => {
    const no = jest.fn(async () => false)
    expect(await serverSupportsUsdtSend(ENDPOINT, no)).toBe(false)
    expect(await serverSupportsUsdtSend(ENDPOINT, no)).toBe(false)
    expect(no).toHaveBeenCalledTimes(1)
    forgetUsdtSendSupport()
    const unclear = jest.fn(async () => undefined)
    expect(await serverSupportsUsdtSend(ENDPOINT, unclear)).toBe(false)
    expect(await serverSupportsUsdtSend(ENDPOINT, unclear)).toBe(false)
    expect(unclear).toHaveBeenCalledTimes(2)
  })
})
