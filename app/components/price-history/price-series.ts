import type { BtcPriceListQuery } from "@app/graphql/generated"

export type MarketPoint = { time: number; usd: number }

// Flash returns the price of one whole BTC in scaled US cents.
export function bitcoinUsdSeries(list: BtcPriceListQuery["btcPriceList"]): MarketPoint[] {
  const byTime = new Map<number, number>()
  list?.forEach((point) => {
    if (!point || point.price.currencyUnit !== "USDCENT") return
    const usd = point.price.base / 10 ** point.price.offset / 100
    if (
      Number.isFinite(usd) &&
      usd > 0 &&
      Number.isFinite(point.timestamp) &&
      point.timestamp > 0
    ) {
      byTime.set(point.timestamp, usd)
    }
  })
  return Array.from(byTime, ([time, usd]) => ({ time, usd })).sort(
    (a, b) => a.time - b.time,
  )
}

export const satsForTenDollars = (usdPerBtc: number) =>
  Math.round((10 * 100_000_000) / usdPerBtc)
