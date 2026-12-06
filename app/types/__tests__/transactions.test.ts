import type {
  Payment,
  PaymentMethod,
  PaymentStatus,
  PaymentType,
} from "@breeztech/breez-sdk-spark-react-native"

import {
  BreezTransaction,
  IbexTransaction,
  getTransactionStatus,
  getTransactionRoute,
  isReceiveTransaction,
} from "../transactions"
import { OnChainNetwork } from "@app/graphql/generated"
import { routeNames } from "@app/components/style-guide/transaction-badge"

// Deliberately built from the raw numeric values the SDK actually hands back —
// `PaymentType`/`PaymentStatus` are numeric enums (Send = 0/Receive = 1,
// Completed = 0/Pending = 1/Failed = 2). Importing the enums here instead would
// make these tests agree with whatever `__mocks__/@breeztech/...` invented,
// which is exactly how a string-valued mock let `paymentType === Receive`
// evaluate false and still pass green.
const breezPayment = (payment: Partial<Payment>): BreezTransaction => ({
  source: "breez",
  displayAmount: "J$0.00",
  displayFee: "J$0.00",
  payment: {
    id: "payment-id",
    paymentType: 1 as PaymentType,
    status: 0 as PaymentStatus,
    amount: BigInt(8453),
    fees: BigInt(0),
    timestamp: BigInt(1755000000),
    method: 0 as PaymentMethod,
    details: undefined,
    conversionDetails: undefined,
    ...payment,
  },
})

const ibexTransaction = (
  transaction: Partial<IbexTransaction["transaction"]>,
): IbexTransaction =>
  ({
    source: "ibex",
    transaction: {
      id: "ibex-id",
      direction: "RECEIVE",
      status: "SUCCESS",
      createdAt: 1755000000,
      settlementAmount: 8453,
      memo: null,
      ...transaction,
    },
  } as IbexTransaction)

describe("isReceiveTransaction", () => {
  it("reads a Breez receive from the numeric paymentType the SDK emits", () => {
    expect(isReceiveTransaction(breezPayment({ paymentType: 1 as PaymentType }))).toBe(
      true,
    )
  })

  it("reads a Breez send from the numeric paymentType the SDK emits", () => {
    expect(isReceiveTransaction(breezPayment({ paymentType: 0 as PaymentType }))).toBe(
      false,
    )
  })

  it("falls back to the Ibex direction field", () => {
    expect(isReceiveTransaction(ibexTransaction({ direction: "RECEIVE" }))).toBe(true)
    expect(isReceiveTransaction(ibexTransaction({ direction: "SEND" }))).toBe(false)
  })
})

describe("getTransactionStatus", () => {
  it("maps the numeric Breez statuses the SDK emits", () => {
    expect(getTransactionStatus(breezPayment({ status: 0 as PaymentStatus }))).toBe(
      "SUCCESS",
    )
    expect(getTransactionStatus(breezPayment({ status: 1 as PaymentStatus }))).toBe(
      "PENDING",
    )
    expect(getTransactionStatus(breezPayment({ status: 2 as PaymentStatus }))).toBe(
      "FAILURE",
    )
  })

  it("passes the Ibex status straight through", () => {
    expect(getTransactionStatus(ibexTransaction({ status: "PENDING" }))).toBe("PENDING")
  })
})

