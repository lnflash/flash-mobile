import { ApolloLink, execute, gql, Observable } from "@apollo/client"

import { print } from "graphql"
import {
  createCounterpartyCapabilityLink,
  stripCounterpartyField,
} from "@app/graphql/transaction-counterparty-capability"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { getFlashCounterpartyUsername } from "@app/types/transactions"

const query = gql`
  query T {
    me {
      id
      flashCounterpartyUsername
    }
  }
`

const request = async (capability: ApolloLink) => {
  const seen: string[] = []
  const terminal = new ApolloLink((op) => {
    seen.push(print(op.query))
    return Observable.of({ data: {} })
  })
  const link = ApolloLink.from([capability, terminal])
  await new Promise<void>((resolve, reject) => {
    execute(link, { query }).subscribe({ complete: resolve, error: reject })
  })
  return seen.join("").includes("flashCounterpartyUsername")
}

const run = (probe: () => Promise<boolean>) =>
  request(createCounterpartyCapabilityLink("u", probe))

const flush = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

describe("counterparty capability link", () => {
  beforeEach(() => AsyncStorage.clear())

  it("remembers a yes, so the next launch does not wait for the probe", async () => {
    expect(await run(async () => true)).toBe(true)
    const neverAnswers = () => new Promise<boolean>(() => {})
    expect(await run(neverAnswers)).toBe(true)
  })
  it("asks again behind a remembered yes, and forgets it when the field is gone", async () => {
    await run(async () => true)
    const probe = jest.fn().mockResolvedValue(false)
    const link = createCounterpartyCapabilityLink("u", probe)
    expect(await request(link)).toBe(true)
    await flush()
    expect(probe).toHaveBeenCalledTimes(1)
    expect(await request(link)).toBe(false)
    expect(await run(async () => Promise.reject(new Error("offline")))).toBe(false)
  })
  it("keeps a remembered yes through an offline launch", async () => {
    await run(async () => true)
    const offline = async () => Promise.reject(new Error("offline"))
    expect(await run(offline)).toBe(true)
    await flush()
    expect(await run(offline)).toBe(true)
  })
  const refusal = {
    errors: [{ message: 'Cannot query field "flashCounterpartyUsername"' }],
  }
  const resendsWithoutTheField = async (refuse: () => Observable<object>) => {
    await run(async () => true)
    const sent: boolean[] = []
    const server = new ApolloLink((op) => {
      const withField = print(op.query).includes("flashCounterpartyUsername")
      sent.push(withField)
      return withField ? refuse() : Observable.of({ data: { me: { id: "1" } } })
    })
    const offline = async () => Promise.reject(new Error("offline"))
    const capability = createCounterpartyCapabilityLink("u", offline)
    const results: unknown[] = []
    await new Promise<void>((resolve, reject) => {
      execute(ApolloLink.from([capability, server]), { query }).subscribe({
        next: (result) => results.push(result),
        complete: resolve,
        error: reject,
      })
    })
    expect(sent).toEqual([true, false])
    expect(results).toEqual([{ data: { me: { id: "1" } } }])
    // Forgotten: the next offline launch leaves the field out.
    expect(await run(offline)).toBe(false)
  }
  it("sends again without the field when the server refuses it", () =>
    resendsWithoutTheField(() => Observable.of(refusal)))
  it("sends again without the field when the refusal is an HTTP error", () =>
    resendsWithoutTheField(
      () =>
        new Observable((observer) =>
          observer.error(Object.assign(new Error("400"), { result: refusal })),
        ),
    ))
  it("remembers per server", async () => {
    await run(async () => true)
    const other = createCounterpartyCapabilityLink("other", async () => false)
    expect(await request(other)).toBe(false)
  })
  it("sends the field only to a server that has it", async () => {
    expect(await run(async () => true)).toBe(true)
  })
  it("drops the field for an older server", async () => {
    expect(await run(async () => false)).toBe(false)
  })
  it("drops the field when the probe fails", async () => {
    expect(await run(async () => Promise.reject(new Error("offline")))).toBe(false)
  })
  it("rechecks after reconnecting and shares the probe between history requests", async () => {
    const probe = jest
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(true)
    const clock = jest.spyOn(Date, "now").mockReturnValue(1000)
    try {
      const link = createCounterpartyCapabilityLink("u", probe)
      expect(await Promise.all([request(link), request(link)])).toEqual([false, false])
      expect(probe).toHaveBeenCalledTimes(1)
      clock.mockReturnValue(61_000)
      expect(await Promise.all([request(link), request(link)])).toEqual([true, true])
      expect(probe).toHaveBeenCalledTimes(2)
    } finally {
      clock.mockRestore()
    }
  })
  it("strips only that field", () => {
    const out = print(stripCounterpartyField(query))
    expect(out).toContain("id")
    expect(out).not.toContain("flashCounterpartyUsername")
  })
})

describe("getFlashCounterpartyUsername", () => {
  const ln = {
    settlementVia: { __typename: "SettlementViaLn", paymentSecret: null },
    initiationVia: { __typename: "InitiationViaLn", paymentHash: "h" },
  } as never
  it("reads the field on a Lightning row and tolerates a leading @", () => {
    expect(
      getFlashCounterpartyUsername({
        ...(ln as object),
        flashCounterpartyUsername: "@bola",
      } as never),
    ).toBe("bola")
  })
  it("keeps the intra-ledger fallback on an old server", () => {
    expect(
      getFlashCounterpartyUsername({
        settlementVia: {
          __typename: "SettlementViaIntraLedger",
          counterPartyUsername: "ada",
        },
        initiationVia: { __typename: "InitiationViaLn", paymentHash: "h" },
      } as never),
    ).toBe("ada")
  })
  it("rejects non-handle values", () => {
    for (const v of ["", " ", "a b", "x@y.z", 7, {}, null])
      expect(
        getFlashCounterpartyUsername({
          ...(ln as object),
          flashCounterpartyUsername: v,
        } as never),
      ).toBeUndefined()
  })
})
