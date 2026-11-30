import { ApolloClient, ApolloLink, gql, InMemoryCache, Observable } from "@apollo/client"
import { cashWalletCapabilitiesLink } from "@app/graphql/cash-wallet-capabilities"
import { ReceiveUsdtRecipientDocument } from "@app/graphql/generated"

test("checkout uses the signed-in account's public wallet without replacing its mobile wallet", async () => {
  const ordinary = gql`
    query WalletForDisplay {
      me {
        id
        defaultAccount {
          id
          defaultWalletId
        }
      }
    }
  `
  const sent: Array<{
    name: string
    capability?: string
    auth: string
  }> = []
  const link = new ApolloLink(
    (operation) =>
      new Observable((observer) => {
        const headers = operation.getContext().headers
        const capability = headers["X-Flash-Client-Capabilities"]
        sent.push({
          name: operation.operationName,
          capability,
          auth: headers.Authorization,
        })
        const walletField =
          operation.operationName === "receiveUsdtRecipient"
            ? "publicWallet"
            : "defaultWalletId"
        observer.next({
          data: {
            me: {
              __typename: "User",
              id: "holder",
              defaultAccount: {
                __typename: "ConsumerAccount",
                id: "account",
                [walletField]: capability ? "mobile-usdt" : "public-cash",
              },
            },
          },
        })
        observer.complete()
      }),
  )
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: cashWalletCapabilitiesLink.concat(link),
  })
  const context = { headers: { Authorization: "test-session" } }
  await client.query({ query: ordinary, context })
  const result = await client.query({
    query: ReceiveUsdtRecipientDocument,
    fetchPolicy: "no-cache",
    context,
  })
  expect(result.data.me.defaultAccount.publicWallet).toBe("public-cash")
  expect(client.readQuery({ query: ordinary }).me.defaultAccount.defaultWalletId).toBe(
    "mobile-usdt",
  )
  expect(sent.map(({ name, capability, auth }) => [name, capability, auth])).toEqual([
    ["WalletForDisplay", "cash-wallet-usdt-v1", "test-session"],
    ["receiveUsdtRecipient", undefined, "test-session"],
  ])
})
