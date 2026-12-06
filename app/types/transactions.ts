import {
  type Payment,
  PaymentDetails_Tags as PaymentDetailsKind,
  PaymentType,
  PaymentMethod,
  PaymentStatus,
} from "@breeztech/breez-sdk-spark-react-native"
import { address as bitcoinAddress, networks } from "bitcoinjs-lib"
import { OnChainNetwork, type TransactionFragment } from "@app/graphql/generated"

// ============================================================================
// Unified Transaction Types
//
// This module provides a discriminated union for handling transactions from
// different sources (Breez Spark SDK and Ibex GraphQL) while preserving all
// source-specific details.
// ============================================================================

/**
 * Breez transaction wrapper - preserves all Spark SDK Payment fields
 */
export type BreezTransaction = {
  source: "breez"
  payment: Payment
  // Pre-computed display values for list view
  displayAmount: string
  displayFee: string
}

/**
 * Ibex transaction wrapper - wraps GraphQL TransactionFragment
 */
export type IbexTransaction = {
  source: "ibex"
  transaction: TransactionFragment
}

/**
 * Unified transaction type - discriminated union by 'source' field
 */
export type UnifiedTransaction = BreezTransaction | IbexTransaction

// ============================================================================
// Helper functions for working with unified transactions
// ============================================================================

/**
 * Type guard for Breez transactions
 */
export const isBreezTransaction = (tx: UnifiedTransaction): tx is BreezTransaction => {
  return tx.source === "breez"
}

/**
 * Type guard for Ibex transactions
 */
export const isIbexTransaction = (tx: UnifiedTransaction): tx is IbexTransaction => {
  return tx.source === "ibex"
}

// A username the API typed as a Flash handle: letters, digits and underscore.
// A memo, a Lightning address or anything else free-form never passes.
const FLASH_USERNAME = /^[A-Za-z0-9_]{1,64}$/

const cleanUsername = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  const bare = trimmed.startsWith("@") ? trimmed.slice(1) : trimmed
  return FLASH_USERNAME.test(bare) ? bare : undefined
}

/**
 * The username of the other Flash user in a Flash-to-Flash transfer. The
 * server's own field wins, on any rail (IBEX carries these as Lightning); a
 * server without it falls back to the intra-ledger side (settlement, then
 * initiation) that names them. Never read from a memo or from the account's own
 * username. Other rails, Breez payments and a missing or invalid value give
 * undefined.
 */
export const getFlashCounterpartyUsername = (
  transaction: Pick<TransactionFragment, "settlementVia" | "initiationVia"> & {
    readonly flashCounterpartyUsername?: unknown
  },
): string | undefined => {
  const authoritative = cleanUsername(transaction.flashCounterpartyUsername)
  if (authoritative) return authoritative
  const sides = [transaction.settlementVia, transaction.initiationVia]
  for (const side of sides) {
    if (
      side?.__typename === "SettlementViaIntraLedger" ||
      side?.__typename === "InitiationViaIntraLedger"
    ) {
      const username = cleanUsername(side.counterPartyUsername)
      if (username) return username
    }
  }
  return undefined
}

export type TransactionRoute = "flash" | "lightning" | "bitcoin" | "usdt" | "unknown"

// Classifying an address only needs its network and checksum. Building a
// spending script for a Taproot address would also require a native ECC library.
const isBitcoinAddress = (address: string): boolean => {
  try {
    if (/^(bc|tb|bcrt)1/i.test(address)) {
      const { version, data } = bitcoinAddress.fromBech32(address)
      if (version === 0) return data.length === 20 || data.length === 32
      if (version === 1) return data.length === 32
      return version <= 16 && data.length >= 2 && data.length <= 40
    }
    const { version } = bitcoinAddress.fromBase58Check(address)
    return [networks.bitcoin, networks.testnet].some(
      (network) => version === network.pubKeyHash || version === network.scriptHash,
    )
  } catch {
    return false
  }
}

