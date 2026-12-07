import React from "react"
import { Surface } from "@app/components/style-guide/surface"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import CashoutCard from "./CashoutCard"

export type CashoutSummary = NonNullable<RootStackParamList["CashoutSuccess"]>

export default function CashoutQuote({
  summary,
  exchangeRate,
}: {
  summary: CashoutSummary
  exchangeRate?: string
}) {
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  return (
    <Surface look={guide.list.surface} contentStyle={{ padding: guide.space.xl }}>
      <CashoutCard title={LL.Cashout.sendAmount()} detail={summary.total} />
      {(summary.fee || summary.estimated) && (
        <CashoutCard
          title={summary.estimated ? LL.TopupDetails.feeNote() : LL.Cashout.fee()}
          detail={summary.fee ?? LL.Cashout.notProvided()}
        />
      )}
      {exchangeRate && (
        <CashoutCard title={LL.Cashout.exchangeRate()} detail={exchangeRate} />
      )}
      {(summary.payout || summary.estimated) && (
        <CashoutCard
          title={
            summary.estimated ? LL.Cashout.estimatedPayout() : LL.Cashout.receiveAmount()
          }
          detail={summary.payout ?? LL.Cashout.notProvided()}
        />
      )}
      {summary.accountLabel && (
        <CashoutCard title={LL.Cashout.withdrawTo()} detail={summary.accountLabel} />
      )}
    </Surface>
  )
}
