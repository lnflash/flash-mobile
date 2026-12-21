package com.lnflash.widget

import android.content.Context

/**
 * Reads/writes the price snapshot shared between the React Native app and the
 * home-screen widget. On Android the widget lives in the same app process, so a
 * plain private [android.content.SharedPreferences] file is enough.
 */
object WidgetStore {
  private const val PREFS = "flash_widget"

  const val KEY_PRICE = "btcPrice"
  const val KEY_CURRENCY = "currencyCode"
  const val KEY_SYMBOL = "currencySymbol"
  const val KEY_FRACTION = "fractionDigits"
  const val KEY_TIMESTAMP = "timestamp"
  const val KEY_HISTORY = "priceHistory"
  const val KEY_HISTORY_AT = "priceHistoryFetchedAt"

  /** Points kept for the one-month chart. */
  const val HISTORY_POINTS = 120

  data class Snapshot(
    val btcPrice: Double,
    val currencyCode: String,
    val currencySymbol: String,
    val fractionDigits: Int,
    val timestamp: Double,
  ) {
    val hasPrice: Boolean get() = btcPrice > 0

    /** e.g. "$67,231" or "$67,231.50" depending on the currency's fraction digits. */
    fun formattedPrice(digits: Int = fractionDigits): String =
      if (!hasPrice) "—" else money(btcPrice, digits)

    /** An amount in this currency, e.g. "$3,921". */
    fun money(value: Double, digits: Int = 0): String =
      "$currencySymbol${String.format("%,.${digits}f", value)}"
  }

  // Doubles are persisted as raw bits in a long — Float's ~7 significant
  // digits visibly corrupt high-denomination prices (JMD, IDR, VND).
  fun read(context: Context): Snapshot {
    val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    return Snapshot(
      btcPrice = Double.fromBits(p.getLong(KEY_PRICE, 0L)),
      currencyCode = p.getString(KEY_CURRENCY, "USD") ?: "USD",
      currencySymbol = p.getString(KEY_SYMBOL, "$") ?: "$",
      fractionDigits = p.getInt(KEY_FRACTION, 2),
      timestamp = Double.fromBits(p.getLong(KEY_TIMESTAMP, 0L)),
    )
  }

  fun write(context: Context, snapshot: Snapshot) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putLong(KEY_PRICE, snapshot.btcPrice.toRawBits())
      .putString(KEY_CURRENCY, snapshot.currencyCode)
      .putString(KEY_SYMBOL, snapshot.currencySymbol)
      .putInt(KEY_FRACTION, snapshot.fractionDigits)
      .putLong(KEY_TIMESTAMP, snapshot.timestamp.toRawBits())
      .apply()
  }

  /**
   * One month of BTC prices, oldest first. Only the shape is used (chart,
   * percent change, low and high relative to now), so the unit the server
   * reports them in never reaches the screen.
   */
  fun readHistory(context: Context): List<Double> {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .getString(KEY_HISTORY, null) ?: return emptyList()
    return sanitize(raw.split(',').mapNotNull { it.toDoubleOrNull() })
  }

  fun writeHistory(context: Context, prices: List<Double>, fetchedAtMillis: Long) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString(KEY_HISTORY, sanitize(prices).joinToString(","))
      .putLong(KEY_HISTORY_AT, fetchedAtMillis)
      .apply()
  }

  fun historyFetchedAt(context: Context): Long =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_HISTORY_AT, 0L)

  /** Drops bad points, and the whole series if it spans more than 20x (mixed units). */
  fun sanitize(prices: List<Double>): List<Double> {
    val valid = prices.filter { it.isFinite() && it > 0 }
    if (valid.size < 2) return valid
    val lo = valid.minOrNull() ?: return emptyList()
    val hi = valid.maxOrNull() ?: return emptyList()
    return if (hi / lo <= 20) valid else emptyList()
  }
}