export const getTransactionRoute = (tx: UnifiedTransaction): TransactionRoute => {
  if (isBreezTransaction(tx)) {
    switch (tx.payment.method) {
      case PaymentMethod.Lightning:
        return "lightning"
      case PaymentMethod.Deposit:
      case PaymentMethod.Withdraw:
        return "bitcoin"
      default:
        return "unknown"
    }
  }

  const transfer = tx.transaction
  if (getFlashCounterpartyUsername(transfer)) return "flash"
  switch (transfer.settlementVia?.__typename) {
    case "SettlementViaIntraLedger":
      return transfer.settlementVia.counterPartyWalletId ? "flash" : "unknown"
    case "SettlementViaLn":
      return "lightning"
    case "SettlementViaOnChain": {
      if (transfer.initiationVia?.__typename !== "InitiationViaOnChain") return "unknown"
      // The server names the network. Taproot rows are Bitcoin.
      switch (transfer.initiationVia.network) {
        case OnChainNetwork.Bitcoin:
        case OnChainNetwork.Taproot:
          return "bitcoin"
        case OnChainNetwork.Usdt:
          return "usdt"
      }
      // A server without the network field: IBEX gives Bitcoin and USDT the
      // same settlement type and its history summaries can omit the address,
      // so only a valid Bitcoin address earns the Bitcoin badge.
      const address = transfer.initiationVia.address
      return address && isBitcoinAddress(address) ? "bitcoin" : "unknown"
    }
    default:
      return "unknown"
  }
}

/**
 * Get unique ID from unified transaction
 */
export const getTransactionId = (tx: UnifiedTransaction): string => {
  if (isBreezTransaction(tx)) {
    return tx.payment.id
  }
  return tx.transaction.id
}

/**
 * Get timestamp from unified transaction (for sorting)
 */
export const getTransactionTimestamp = (tx: UnifiedTransaction): number => {
  if (isBreezTransaction(tx)) {
    return Number(tx.payment.timestamp)
  }
  return tx.transaction.createdAt
}

/**
 * Get amount in satoshis from unified transaction
 */
export const getTransactionAmount = (tx: UnifiedTransaction): number => {
  if (isBreezTransaction(tx)) {
    return Number(tx.payment.amount)
  }
  return tx.transaction.settlementAmount
}

/**
 * Check if transaction is a receive
 */
export const isReceiveTransaction = (tx: UnifiedTransaction): boolean => {
  if (isBreezTransaction(tx)) {
    return tx.payment.paymentType === PaymentType.Receive
  }
  return tx.transaction.direction === "RECEIVE"
}

/**
 * Get transaction status
 */
export const getTransactionStatus = (
  tx: UnifiedTransaction,
): "SUCCESS" | "PENDING" | "FAILURE" => {
  if (isBreezTransaction(tx)) {
    switch (tx.payment.status) {
      case 0:
      case PaymentStatus.Completed:
        return "SUCCESS"
      case 1:
      case PaymentStatus.Pending:
        return "PENDING"
      case 2:
      case PaymentStatus.Failed:
        return "FAILURE"
      default:
        return "PENDING"
    }
  }
  return tx.transaction.status
}

/**
 * Get memo/description from unified transaction
 * For Breez: extracts from payment.details based on payment type
 * For Ibex: returns transaction.memo
 */
export const getTransactionMemo = (tx: UnifiedTransaction): string | null => {
  if (isBreezTransaction(tx)) {
    const details = tx.payment.details
    if (!details) return null

    // Lightning payments have description directly in inner
    if (details.tag === PaymentDetailsKind.Lightning) {
      return details.inner.description ?? null
    }

    // Spark payments have description in invoiceDetails
    if (details.tag === PaymentDetailsKind.Spark) {
      return details.inner.invoiceDetails?.description ?? null
    }

    return null
  }
  return tx.transaction.memo ?? null
}
