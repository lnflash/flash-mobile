import React from "react"
import { Icon } from "@rneui/themed"
import { BitcoinCoin, LightningCoin, TetherCoin } from "@app/components/style-guide/coins"
import type { InvoiceType } from "@app/screens/receive-bitcoin-screen/payment/index.types"

export type ReceiveMethod = InvoiceType | "USDT"

export function ReceiveMethodIcon({
  method,
  size,
}: {
  method: ReceiveMethod
  size: number
}) {
  switch (method) {
    case "Lightning":
      return <LightningCoin size={size} />
    case "OnChain":
      return <BitcoinCoin size={size} />
    case "USDT":
      return <TetherCoin size={size} />
    case "PayCode":
      return <Icon name="at" type="ionicon" size={size} color="#E8D315" />
  }
}
