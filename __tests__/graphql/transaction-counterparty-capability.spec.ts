import { ApolloLink, execute, gql, Observable } from "@apollo/client"

import { print } from "graphql"
import {
  createCounterpartyCapabilityLink,
  stripCounterpartyField,
} from "@app/graphql/transaction-counterparty-capability"
import { getFlashCounterpartyUsername } from "@app/types/transactions"

const query = gql`
  query T {
    me {
      id
      flashCounterpartyUsername
    }
  }
`

const run = async (probe: () => Promise<boolean>) => {
  const seen: string[] = []
  const terminal = new ApolloLink((op) => {
    seen.push(print(op.query))
    return Observable.of({ data: {} })
  })
  const link = ApolloLink.from([createCounterpartyCapabilityLink("u", probe), terminal])
  await new Promise<void>((resolve) =>
    execute(link, { query }).subscribe({ complete: resolve }),
  )
  return seen.join("").includes("flashCounterpartyUsername")
}

describe("counterparty capability link", () => {
  it("sends the field only to a server that has it", async () => {
    expect(await run(async () => true)).toBe(true)
  })
  it("drops the field for an older server", async () => {
    expect(await run(async () => false)).toBe(false)
  })
  it("drops the field when the probe fails", async () => {
    expect(await run(async () => Promise.reject(new Error("offline")))).toBe(false)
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
