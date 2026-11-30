// eslint-disable-next-line import/no-extraneous-dependencies -- use the existing lockfile-pinned noble Keccak implementation
import { keccak_256 as keccak256 } from "@noble/hashes/sha3"
// eslint-disable-next-line import/no-extraneous-dependencies -- matching utilities from the same pinned package
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils"

/** Tether USD (USDT) ERC-20 on Ethereum mainnet. Six decimals. */
export const USDT_CONTRACT = "0xdAC17F958D2ee523a2206206994597C13D831ec7"
export const ETHEREUM_CHAIN_ID = 1
// $100M ceiling: well past any till sale, far inside safe integers.
const MAX_MINOR = 10_000_000_000
export const validMinor = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= MAX_MINOR

export function checksumAddress(address: string) {
  const lower = address.slice(2).toLowerCase()
  const hash = bytesToHex(keccak256(utf8ToBytes(lower)))
  let out = "0x"
  for (let i = 0; i < lower.length; i += 1) {
    out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i]
  }
  return out
}

/** A plain Ethereum account that can receive USDT: well-formed, EIP-55 if mixed case, not zero, not the token itself. */
export function validRecipient(address: unknown): address is string {
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return false
  }
  const body = address.slice(2)
  const lower = body.toLowerCase()
  if (/^0+$/.test(lower) || "0x" + lower === USDT_CONTRACT.toLowerCase()) {
    return false
  }
  const mixed = body !== lower && body !== body.toUpperCase()
  return !mixed || checksumAddress(address) === address
}

/** Exact USDT for USD cents: 123456 -> "1,234.56 USDT". No floating point. */
export function usdtAmount(minor: number) {
  if (!validMinor(minor)) {
    throw new Error("Invalid payment amount.")
  }
  const whole = String(Math.floor(minor / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return whole + "." + String(minor % 100).padStart(2, "0") + " USDT"
}

/** USDT base units (6 decimals) for USD cents, as an exact decimal string. */
export function usdtBaseUnits(minor: number) {
  if (!validMinor(minor)) {
    throw new Error("Invalid payment amount.")
  }
  return String(minor) + "0000"
}

/**
 * EIP-681 ERC-20 transfer request: call USDT.transfer(address, uint256) on
 * Ethereum mainnet. The QR names the token contract, chain and integer base
 * units, so a wallet cannot read it as an ETH or dollar amount.
 */
export function usdtPaymentURI(address: string, minor: number) {
  if (!validRecipient(address)) {
    throw new Error("Invalid payment address.")
  }
  return (
    "ethereum:" +
    USDT_CONTRACT +
    "@" +
    ETHEREUM_CHAIN_ID +
    "/transfer?address=" +
    checksumAddress(address) +
    "&uint256=" +
    usdtBaseUnits(minor)
  )
}
