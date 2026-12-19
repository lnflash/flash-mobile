import { print } from "graphql"

import { LnInvoicePaymentSendStatusDocument } from "@app/graphql/generated"

import {
  SEND_STATUS_FIELD,
  SEND_STATUS_NO_ANSWER_TTL_MS,
  forgetSendStatusSupport,
  probeSendStatusField,
  readSendVerdict,
  serverReportsSendStatus,
} from "../send-verdict"

const ENDPOINT = "https://api.test/graphql"

const realFetch = global.fetch
afterEach(() => {
  global.fetch = realFetch
})

const install = (fetchMock: jest.Mock) => {
  global.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

const answering = (status: string | null, extra: Record<string, unknown> = {}) =>
  jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      data: { lnInvoicePaymentSendStatus: { errors: [], status } },
      ...extra,
    }),
  })

const headers = async () => ({ authorization: "Bearer app-token" })

const read = (fetchMock: jest.Mock, probe = jest.fn().mockResolvedValue(true)) => {
  install(fetchMock)
  return readSendVerdict({
    endpoint: ENDPOINT,
    headers,
    walletId: "usd-wallet-id",
    paymentRequest: "lnbc1invoice",
    probe,
  })
}

beforeEach(() => forgetSendStatusSupport())

describe("readSendVerdict", () => {
  const statuses: [string | null, string][] = [
    ["SUCCESS", "success"],
    ["FAILURE", "failed"],
    ["PENDING", "pending"],
    ["ALREADY_PAID", "unknown"],
    [null, "unknown"],
  ]
  statuses.forEach(([status, expected]) => {
    it(`maps a ${status} status to ${expected}`, async () => {
      await expect(read(answering(status))).resolves.toBe(expected)
    })
  })

  it("asks the app's endpoint for the wallet and invoice, with the app's credentials", async () => {
    const fetchMock = answering("PENDING")
    await read(fetchMock)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [uri, init] = fetchMock.mock.calls[0]
    expect(uri).toBe(ENDPOINT)
    expect(init.method).toBe("POST")
    expect(init.headers).toEqual({
      "authorization": "Bearer app-token",
      "content-type": "application/json",
    })
    const body = JSON.parse(init.body)
    expect(body.query).toBe(print(LnInvoicePaymentSendStatusDocument))
    expect(body.variables).toEqual({
      input: { walletId: "usd-wallet-id", paymentRequest: "lnbc1invoice" },
    })
  })

  const closed: [string, boolean | undefined][] = [
    ["the server does not have the lookup", false],
    ["the schema could not be read", undefined],
  ]
  closed.forEach(([why, probed]) => {
    it(`is unknown and sends no query when ${why}`, async () => {
      const fetchMock = answering("FAILURE")
      await expect(read(fetchMock, jest.fn().mockResolvedValue(probed))).resolves.toBe(
        "unknown",
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  it("is unknown, never failed, when the answer carries an error", async () => {
    await expect(
      read(answering("FAILURE", { errors: [{ message: "IBEX is down" }] })),
    ).resolves.toBe("unknown")
    const payloadError = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          lnInvoicePaymentSendStatus: { errors: [{ message: "x" }], status: "FAILURE" },
        },
      }),
    })
    await expect(read(payloadError)).resolves.toBe("unknown")
  })

  it("is unknown for a refused request, whatever its body says", async () => {
    const refused = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        data: { lnInvoicePaymentSendStatus: { errors: [], status: "FAILURE" } },
      }),
    })
    await expect(read(refused)).resolves.toBe("unknown")
  })

  it("is unknown when the request or the probe throws, or nothing comes back", async () => {
    await expect(read(jest.fn().mockRejectedValue(new Error("offline")))).resolves.toBe(
      "unknown",
    )
    await expect(
      read(jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) })),
    ).resolves.toBe("unknown")
    forgetSendStatusSupport()
    await expect(
      read(answering("FAILURE"), jest.fn().mockRejectedValue(new Error("boom"))),
    ).resolves.toBe("unknown")
  })
})

describe("serverReportsSendStatus", () => {
  it("keeps a clear answer per endpoint", async () => {
    const probe = jest.fn().mockResolvedValue(true)
    await expect(serverReportsSendStatus(ENDPOINT, probe)).resolves.toBe(true)
    await expect(serverReportsSendStatus(ENDPOINT, probe)).resolves.toBe(true)
    expect(probe).toHaveBeenCalledTimes(1)

    const other = jest.fn().mockResolvedValue(false)
    await expect(serverReportsSendStatus("https://other/graphql", other)).resolves.toBe(
      false,
    )
    await serverReportsSendStatus("https://other/graphql", other)
    expect(other).toHaveBeenCalledTimes(1)
  })

  it("believes a no only briefly, and a yes for the app run", async () => {
    let clock = 1_000
    const now = () => clock
    const probe = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    await expect(serverReportsSendStatus(ENDPOINT, probe, now)).resolves.toBe(false)
    clock += SEND_STATUS_NO_ANSWER_TTL_MS - 1
    await expect(serverReportsSendStatus(ENDPOINT, probe, now)).resolves.toBe(false)
    expect(probe).toHaveBeenCalledTimes(1)

    clock += 1
    await expect(serverReportsSendStatus(ENDPOINT, probe, now)).resolves.toBe(true)
    expect(probe).toHaveBeenCalledTimes(2)

    clock += 10 * SEND_STATUS_NO_ANSWER_TTL_MS
    await expect(serverReportsSendStatus(ENDPOINT, probe, now)).resolves.toBe(true)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it("asks again after a probe that could not tell", async () => {
    const probe = jest.fn().mockResolvedValueOnce(undefined).mockResolvedValue(true)
    await expect(serverReportsSendStatus(ENDPOINT, probe)).resolves.toBe(false)
    await expect(serverReportsSendStatus(ENDPOINT, probe)).resolves.toBe(true)
    expect(probe).toHaveBeenCalledTimes(2)
  })
})

describe("probeSendStatusField", () => {
  const fetching = (response: unknown) => {
    const fetchMock = jest.fn().mockResolvedValue(response)
    global.fetch = fetchMock as unknown as typeof fetch
    return fetchMock
  }
  const schemaWith = (...names: string[]) => ({
    ok: true,
    json: async () => ({
      data: { __type: { fields: names.map((name) => ({ name })) } },
    }),
  })

  it("is true when the Query type has the field, and sends no credentials", async () => {
    const fetchMock = fetching(schemaWith("me", SEND_STATUS_FIELD))
    await expect(probeSendStatusField(ENDPOINT)).resolves.toBe(true)
    const [uri, init] = fetchMock.mock.calls[0]
    expect(uri).toBe(ENDPOINT)
    expect(Object.keys(init.headers)).toEqual(["content-type"])
  })

  it("is false when the Query type lacks the field", async () => {
    fetching(schemaWith("me", "globals"))
    await expect(probeSendStatusField(ENDPOINT)).resolves.toBe(false)
  })

  it("cannot tell from a refusal, an unreadable body or a thrown request", async () => {
    fetching({ ok: false })
    await expect(probeSendStatusField(ENDPOINT)).resolves.toBeUndefined()
    fetching({ ok: true, json: async () => ({ data: { __type: null } }) })
    await expect(probeSendStatusField(ENDPOINT)).resolves.toBeUndefined()
    global.fetch = jest.fn().mockRejectedValue(new Error("offline")) as never
    await expect(probeSendStatusField(ENDPOINT)).resolves.toBeUndefined()
  })
})
