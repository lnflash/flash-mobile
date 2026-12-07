import React from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import { gql } from "@apollo/client"

import { BitcoinCoin, Surface } from "@app/components/style-guide"
import { PriceGraphRange, useBtcPriceListQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { SurfaceLook, useStyleGuide } from "@app/rne-theme/style-guide"

import { bitcoinUsdSeries, satsForTenDollars } from "./price-series"
import { PriceTrace } from "./price-trace"

gql`
  query btcPriceList($range: PriceGraphRange!) {
    btcPriceList(range: $range) {
      timestamp
      price {
        base
        offset
        currencyUnit
      }
    }
  }
`

const ranges = [
  [PriceGraphRange.OneDay, "oneDay", "last24Hours"],
  [PriceGraphRange.OneWeek, "oneWeek", "lastWeek"],
  [PriceGraphRange.OneMonth, "oneMonth", "lastMonth"],
  [PriceGraphRange.OneYear, "oneYear", "lastYear"],
  [PriceGraphRange.FiveYears, "fiveYears", "lastFiveYears"],
] as const

const copper = {
  ticker: "#FFD2AA",
  timestamp: "#DFCCC2",
  price: "#FFF7ED",
  changeFill: "#49392F",
  changeEdge: "#77604E",
  highlight: "#FFD4AC",
  secondary: "#DDCEC4",
  retryEdge: "#8F7768",
} as const

const copperSurface: SurfaceLook = {
  radius: 28,
  borderColor: "#725441",
  gradient: { colors: ["#372B26", "#221F21", "#14181C"], angle: 150 },
}

export const PriceHistory = () => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const [range, setRange] = React.useState<PriceGraphRange>(PriceGraphRange.OneDay)
  const copy = LL.PriceHistoryScreen
  const period = ranges.find(([key]) => key === range) ?? ranges[0]
  return (
    <MarketPanel key={range} range={range} period={copy[period[2]]()}>
      <Surface look={sg.list.surface} contentStyle={styles.rangeRail}>
        {ranges.map(([key, short, long]) => {
          const active = range === key
          return (
            <Pressable
              key={key}
              testID={`price-range-${key}`}
              accessibilityRole="button"
              accessibilityLabel={copy[long]()}
              accessibilityState={{ selected: active }}
              onPress={() => setRange(key)}
              style={[styles.rangeButton, active && { backgroundColor: sg.color.text }]}
            >
              <Text
                style={{
                  color: active ? sg.color.page : sg.color.textMuted,
                  fontFamily: sg.font.semibold,
                }}
              >
                {copy[short]()}
              </Text>
            </Pressable>
          )
        })}
      </Surface>
    </MarketPanel>
  )
}

