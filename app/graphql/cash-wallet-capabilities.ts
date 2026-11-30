import { setContext } from "@apollo/client/link/context"

// Checkout validates the account's public default wallet, which can differ from
// the USDT balance wallet presented to Mobile. Authentication applies to both.
export const cashWalletCapabilitiesLink = setContext(
  ({ operationName }, { headers }) => ({
    headers:
      operationName === "receiveUsdtRecipient"
        ? headers
        : { ...headers, "X-Flash-Client-Capabilities": "cash-wallet-usdt-v1" },
  }),
)
