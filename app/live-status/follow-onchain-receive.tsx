// The receive screen's "Follow on lock screen" button, for an on-chain
// address only, as Flash POS offers it on its on-chain checkout.
import React, { useState } from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"

import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"

import { useI18nContext } from "@app/i18n/i18n-react"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import type { WalletAmount } from "@app/types/amounts"
import type { WalletCurrency } from "@app/graphql/generated"
import { PrimaryBtn } from "@app/components/buttons"
import {
  Invoice,
  type InvoiceData,
} from "@app/screens/receive-bitcoin-screen/payment/index.types"
import { listUnclaimedDeposits } from "@app/utils/breez-sdk"

import { followOnChainReceive } from "./flight-labels"
import { type FollowResult } from "./payment-flight"
import { toDepositView } from "./flight-watcher"

/** The on-chain address a receive request shows, if it shows one. */
export const onChainReceiveAddress = (data?: InvoiceData | null): string | undefined =>
  data?.invoiceType === Invoice.OnChain ? data.address : undefined

type Props = {
  address?: string
  /** The receiving wallet's currency: BTC is the Bitcoin Account. */
  currency: string
  /** The amount asked for, if the request names one. */
  settlementAmount?: WalletAmount<WalletCurrency>
}

export const FollowOnChainReceive: React.FC<Props> = ({
  address,
  currency,
  settlementAmount,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { formatMoneyAmount } = useDisplayCurrency()
  const [result, setResult] = useState<FollowResult>()
  const [busy, setBusy] = useState(false)
  if (!address) return null

  const follow = async () => {
    setBusy(true)
    const amountText = settlementAmount
      ? formatMoneyAmount({ moneyAmount: settlementAmount })
      : ""
    const baseline =
      currency === "BTC"
        ? ((await listUnclaimedDeposits().catch(() => undefined)) ?? []).map(
            (deposit) => toDepositView(deposit).id,
          )
        : undefined
    setResult(await followOnChainReceive({ LL, currency, address, amountText, baseline }))
    setBusy(false)
  }

  const message =
    result === "following"
      ? LL.LiveStatus.following()
      : result === "off"
      ? LL.LiveStatus.off()
      : result === "unavailable"
      ? LL.LiveStatus.unavailable()
      : undefined

  return (
    <View style={styles.container}>
      {result !== "following" && (
        <PrimaryBtn
          type="outline"
          label={LL.LiveStatus.follow()}
          onPress={follow}
          loading={busy}
        />
      )}
      {message && (
        <Surface
          look={sg.list.surface}
          style={styles.messageSurface}
          contentStyle={styles.messageContent}
        >
          <SgIcon
            name={result === "following" ? "bolt" : "clock"}
            size={sg.type.label.size}
            look={result === "following" ? sg.list.seeAll : sg.row.glyph}
          />
          <Text
            type="p3"
            style={result === "following" ? styles.messageActive : styles.message}
            accessibilityLiveRegion="polite"
          >
            {message}
          </Text>
        </Surface>
      )}
    </View>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  container: { marginTop: sg.space.xl, alignItems: "center", gap: sg.space.sm },
  messageSurface: { alignSelf: "center", maxWidth: "100%" },
  messageContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: sg.space.tight,
    paddingHorizontal: sg.space.md,
    paddingVertical: sg.space.sm,
  },
  message: {
    flexShrink: 1,
    textAlign: "center",
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.rowTitle.size,
  },
  messageActive: {
    flexShrink: 1,
    textAlign: "center",
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.rowTitle.size,
  },
}))