const MarketPanel = ({
  range,
  period,
  children,
}: React.PropsWithChildren<{ range: PriceGraphRange; period: string }>) => {
  const sg = useStyleGuide()
  const { LL, locale } = useI18nContext()
  const [selectedTime, setSelectedTime] = React.useState<number | null>(null)
  const { data, loading, error, refetch } = useBtcPriceListQuery({
    variables: { range },
    fetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: true,
  })
  const points = React.useMemo(() => bitcoinUsdSeries(data?.btcPriceList ?? []), [data])
  const index = points.findIndex((p) => p.time === selectedTime)
  const selected = index === -1 ? null : index
  const select = (i: number | null) =>
    setSelectedTime(i === null ? null : points[i]?.time ?? null)
  const format = React.useMemo(
    () => ({
      usd: new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      whole: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
      percent: new Intl.NumberFormat(locale, {
        style: "percent",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      axis: new Intl.DateTimeFormat(
        locale,
        range === PriceGraphRange.OneDay
          ? { hour: "numeric", minute: "2-digit" }
          : range === PriceGraphRange.FiveYears
          ? { month: "short", year: "numeric" }
          : { month: "short", day: "numeric" },
      ),
      time: new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
    }),
    [locale, range],
  )
  const point = points[selected ?? points.length - 1] ?? points[points.length - 1]
  if (!point) {
    return (
      <View style={styles.stack}>
        <Surface look={copperSurface} contentStyle={styles.empty}>
          {loading && !error ? (
            <ActivityIndicator
              accessibilityLabel={LL.common.bitcoinPrice()}
              color="#FFC596"
            />
          ) : (
            <>
              <Text style={[styles.metalText, { fontFamily: sg.font.medium }]}>
                {LL.PriceHistoryScreen.unavailable()}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  refetch().catch(() => {})
                }}
                style={styles.retry}
              >
                <Text style={styles.metalText}>{LL.common.tryAgain()}</Text>
              </Pressable>
            </>
          )}
        </Surface>
        {children}
      </View>
    )
  }
  const price = format.usd.format(point.usd)
  const time = format.time.format(point.time * 1000)
  const change = (point.usd - points[0].usd) / points[0].usd
  const direction =
    change > 0
      ? LL.PriceHistoryScreen.up()
      : change < 0
      ? LL.PriceHistoryScreen.down()
      : LL.PriceHistoryScreen.unchanged()
  const changeText =
    change === 0 ? direction : `${direction} ${format.percent.format(Math.abs(change))}`
  return (
    <View style={styles.stack}>
      <Surface look={copperSurface}>
        <View style={styles.header}>
          <Text style={[styles.ticker, { fontFamily: sg.font.semibold }]}>BTC / USD</Text>
          <Text style={[styles.observed, { fontFamily: sg.font.medium }]}>{time}</Text>
        </View>
        <Text
          testID="bitcoin-market-price"
          style={[styles.price, { fontFamily: sg.font.semibold }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {price}
        </Text>
        <View style={styles.changeRow}>
          <View style={styles.changePill}>
            <Text style={[styles.metalText, { fontFamily: sg.font.semibold }]}>
              {changeText}
            </Text>
          </View>
          <Text style={styles.period}>
            {selected === null
              ? period
              : format.axis.format(points[0].time * 1000) +
                " – " +
                format.axis.format(point.time * 1000)}
          </Text>
        </View>
        <PriceTrace
          points={points}
          rangeKey={range}
          selectedIndex={selected}
          onSelect={select}
          label={LL.common.bitcoinPrice()}
          accessibilityValue={`${time}, ${price}`}
        />
        <View
          style={styles.axis}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={styles.tick}>{format.axis.format(points[0].time * 1000)}</Text>
          {points.length > 1 && (
            <Text style={styles.tick}>
              {format.axis.format(points[points.length - 1].time * 1000)}
            </Text>
          )}
        </View>
        {error && (
          <Pressable
            accessibilityRole="button"
            style={styles.cacheRetry}
            onPress={() => {
              refetch().catch(() => {})
            }}
          >
            <Text style={styles.metalText}>{LL.common.tryAgain()}</Text>
          </Pressable>
        )}
      </Surface>
      {children}
      <Surface look={sg.list.surface} contentStyle={styles.equivalent}>
        <View style={styles.amountPair}>
          <BitcoinCoin size={36} />
          <Text
            style={[styles.ten, { color: sg.color.text, fontFamily: sg.font.semibold }]}
          >
            {format.whole.format(10)} USD
          </Text>
        </View>
        <Text
          testID="price-ten-dollars"
          style={[styles.sats, { color: sg.color.text, fontFamily: sg.font.semibold }]}
        >
          ≈ {format.whole.format(satsForTenDollars(point.usd))} {LL.common.sats()}
        </Text>
        {selected !== null && (
          <Text style={[styles.equivalentDate, { color: sg.color.textMuted }]}>
            {time}
          </Text>
        )}
      </Surface>
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  header: {
    paddingHorizontal: 20,
    paddingTop: 22,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  ticker: { color: copper.ticker, fontSize: 13, letterSpacing: 1.4 },
  observed: { color: copper.timestamp, fontSize: 12, flexShrink: 1 },
  price: {
    color: copper.price,
    marginHorizontal: 20,
    marginTop: 14,
    fontSize: 50,
    letterSpacing: -2.4,
    fontVariant: ["tabular-nums"],
  },
  changeRow: {
    marginHorizontal: 20,
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  changePill: {
    backgroundColor: copper.changeFill,
    borderColor: copper.changeEdge,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  metalText: { color: copper.highlight, fontSize: 14 },
  period: { color: copper.secondary, fontSize: 13 },
  equivalent: {
    paddingHorizontal: 16,
    paddingVertical: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  amountPair: { flexDirection: "row", alignItems: "center", gap: 10 },
  ten: { fontSize: 17 },
  sats: { fontSize: 19, fontVariant: ["tabular-nums"] },
  axis: {
    marginHorizontal: 21,
    paddingBottom: 16,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  tick: { color: copper.timestamp, fontSize: 11 },
  cacheRetry: { alignSelf: "center", minHeight: 48, justifyContent: "center" },
  equivalentDate: { width: "100%", fontSize: 12 },
  rangeRail: { flexDirection: "row", padding: 4 },
  rangeButton: {
    minHeight: 48,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },
  empty: { minHeight: 300, alignItems: "center", justifyContent: "center", gap: 12 },
  retry: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: copper.retryEdge,
  },
})
