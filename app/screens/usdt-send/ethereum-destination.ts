import {
  ETHEREUM_CHAIN_ID,
  USDT_CONTRACT,
  checksumAddress,
  validRecipient,
} from "@app/screens/usdt-receive/usdt-format"

/**
 * The Ethereum account a Send destination names, or undefined. Accepts a bare
 * 0x address, `ethereum:0x…` (optionally on chain 1), and the EIP-681 USDT
 * transfer request Flash's own Receive QR shows. Any amount in the link is
 * ignored: the person types and approves the amount themselves.
 */
export function ethereumSendAddress(raw: string): string | undefined {
  const input = raw.trim()
  if (validRecipient(input)) return checksumAddress(input)
  const plain = /^ethereum:(0x[0-9a-fA-F]{40})(?:@(\d+))?$/i.exec(input)
  if (plain) {
    if (plain[2] && Number(plain[2]) !== ETHEREUM_CHAIN_ID) return undefined
    return validRecipient(plain[1]) ? checksumAddress(plain[1]) : undefined
  }
  const transfer = /^ethereum:(0x[0-9a-fA-F]{40})@(\d+)\/transfer\?(.*)$/i.exec(input)
  if (
    !transfer ||
    transfer[1].toLowerCase() !== USDT_CONTRACT.toLowerCase() ||
    Number(transfer[2]) !== ETHEREUM_CHAIN_ID
  ) {
    return undefined
  }
  const to = transfer[3]
    .split("&")
    .map((pair) => pair.split("="))
    .find(([k]) => k === "address")?.[1]
  return to && validRecipient(to) ? checksumAddress(to) : undefined
}