describe("payment routes shown on Home and Activity", () => {
  for (const direction of ["SEND", "RECEIVE"] as const) {
    it(`identifies the other wallet for ${direction}`, () => {
      const ln = { __typename: "SettlementViaLn" } as const
      const payment = ibexTransaction({
        direction,
        settlementVia: ln,
        memo: "from @tanya",
      })
      expect(getTransactionRoute(payment)).toBe("lightning")
      expect(
        getTransactionRoute(
          ibexTransaction({
            ...payment.transaction,
            flashCounterpartyUsername: "cayman",
          }),
        ),
      ).toBe("flash")
      expect(
        getTransactionRoute(
          ibexTransaction({
            direction,
            initiationVia: {
              __typename: "InitiationViaOnChain",
              address: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT",
            },
            settlementVia: {
              __typename: "SettlementViaOnChain",
              transactionHash: "hash",
            },
          }),
        ),
      ).toBe("bitcoin")
    })
  }
  const methods = [
    [0, "lightning"],
    [1, "unknown"],
    [2, "unknown"],
    [3, "bitcoin"],
    [4, "bitcoin"],
    [5, "unknown"],
  ] as const
  for (const [method, route] of methods) {
    it(`identifies Breez method ${method}`, () => {
      expect(getTransactionRoute(breezPayment({ method: method as PaymentMethod }))).toBe(
        route,
      )
    })
  }
  it("recognizes a Taproot address with no ECC backend", () => {
    const address = "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0"
    expect(
      getTransactionRoute(
        ibexTransaction({
          initiationVia: { __typename: "InitiationViaOnChain", address },
          settlementVia: { __typename: "SettlementViaOnChain", transactionHash: "" },
        }),
      ),
    ).toBe("bitcoin")
  })
  for (const address of [
    "",
    "0x1234567890123456789012345678901234567890",
    "1BoatSLRHtKNngkdXEeobR76b53LETtpyX",
  ]) {
    it(`keeps a generic on-chain row with address '${address}' neutral`, () => {
      expect(
        getTransactionRoute(
          ibexTransaction({
            initiationVia: { __typename: "InitiationViaOnChain", address },
            settlementVia: { __typename: "SettlementViaOnChain", transactionHash: "" },
          }),
        ),
      ).toBe("unknown")
    })
  }
  for (const direction of ["SEND", "RECEIVE"] as const) {
    it(`reads the server's network for a ${direction}`, () => {
      const row = (network: OnChainNetwork | null, address = "") =>
        ibexTransaction({
          direction,
          initiationVia: { __typename: "InitiationViaOnChain", address, network },
          settlementVia: { __typename: "SettlementViaOnChain", transactionHash: "" },
        })
      expect(getTransactionRoute(row(OnChainNetwork.Bitcoin))).toBe("bitcoin")
      expect(getTransactionRoute(row(OnChainNetwork.Taproot))).toBe("bitcoin")
      expect(getTransactionRoute(row(OnChainNetwork.Usdt))).toBe("usdt")
      expect(getTransactionRoute(row(null))).toBe("unknown")
      expect(getTransactionRoute(row(null, "1BoatSLRHtKNngkdXEeobR76b53LETtpyT"))).toBe(
        "bitcoin",
      )
    })
  }
  const onChainRow = (network: OnChainNetwork | null | undefined, address = "") =>
    ibexTransaction({
      initiationVia: { __typename: "InitiationViaOnChain", address, network },
      settlementVia: { __typename: "SettlementViaOnChain", transactionHash: "" },
    })
  it("treats a network this app does not know like a missing one", () => {
    const future = "LIQUID" as OnChainNetwork
    expect(getTransactionRoute(onChainRow(future))).toBe("unknown")
    expect(
      getTransactionRoute(onChainRow(future, "1BoatSLRHtKNngkdXEeobR76b53LETtpyT")),
    ).toBe("bitcoin")
  })
  it("shows the Bitcoin badge when the server says Bitcoin, with or without an address", () => {
    expect(getTransactionRoute(onChainRow(OnChainNetwork.Bitcoin))).toBe("bitcoin")
    expect(
      getTransactionRoute(
        onChainRow(OnChainNetwork.Bitcoin, "1BoatSLRHtKNngkdXEeobR76b53LETtpyT"),
      ),
    ).toBe("bitcoin")
  })
  it("shows the Bitcoin badge for a Taproot row", () => {
    expect(getTransactionRoute(onChainRow(OnChainNetwork.Taproot))).toBe("bitcoin")
  })
  it("shows the USDT badge for a USDT row, whatever the address looks like", () => {
    expect(getTransactionRoute(onChainRow(OnChainNetwork.Usdt))).toBe("usdt")
    expect(
      getTransactionRoute(
        onChainRow(OnChainNetwork.Usdt, "0x1234567890123456789012345678901234567890"),
      ),
    ).toBe("usdt")
    expect(
      getTransactionRoute(
        onChainRow(OnChainNetwork.Usdt, "1BoatSLRHtKNngkdXEeobR76b53LETtpyT"),
      ),
    ).toBe("usdt")
  })
  it("falls back to the address rule when the server sends no network", () => {
    const bitcoinAddress = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT"
    expect(getTransactionRoute(onChainRow(null, bitcoinAddress))).toBe("bitcoin")
    expect(getTransactionRoute(onChainRow(undefined, bitcoinAddress))).toBe("bitcoin")
    expect(getTransactionRoute(onChainRow(null, ""))).toBe("unknown")
    expect(
      getTransactionRoute(
        onChainRow(undefined, "0x1234567890123456789012345678901234567890"),
      ),
    ).toBe("unknown")
  })
  it("names the USDT route for screen readers", () => {
    expect(routeNames.usdt).toBe("USDT")
  })
  for (const direction of ["SEND", "RECEIVE"] as const) {
    it(`shows the Flash badge for an intraledger ${direction} to a Flash wallet`, () => {
      expect(
        getTransactionRoute(
          ibexTransaction({
            direction,
            settlementVia: {
              __typename: "SettlementViaIntraLedger",
              counterPartyWalletId: "wallet-id",
            },
          }),
        ),
      ).toBe("flash")
    })
  }
  it("leaves an unattributed accounting entry neutral", () => {
    expect(
      getTransactionRoute(
        ibexTransaction({ settlementVia: { __typename: "SettlementViaIntraLedger" } }),
      ),
    ).toBe("unknown")
  })
})
