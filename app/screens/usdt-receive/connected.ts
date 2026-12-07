import { gql, type ApolloClient, type NormalizedCacheObject } from "@apollo/client"
import AsyncStorage from "@react-native-async-storage/async-storage"
import * as Keychain from "react-native-keychain"
import { sha256 } from "js-sha256"
import { generateSecureRandom } from "react-native-securerandom"
import { hasUsdtConsent } from "./usdt-lock-screen"
import { makeReceiver, type Entry, type Transport } from "./usdt-engine"
import {
  useReceiveUsdtRecipientQuery,
  ReceiveUsdtCreateDocument,
  ReceiveUsdtStatusDocument,
  ReceiveUsdtSupportedDocument,
  type ReceiveUsdtCreateMutation,
} from "@app/graphql/generated"

gql`
  query receiveUsdtRecipient {
    me {
      id
      defaultAccount {
        id
        publicWallet: defaultWalletId
      }
    }
  }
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

// Mobile's balance query shares the same schema field with a different presentation.
export const useUsdtRecipient = (signedIn: boolean) =>
  useReceiveUsdtRecipientQuery({ skip: !signedIn, fetchPolicy: "no-cache" })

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

const storagePrefix = "flash.mobile.usdt.receive."
let sessionGeneration = 0
let storageOperations = Promise.resolve()
function serializeStorage<T>(op: () => Promise<T>): Promise<T> {
  const current = storageOperations.then(op)
  storageOperations = current.then(
    () => undefined,
    () => undefined,
  )
  return current
}

/** Forget personal receipt capabilities when the account is deliberately signed out. */
export function clearUsdtReceiptsOnLogout() {
  sessionGeneration += 1
  return serializeStorage(async () => {
    const servers = (await AsyncStorage.getAllKeys()).filter((key) =>
      key.startsWith(storagePrefix),
    )
    for (const server of servers) {
      await Keychain.resetInternetCredentials({ server })
      await AsyncStorage.removeItem(server)
    }
  })
}

// eslint-disable-next-line max-params -- isolated stores can bind to the same authenticated consent endpoint
export function walletReceiver(
  wallet: string,
  endpoint: string,
  transport: Transport,
  consentEndpoint = endpoint,
) {
  const server = storagePrefix + sha256(endpoint + "\n" + wallet)
  const generation = sessionGeneration
  return makeReceiver(
    wallet,
    {
      async read() {
        if (generation !== sessionGeneration) throw new Error("Wallet changed")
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
      write: (entry) =>
        serializeStorage(async () => {
          if (generation !== sessionGeneration) throw new Error("Wallet changed")
          await AsyncStorage.setItem(server, "1")
          const saved = await Keychain.setInternetCredentials(
            server,
            "request",
            JSON.stringify(entry),
            { accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY },
          )
          if (!saved) throw new Error("Could not save this request")
        }),
    },
    transport,
    async () =>
      Array.from(await generateSecureRandom(32), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(""),
  )
}
