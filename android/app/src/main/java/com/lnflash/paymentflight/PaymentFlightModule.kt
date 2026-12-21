package com.lnflash.paymentflight

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.widget.RemoteViews
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.lnflash.R

/**
 * React Native native module for the live status of on-chain payments
 * (app/live-status/payment-flight.ts), after Flash POS's PaymentFlightModule:
 * one ongoing notification per payment, with a four-step progress bar. It
 * applies the app's rule a second time: an ended status never changes, and a
 * stage never goes back, so a late or repeated update cannot show a wrong
 * state. On Android 16 it asks to be promoted to a Live Update.
 */
class PaymentFlightModule(private val app: ReactApplicationContext) :
  ReactContextBaseJavaModule(app) {

  override fun getName(): String = "PaymentFlight"

  @ReactMethod
  fun isEnabled(promise: Promise) {
    try {
      promise.resolve(enabled(app))
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun track(
    key: String,
    attributes: ReadableMap,
    stage: Int,
    outcome: Int,
    note: String?,
    choice: Boolean,
    promise: Promise,
  ) {
    try {
      publish(app, key, FlightAttributes.from(attributes), stage, outcome, note, choice)
      promise.resolve("")
    } catch (e: Exception) {
      promise.reject("flight_unavailable", "Lock screen updates are unavailable.", e)
    }
  }

  data class FlightAttributes(
    val direction: Int,
    val amountText: String,
    val caption: String,
    val lines: List<String>,
    val colors: List<Int>,
    /** Deposits: "Claim now" and "Wait", for a claim fee over the usual limit. */
    val choiceLabels: List<String>? = null,
  ) {
    companion object {
      private val HEX = Regex("#[0-9A-Fa-f]{6}")

      fun from(map: ReadableMap): FlightAttributes {
        val lines = map.getArray("lines") ?: throw IllegalArgumentException("lines")
        val colors = map.getArray("colors") ?: throw IllegalArgumentException("colors")
        require(lines.size() == 9 && colors.size() == 3)
        val hexes = (0 until colors.size()).map { colors.getString(it) ?: "" }
        require(hexes.all { HEX.matches(it) })
        val direction = map.getInt("direction")
        require(direction == 0 || direction == 1)
        val choices = if (map.hasKey("choiceLabels")) map.getArray("choiceLabels") else null
        val choiceLabels = choices
          ?.takeIf { it.size() == 2 }
          ?.let { list -> (0 until 2).map { list.getString(it) ?: "" } }
        return FlightAttributes(
          direction = direction,
          amountText = map.getString("amountText") ?: "",
          caption = map.getString("caption") ?: "",
          lines = (0 until lines.size()).map { lines.getString(it) ?: "" },
          colors = hexes.map { Color.parseColor(it) },
          choiceLabels = choiceLabels,
        )
      }
    }
  }

    /** USDT: `key` is SHA-256 of the scoped receipt and is all the notification
     *  carries. `receipt` is the checkout's bearer capability; it goes only to the
     *  sealed store and the fixed status query, never into a notification.
     *  `wallet`, `address` and `network` come from the saved, Flash-verified sale
     *  in the foreground app; every background reply must match them. */
    @ReactMethod
    fun followUsdt(key: String, amountMinor: Double, stage: Int, receipt: String, endpoint: String,
                   wallet: String?, address: String?, network: String?, hideAmount: Boolean, promise: Promise) {
        try {
            require(amountMinor.isFinite() && amountMinor == amountMinor.toLong().toDouble())
            val minor = amountMinor.toLong()
            require(UsdtFlightLogic.validKey(key) && UsdtFlightLogic.validAmount(minor) &&
                stage in UsdtFlightLogic.AWAITING..UsdtFlightLogic.PAID && UsdtFlightLogic.validReceipt(receipt))
            requireNotNull(UsdtFlightLogic.endpoint(endpoint))
            require(UsdtFlightLogic.keyFor(endpoint, receipt) == key)
            val pin = requireNotNull(UsdtFlightLogic.binding(wallet, address, network))
            if (Build.VERSION.SDK_INT >= 33 && app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                throw IllegalStateException("Notifications disabled")
            }
            UsdtFlightService.follow(app, key, minor, stage, receipt, endpoint, pin)
            promise.resolve("")
        } catch (e: Exception) {
            promise.reject("PAYMENT_FLIGHT", "Lock screen updates are unavailable.")
        }
    }

    @ReactMethod
    fun stopAllUsdt(promise: Promise) {
        try {
            synchronized(UsdtFlightStore.LOCK) {
                UsdtFlightStore(app).load()?.let { UsdtFlightService.stop(app, it.key) }
            }
            promise.resolve("")
        } catch (error: Exception) {
            promise.reject("flight_unavailable", "Could not stop lock screen updates.")
        }
    }

    @ReactMethod
    fun stopUsdt(key: String, promise: Promise) {
        try {
            require(UsdtFlightLogic.validKey(key))
            UsdtFlightService.stop(app, key)
            promise.resolve("")
        } catch (e: Exception) {
            promise.reject("flight_unavailable", "Could not dismiss this update.")
        }
    }

  companion object {
    internal const val CHANNEL = "flash_onchain_live_status"
    private const val CHANNEL_NAME = "On-chain payments"
    private const val NOTIFICATION_ID = 42
    private const val PREFS = "payment-flight-progress"
    // app/live-status/flight-state.ts: FINISHED_STAYS_S and FOLLOW_TIMEOUT_MS.
    private const val FINISHED_STAYS_MS = 300_000L
    private const val FOLLOW_TIMEOUT_MS = 8L * 60 * 60 * 1000
    // Ended keys are kept this long so a late update cannot restart them.
    private const val KEEP_MS = 24L * 60 * 60 * 1000
    private val KEY = Regex("[a-f0-9]{64}")
    // The platform constant for this key is not in the android-36 kit the app compiles against.
    private const val EXTRA_REQUEST_PROMOTED = "android.requestPromotedOngoing"

    fun enabled(ctx: Context): Boolean {
      if (Build.VERSION.SDK_INT >= 33 &&
        ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
        PackageManager.PERMISSION_GRANTED
      ) return false
      val manager = ctx.getSystemService(NotificationManager::class.java)
      if (!manager.areNotificationsEnabled()) return false
      val channel = manager.getNotificationChannel(CHANNEL)
      return channel == null || channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    // Flash POS's flower row: one flower per step, the hummingbird on the step
    // the payment has reached (flapping while live, perched once it ends).
    private val images = intArrayOf(R.id.flight_image_0, R.id.flight_image_1, R.id.flight_image_2, R.id.flight_image_3)
    private val flowers = intArrayOf(R.drawable.flight_flower_0, R.drawable.flight_flower_1, R.drawable.flight_flower_2, R.drawable.flight_flower_3)
    private val birds = intArrayOf(R.drawable.flight_play_0, R.drawable.flight_play_1, R.drawable.flight_play_2, R.drawable.flight_play_3)
    private val restingBirds = intArrayOf(R.drawable.flight_perch_0, R.drawable.flight_perch_1, R.drawable.flight_perch_2, R.drawable.flight_perch_3)

    internal fun flowerView(
      ctx: Context,
      perch: Int,
      filled: Int,
      live: Boolean,
      title: String,
      detail: String,
      expanded: Boolean,
    ) = RemoteViews(ctx.packageName, if (expanded) R.layout.payment_flight_expanded else R.layout.payment_flight_compact).apply {
      setTextViewText(R.id.flight_title, title)
      if (expanded) setTextViewText(R.id.flight_detail, detail)
      images.forEachIndexed { index, view ->
        setImageViewResource(view, when {
          index != perch -> flowers[index]
          live -> birds[index]
          else -> restingBirds[index]
        })
        setInt(view, "setImageAlpha", if (index < filled || index == perch) 255 else 175)
      }
    }

    @androidx.annotation.RequiresApi(36)
    internal fun birdProgress(ctx: Context, perch: Int, filled: Int, tint: Int): Notification.ProgressStyle =
      Notification.ProgressStyle()
        .setStyledByProgress(true)
        .setProgressSegments(List(4) { Notification.ProgressStyle.Segment(25).setColor(tint) })
        .setProgressPoints(List(3) { Notification.ProgressStyle.Point(25 * (it + 1)).setColor(tint) })
        .setProgress(25 * filled)
        .setProgressTrackerIcon(Icon.createWithResource(ctx, restingBirds[perch.coerceIn(0, 3)]))
        .setProgressEndIcon(Icon.createWithResource(ctx, flowers[3]))

    /** app/live-status/deposit-alerts.ts parseDepositLink: flash://deposit/claim?f=<key>. */
    internal fun depositLink(choice: String, key: String): String = "flash://deposit/$choice?f=$key"

    @JvmStatic
    @Synchronized
    fun publish(
      ctx: Context,
      key: String,
      a: FlightAttributes,
      stage: Int,
      outcome: Int,
      note: String? = null,
      choice: Boolean = false,
    ) {
      require(KEY.matches(key) && stage in -1..3 && outcome in 0..3)
      check(enabled(ctx)) { "Notifications disabled" }
      val manager = ctx.getSystemService(NotificationManager::class.java)
      val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val now = System.currentTimeMillis()
      val previous = prefs.getString(key, null)?.split(":")?.mapNotNull { it.toLongOrNull() }
      if (previous != null && previous.size == 3) {
        if (previous[1] != 0L || stage < previous[0]) return
      } else if (outcome != 0) {
        // Never start a status that has already ended.
        return
      }

      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT).apply {
          setSound(null, null)
          enableVibration(false)
          setShowBadge(false)
        },
      )

      val live = outcome == 0
      val title = if (live) a.lines[stage + 1] else a.lines[4 + outcome]
      val tint = a.colors[if (outcome == 2) 1 else if (outcome == 3) 2 else 0]
      val filled = if (outcome == 1) 4 else maxOf(0, stage + 1)
      val line = note?.take(120)?.takeIf { live && it.isNotEmpty() }
      val labels = a.choiceLabels?.takeIf { live && choice }

      fun linkIntent(which: String, code: Int): PendingIntent =
        PendingIntent.getActivity(
          ctx,
          code,
          Intent(Intent.ACTION_VIEW, Uri.parse(depositLink(which, key))).setPackage(ctx.packageName),
          PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

      val detail = line ?: a.caption
      val perch = if (outcome == 1) 3 else stage
      fun builder(withAmount: Boolean): Notification.Builder {
        val b = Notification.Builder(ctx, CHANNEL)
          .setSmallIcon(R.drawable.ic_flight_notification)
          .setContentTitle(title)
          .setContentText(detail)
          .setColor(tint)
          .setShowWhen(false)
          .setOnlyAlertOnce(true)
          .setOngoing(live)
          .setAutoCancel(!live)
          .setCategory(Notification.CATEGORY_PROGRESS)
          .setTimeoutAfter(if (live) FOLLOW_TIMEOUT_MS else FINISHED_STAYS_MS)
        if (withAmount && a.amountText.isNotEmpty()) b.setSubText(a.amountText)
        ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
          b.setContentIntent(
            PendingIntent.getActivity(
              ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            ),
          )
        }
        if (labels != null) {
          val code = key.take(7).toInt(16)
          b.addAction(Notification.Action.Builder(Icon.createWithResource(ctx, R.mipmap.ic_notification), labels[0], linkIntent("claim", code)).build())
          b.addAction(Notification.Action.Builder(Icon.createWithResource(ctx, R.mipmap.ic_notification), labels[1], linkIntent("wait", code + 1)).build())
        }
        if (live && Build.VERSION.SDK_INT >= 36) {
          // Android 16 promotes only standard styles to a Live Update (the
          // status bar chip), so a live status there is the hummingbird
          // flying along four steps to the last flower.
          b.setStyle(birdProgress(ctx, perch, filled, tint))
          b.extras.putBoolean(EXTRA_REQUEST_PROMOTED, true)
        } else {
          b.setStyle(Notification.DecoratedCustomViewStyle())
            .setCustomContentView(flowerView(ctx, perch, filled, live, title, detail, expanded = false))
            .setCustomBigContentView(flowerView(ctx, perch, filled, live, title, detail, expanded = true))
        }
        return b
      }

      // The amount stays off a locked screen; the steps do not.
      val notification = builder(withAmount = true)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setPublicVersion(builder(withAmount = false).build())
        .build()
      manager.notify(key, NOTIFICATION_ID, notification)

      val editor = prefs.edit()
      prefs.all.forEach { (k, v) ->
        val at = (v as? String)?.split(":")?.getOrNull(2)?.toLongOrNull() ?: 0L
        if (k != key && now - at > KEEP_MS) editor.remove(k)
      }
      editor.putString(key, "$stage:$outcome:$now").apply()
    }
  }
}
