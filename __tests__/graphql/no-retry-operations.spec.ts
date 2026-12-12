import fs from "fs"
import path from "path"

import { OperationDefinitionNode } from "graphql"

import { noRetryOperations } from "@app/graphql/no-retry-operations"
import * as generated from "@app/graphql/generated"
import type { DocumentNode } from "@apollo/client"

const {
  FygaroCheckoutCreateDocument,
  IntraLedgerPaymentSendDocument,
  LnInvoicePaymentSendDocument,
  OnChainPaymentSendDocument,
} = generated

// The name the RetryLink actually compares against is the one baked into the
// operation definition, not a string typed into a list by hand. Reading it
// from the generated document is what makes a rename fail here instead of
// silently re-enabling retries on a mutation that moves money.
const operationName = (doc: DocumentNode): string => {
  const definition = doc.definitions.find(
    (d): d is OperationDefinitionNode => d.kind === "OperationDefinition",
  )
  if (!definition?.name?.value) throw new Error("document has no named operation")
  return definition.name.value
}

describe("noRetryOperations", () => {
  it("never replays a checkout request, which MINTS an allowance reservation", () => {
    // `fygaroCheckoutCreate` is not a read. Each call reserves the amount
    // against the customer's own daily allowance, and the backend subtracts
    // holds from `remaining` the moment they exist — so a replay costs the
    // customer their limit even though nothing was charged.
    //
    // The retry link fires on ANY link error that is not a 401, including the
    // ones where the resolver committed and only the RESPONSE was lost (a
    // gateway 502, a dropped socket). Five attempts at ~300ms exponential
    // backoff all land inside CardPayment's 10s deadline, so one Continue tap
    // for $60 against a $125 allowance can end up holding $180: the customer
    // pays nothing, is told "Nothing has been charged — try again", and is
    // then locked out of card top-ups until the duplicate holds lapse.
    expect(noRetryOperations).toContain(operationName(FygaroCheckoutCreateDocument))
  })

  it("still covers every payment-send mutation it was written for", () => {
    // The list is only as good as the names in it; a rename upstream would
    // quietly re-arm the retry for these too.
    ;[
      IntraLedgerPaymentSendDocument,
      LnInvoicePaymentSendDocument,
      OnChainPaymentSendDocument,
    ].forEach((doc) => expect(noRetryOperations).toContain(operationName(doc)))
  })

  describe("card", () => {
    // Every VisaCard* operation in the generated documents, by kind. Deriving
    // them (rather than typing a second list) means a card mutation added to
    // use-visa-card.ts fails here until it is also on the no-retry list.
    const cardOperations = Object.entries(generated)
      .filter(([key]) => key.startsWith("VisaCard") && key.endsWith("Document"))
      .map(([, doc]) => {
        const definition = (doc as DocumentNode).definitions.find(
          (d): d is OperationDefinitionNode => d.kind === "OperationDefinition",
        )
        if (!definition?.name?.value) throw new Error("document has no named operation")
        return { name: definition.name.value, kind: definition.operation }
      })
    const cardMutations = cardOperations
      .filter((op) => op.kind === "mutation")
      .map((op) => op.name)
    const cardQueries = cardOperations
      .filter((op) => op.kind === "query")
      .map((op) => op.name)

    it("never replays a card mutation, which carries no idempotency key", () => {
      // A lost reply on VisaCardTestAddMoney or VisaCardTestPurchase would
      // otherwise add the money twice or buy two coffees from one tap.
      expect(cardMutations.length).toBeGreaterThanOrEqual(7)
      cardMutations.forEach((name) => expect(noRetryOperations).toContain(name))
    })

    it("derives the same mutations the hook file declares", () => {
      // Guards against a stale generated.ts: the hook source is the truth.
      const source = fs.readFileSync(
        path.join(__dirname, "../../app/hooks/use-visa-card.ts"),
        "utf8",
      )
      const declared = Array.from(source.matchAll(/^\s*mutation\s+(\w+)/gm), (m) => m[1])
      expect(declared.length).toBeGreaterThanOrEqual(7)
      expect([...cardMutations].sort()).toEqual([...declared].sort())
    })

    it("keeps the card queries retryable", () => {
      expect(cardQueries).toEqual(
        expect.arrayContaining(["VisaCardState", "VisaCardGlobals"]),
      )
      cardQueries.forEach((name) => expect(noRetryOperations).not.toContain(name))
    })
  })

  it("has no duplicate entries", () => {
    expect(new Set(noRetryOperations).size).toBe(noRetryOperations.length)
  })
})
