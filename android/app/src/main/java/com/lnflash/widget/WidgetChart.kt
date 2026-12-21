package com.lnflash.widget

import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PointF
import android.graphics.Shader
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Draws the widget's one-month chart into a bitmap, the same way the iPhone
 * widget draws it (GlowChart in FlashWidgetEntryView.swift): a line that runs
 * from Flash green into gold, a soft glow under it, a fill that fades to
 * nothing, and a lit dot where the price is now.
 */
object WidgetChart {
  private val GREEN = Color.parseColor("#2BD47F")
  private val LIME = Color.parseColor("#99E04A")
  private val GOLD = Color.parseColor("#FFE066")
  private val GOLD_DEEP = Color.parseColor("#FFC21A")

  /**
   * RemoteViews bitmaps travel over IPC, once per widget per update; keep each
   * one near 1.5 MB. The chart is soft enough that a little upscaling never shows.
   */
  private const val MAX_WIDTH_PX = 1100
  private const val MAX_PIXELS = 1100 * 360

  fun render(prices: List<Double>, widthPx: Int, heightPx: Int, density: Float): Bitmap? {
    if (widthPx <= 0 || heightPx <= 0) return null
    val scale = minOf(
      1f,
      MAX_WIDTH_PX.toFloat() / widthPx,
      sqrt(MAX_PIXELS.toFloat() / (widthPx.toFloat() * heightPx)),
    )
    val w = max((widthPx * scale).roundToInt(), 1)
    val h = max((heightPx * scale).roundToInt(), 1)
    val d = density * scale
    val lineWidth = 2.6f * d

    val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val valid = WidgetStore.sanitize(prices)

    if (valid.size < 2) {
      val dashed = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = d
        color = Color.argb(30, 255, 255, 255)
        pathEffect = DashPathEffect(floatArrayOf(4 * d, 4 * d), 0f)
      }
      canvas.drawLine(0f, h * 0.6f, w.toFloat(), h * 0.6f, dashed)
      return bitmap
    }

    val points = chartPoints(valid, w.toFloat(), h.toFloat(), lineWidth)
    val line = smoothPath(points)
    val last = points.last()

    val area = Path(line).apply {
      lineTo(last.x, h.toFloat())
      lineTo(points.first().x, h.toFloat())
      close()
    }
    canvas.drawPath(
      area,
      Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        shader = LinearGradient(
          0f, 0f, 0f, h.toFloat(),
          withAlpha(GOLD_DEEP, 66), withAlpha(GREEN, 0),
          Shader.TileMode.CLAMP,
        )
      },
    )

    val stroke = LinearGradient(
      0f, 0f, w.toFloat(), 0f,
      intArrayOf(GREEN, LIME, GOLD), floatArrayOf(0f, 0.65f, 1f),
      Shader.TileMode.CLAMP,
    )
    // Glow: a wide, blurred copy of the line.
    canvas.drawPath(
      line,
      Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = lineWidth * 2.4f
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        shader = stroke
        alpha = 140
        maskFilter = BlurMaskFilter(lineWidth * 1.3f, BlurMaskFilter.Blur.NORMAL)
      },
    )
    canvas.drawPath(
      line,
      Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = lineWidth
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        shader = stroke
      },
    )

    // The lit end point.
    canvas.drawCircle(
      last.x, last.y, lineWidth * 3f,
      Paint(Paint.ANTI_ALIAS_FLAG).apply { color = withAlpha(GOLD, 72) },
    )
    canvas.drawCircle(
      last.x, last.y, lineWidth * 1.5f,
      Paint(Paint.ANTI_ALIAS_FLAG).apply { color = GOLD },
    )
    canvas.drawCircle(
      last.x, last.y, lineWidth * 1.5f,
      Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = lineWidth * 0.5f
        color = Color.WHITE
      },
    )
    return bitmap
  }

  private fun chartPoints(prices: List<Double>, w: Float, h: Float, lineWidth: Float): List<PointF> {
    val lo = prices.minOrNull() ?: 0.0
    val hi = prices.maxOrNull() ?: 0.0
    // Room for the end dot's halo on the right and at the top.
    val topInset = max(h * 0.14f, lineWidth * 3.5f)
    val bottom = h * 0.08f
    val drawH = max(h - topInset - bottom, 1f)
    val drawW = max(w - lineWidth * 4f, 1f)
    val span = max(hi - lo, hi * 0.004)
    val lastIndex = (prices.size - 1).toFloat()
    return prices.mapIndexed { i, p ->
      PointF(i / lastIndex * drawW, topInset + ((1 - (p - lo) / span) * drawH).toFloat())
    }
  }

  /** Catmull-Rom through the points, as cubic Beziers. */
  private fun smoothPath(points: List<PointF>): Path {
    val path = Path()
    path.moveTo(points[0].x, points[0].y)
    for (i in 0 until points.size - 1) {
      val p0 = points[max(i - 1, 0)]
      val p1 = points[i]
      val p2 = points[i + 1]
      val p3 = points[min(i + 2, points.size - 1)]
      path.cubicTo(
        p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6,
        p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6,
        p2.x, p2.y,
      )
    }
    return path
  }

  private fun withAlpha(color: Int, alpha: Int) =
    Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color))
}
