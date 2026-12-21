package com.lnflash.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import com.lnflash.R
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Home-screen widget: the live BTC price in the logo's gold, the film's 3D
 * bolt, a glowing one-month chart and its change, plus Scan / Receive quick
 * actions on the bigger sizes. Picks a small / medium / large layout from the
 * widget's current size and refreshes the price (and, at most every 30
 * minutes, the month's history) in the background on each update.
 */
class FlashWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray,
  ) {
    // Render the cached snapshot immediately — the receiver process can be
    // killed shortly after onReceive returns, before a network fetch
    // completes, so the fetch below is best-effort.
    val cached = WidgetStore.read(context)
    val cachedHistory = WidgetStore.readHistory(context)
    for (id in appWidgetIds) {
      renderWidget(context, appWidgetManager, id, cached, cachedHistory)
    }
    Thread {
      val snapshot = PriceFetcher.fetch(cached)
      WidgetStore.write(context, snapshot)
      val now = System.currentTimeMillis()
      val history =
        if (cachedHistory.size < 2 || now - WidgetStore.historyFetchedAt(context) > HISTORY_TTL_MS) {
          PriceFetcher.fetchHistory()?.also { WidgetStore.writeHistory(context, it, now) }
            ?: cachedHistory
        } else {
          cachedHistory
        }
      for (id in appWidgetIds) {
        renderWidget(context, appWidgetManager, id, snapshot, history)
      }
    }.start()
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    renderWidget(
      context,
      appWidgetManager,
      appWidgetId,
      WidgetStore.read(context),
      WidgetStore.readHistory(context),
    )
  }

  private enum class Size { SMALL, MEDIUM, LARGE }

  private fun renderWidget(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    snapshot: WidgetStore.Snapshot,
    history: List<Double>,
  ) {
    val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
    // Portrait: the width is the narrow one and the height the tall one.
    // Some launchers send no sizes on the first update after placing the
    // widget: fall back to the provider's default (4x2) until they arrive.
    val widthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
      .takeIf { it > 0 } ?: DEFAULT_WIDTH_DP
    val heightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
      .takeIf { it > 0 } ?: DEFAULT_HEIGHT_DP

    val size = when {
      // A 2-column cell is ~210 dp wide on a Pixel 8 Pro at its default
      // display size: too narrow for the medium price line, which then
      // truncates. Medium starts at the provider's own minWidth (250 dp).
      widthDp >= MEDIUM_MIN_WIDTH_DP && heightDp >= 270 -> Size.LARGE
      widthDp >= MEDIUM_MIN_WIDTH_DP -> Size.MEDIUM
      else -> Size.SMALL
    }
    val layoutId = when (size) {
      Size.LARGE -> R.layout.flash_widget_large
      Size.MEDIUM -> R.layout.flash_widget_medium
      Size.SMALL -> R.layout.flash_widget_small
    }

    val trend = Trend.of(snapshot, history)
    val views = RemoteViews(context.packageName, layoutId).apply {
      setTextViewText(
        R.id.widget_price,
        if (size == Size.SMALL) snapshot.formattedPrice(digits = 0) else snapshot.formattedPrice(),
      )
      setContentDescription(R.id.widget_price, "Bitcoin ${snapshot.formattedPrice()}")
      setTextViewText(
        R.id.widget_label,
        if (size == Size.SMALL) "BITCOIN" else "BITCOIN · ${snapshot.currencyCode}",
      )

      if (trend == null) {
        setViewVisibility(R.id.widget_change, View.GONE)
      } else {
        val arrow = if (trend.up) "▲" else "▼"
        val amount = if (size == Size.LARGE) "${trend.amount} · " else ""
        setTextViewText(R.id.widget_change, "$arrow $amount${trend.percent}   30D")
        setTextColor(R.id.widget_change, if (trend.up) UP_COLOR else DOWN_COLOR)
        setInt(
          R.id.widget_change,
          "setBackgroundResource",
          if (trend.up) R.drawable.widget_pill_up else R.drawable.widget_pill_down,
        )
        setContentDescription(
          R.id.widget_change,
          "${if (trend.up) "Up" else "Down"} ${trend.percent} in 30 days",
        )
        setViewVisibility(R.id.widget_change, View.VISIBLE)
      }

      if (size == Size.LARGE) {
        if (trend == null) {
          setViewVisibility(R.id.widget_range, View.GONE)
        } else {
          setTextViewText(R.id.widget_low, "Low ${trend.low}")
          setTextViewText(R.id.widget_high, "High ${trend.high}")
          setViewVisibility(R.id.widget_range, View.VISIBLE)
        }
      }

      val density = context.resources.displayMetrics.density
      val (chartWdp, chartHdp) = when (size) {
        Size.SMALL -> widthDp to 76
        Size.MEDIUM -> (widthDp - 104) to 72
        Size.LARGE -> widthDp to max(heightDp - 222, 50)
      }
      WidgetChart.render(
        history,
        (max(chartWdp, 60) * density).roundToInt(),
        (chartHdp * density).roundToInt(),
        density,
      )?.let { setImageViewBitmap(R.id.widget_chart, it) }

      // Whole-widget tap opens the app via a plain launch intent (a deep link
      // here would fall through to the ":payment" route). Action buttons use
      // widget/-namespaced deep links that can never collide with a username.
      launchAppIntent(context)?.let { setOnClickPendingIntent(R.id.widget_root, it) }
      if (size != Size.SMALL) {
        setOnClickPendingIntent(
          R.id.widget_btn_scan,
          deepLinkIntent(context, "flash://widget/scan"),
        )
        setOnClickPendingIntent(
          R.id.widget_btn_receive,
          deepLinkIntent(context, "flash://widget/receive"),
        )
      }
    }

    appWidgetManager.updateAppWidget(appWidgetId, views)
  }

  /**
   * The month's change, low and high in the display currency. The history is
   * used only for its shape, scaled to the current price, so its own unit
   * never shows.
   */
  private data class Trend(
    val up: Boolean,
    val percent: String,
    val amount: String,
    val low: String,
    val high: String,
  ) {
    companion object {
      fun of(snapshot: WidgetStore.Snapshot, history: List<Double>): Trend? {
        val prices = WidgetStore.sanitize(history)
        if (prices.size < 2 || !snapshot.hasPrice) return null
        val first = prices.first()
        val last = prices.last()
        val scale = snapshot.btcPrice / last
        val pct = (last / first - 1) * 100
        return Trend(
          up = pct >= 0,
          percent = String.format("%.1f%%", abs(pct)),
          amount = snapshot.money(abs(snapshot.btcPrice - first * scale)),
          low = snapshot.money((prices.minOrNull() ?: last) * scale),
          high = snapshot.money((prices.maxOrNull() ?: last) * scale),
        )
      }
    }
  }

  private fun launchAppIntent(context: Context): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP) }
      ?: return null
    return PendingIntent.getActivity(
      context,
      0,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun deepLinkIntent(context: Context, uri: String): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
      setPackage(context.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    return PendingIntent.getActivity(
      context,
      uri.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private companion object {
    const val HISTORY_TTL_MS = 30 * 60 * 1000L
    // Matches minWidth / minHeight in res/xml/flash_widget_info.xml.
    const val DEFAULT_WIDTH_DP = 250
    const val MEDIUM_MIN_WIDTH_DP = 250
    const val DEFAULT_HEIGHT_DP = 110
    val UP_COLOR = android.graphics.Color.parseColor("#3BE08F")
    val DOWN_COLOR = android.graphics.Color.parseColor("#FF6B7A")
  }
}
