package com.lnflash.widget

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.pow

/**
 * Fetches a fresh BTC price using the public, unauthenticated `realtimePrice`
 * GraphQL query so the widget can refresh even while the app is closed. Runs on
 * a background thread (call from [FlashWidgetProvider.onUpdate]).
 */
object PriceFetcher {
  // Production Flash GraphQL endpoint (app/config/galoy-instances.ts → "Main").
  private const val ENDPOINT = "https://api.flashapp.me/graphql"

  private const val QUERY =
    "query realtimePriceUnauthed(\$currency: DisplayCurrency!) { " +
      "realtimePrice(currency: \$currency) { timestamp btcSatPrice { base offset } denominatorCurrency } }"

  private const val HISTORY_QUERY =
    "query btcPriceListUnauthed(\$range: PriceGraphRange!) { " +
      "btcPriceList(range: \$range) { timestamp price { base offset currencyUnit } } }"

  /**
   * Fetches the latest price for [previous].currencyCode and returns an updated
   * snapshot (also persisted). Returns [previous] unchanged on any failure.
   */
  fun fetch(previous: WidgetStore.Snapshot): WidgetStore.Snapshot {
    return try {
      val conn = (URL(ENDPOINT).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = 12_000
        readTimeout = 12_000
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
      }

      val payload = JSONObject().apply {
        put("query", QUERY)
        put("variables", JSONObject().put("currency", previous.currencyCode))
      }
      conn.outputStream.use { it.write(payload.toString().toByteArray()) }

      if (conn.responseCode !in 200..299) return previous
      val body = conn.inputStream.bufferedReader().use { it.readText() }

      val realtime = JSONObject(body)
        .getJSONObject("data")
        .getJSONObject("realtimePrice")
      val btcSat = realtime.getJSONObject("btcSatPrice")
      val base = btcSat.getDouble("base")
      val offset = btcSat.getDouble("offset")

      // displayCurrencyPerSat is in the display currency's MINOR units per sat.
      // 1 BTC = 100,000,000 sats → major-unit price = perSat * 1e8 / 10^fractionDigits.
      val displayCurrencyPerSat = base / 10.0.pow(offset)
      val btcPrice = displayCurrencyPerSat * 100_000_000 / 10.0.pow(previous.fractionDigits)
      val timestamp = realtime.optDouble("timestamp", previous.timestamp)

      previous.copy(btcPrice = btcPrice, timestamp = timestamp)
    } catch (e: Exception) {
      previous
    }
  }

  /**
   * Fetches one month of BTC prices, oldest first, evenly sampled down to
   * [WidgetStore.HISTORY_POINTS]. Values are `base / 10^offset` in whatever
   * unit the server uses: callers only use the series' shape. Returns null on
   * any failure so the cached series is kept.
   */
  fun fetchHistory(): List<Double>? {
    return try {
      val body = post(
        JSONObject().apply {
          put("query", HISTORY_QUERY)
          put("variables", JSONObject().put("range", "ONE_MONTH"))
        },
      ) ?: return null
      val list = JSONObject(body).getJSONObject("data").getJSONArray("btcPriceList")
      val points = (0 until list.length()).mapNotNull { i ->
        val item = list.optJSONObject(i) ?: return@mapNotNull null
        val price = item.optJSONObject("price") ?: return@mapNotNull null
        val ts = item.optDouble("timestamp", Double.NaN)
        val value = price.optDouble("base", Double.NaN) / 10.0.pow(price.optDouble("offset", 0.0))
        if (ts.isFinite() && value.isFinite() && value > 0) ts to value else null
      }.sortedBy { it.first }.map { it.second }
      val sampled = sample(points, WidgetStore.HISTORY_POINTS)
      if (sampled.size < 2) null else sampled
    } catch (e: Exception) {
      null
    }
  }

  private fun post(payload: JSONObject): String? {
    val conn = (URL(ENDPOINT).openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      connectTimeout = 12_000
      readTimeout = 12_000
      doOutput = true
      setRequestProperty("Content-Type", "application/json")
    }
    return try {
      conn.outputStream.use { it.write(payload.toString().toByteArray()) }
      if (conn.responseCode !in 200..299) null
      else conn.inputStream.bufferedReader().use { it.readText() }
    } finally {
      conn.disconnect()
    }
  }

  /** Evenly samples to [max] points, keeping both ends. */
  internal fun sample(points: List<Double>, max: Int): List<Double> {
    if (points.size <= max) return points
    val last = points.size - 1
    return (0 until max).map { i -> points[Math.round(i.toDouble() * last / (max - 1)).toInt()] }
  }
}
