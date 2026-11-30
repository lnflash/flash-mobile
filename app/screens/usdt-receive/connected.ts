import { gql, type ApolloClient, type NormalizedCacheObject } from "@apollo/client"
import * as Keychain from "react-native-keychain"
import { sha256 } from "js-sha256"
import { generateSecureRandom } from "react-native-securerandom"
import { hasUsdtConsent } from "./usdt-lock-screen"
import { makeReceiver, type Entry, type Transport } from "./usdt-engine"
import {
  ReceiveUsdtCreateDocument,
  ReceiveUsdtStatusDocument,
  ReceiveUsdtSupportedDocument,
  type ReceiveUsdtCreateMutation,
} from "@app/graphql/generated"

gql`
  query receiveUsdtSupported($wallet: WalletId!) {
    posUsdtCheckoutSupported(recipientWalletId: $wallet)
  }
  fragment receiveUsdtReceipt on PosUsdtCheckout {
    id
    recipientWalletId
    amountMinor
    address
    network
    status
  }
  mutation receiveUsdtCreate($input: PosUsdtCheckoutCreateInput!) {
    posUsdtCheckoutCreate(input: $input) {
      checkout {
        ...receiveUsdtReceipt
      }
      errors {
        message
      }
    }
  }
  query receiveUsdtStatus($id: String!) {
    posUsdtCheckoutStatus(id: $id) {
      checkout {
        ...receiveUsdtReceipt
      }
      errors {
        message
      }
    }
  }
`

function receiptFrom(payload?: ReceiveUsdtCreateMutation["posUsdtCheckoutCreate"]) {
  if (!payload?.checkout || payload.errors.length) throw new Error("Request unavailable")
  return payload.checkout
}

export function checkoutTransport(
  client: ApolloClient<NormalizedCacheObject>,
): Transport {
  return {
    async supported(wallet) {
      const { data } = await client.query({
        query: ReceiveUsdtSupportedDocument,
        variables: { wallet },
        fetchPolicy: "no-cache",
      })
      return data?.posUsdtCheckoutSupported === true
    },
    async create(wallet, amountMinor, requestId) {
      const { data } = await client.mutate({
        mutation: ReceiveUsdtCreateDocument,
        variables: { input: { recipientWalletId: wallet, amountMinor, requestId } },
        fetchPolicy: "no-cache",
      })
      return receiptFrom(data?.posUsdtCheckoutCreate)
    },
    async status(id) {
      const { data } = await client.query({
        query: ReceiveUsdtStatusDocument,
        variables: { id },
        fetchPolicy: "no-cache",
      })
      return receiptFrom(data?.posUsdtCheckoutStatus)
    },
  }
}

export function walletReceiver(
  wallet: string,
  endpoint: string,
  transport: Transport,
  consentEndpoint = endpoint,
) {
  const server = "flash.mobile.usdt.receive." + sha256(endpoint + "\n" + wallet)
  return makeReceiver(
    wallet,
    {
      async read() {
        const stored = await Keychain.getInternetCredentials(server)
        if (!stored) return null
        if (stored.username !== "request") throw new Error("Could not read this request")
        const entry = JSON.parse(stored.password) as Entry
        if (
          entry?.following &&
          entry.receipt &&
          !(await hasUsdtConsent(consentEndpoint, entry.receipt.id))
        )
          return { ...entry, following: false }
        return entry
      },
      async write(entry) {
        const saved = await Keychain.setInternetCredentials(
          server,
          "request",
          JSON.stringify(entry),
          { accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY },
        )
        if (!saved) throw new Error("Could not save this request")
      },
    },
    transport,
    async () =>
      Array.from(await generateSecureRandom(32), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(""),
  )
}
