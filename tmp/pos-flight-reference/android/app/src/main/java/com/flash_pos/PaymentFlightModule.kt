package com.flash_pos

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.widget.RemoteViews
import android.os.Handler
import android.os.Looper
import android.os.Build
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class PaymentFlightModule(private val app: ReactApplicationContext) : ReactContextBaseJavaModule(app) {
    override fun getName() = "PaymentFlight"

    @ReactMethod
    fun track(key: String, sats: Double, stage: Int, cents: Int, promise: Promise) {
        try {
            require(sats.isFinite() && sats == sats.toLong().toDouble())
            publish(app, key, sats.toLong(), stage, cents)
            promise.resolve("")
        } catch (e: Exception) {
            promise.reject("PAYMENT_FLIGHT", "Lock screen updates are unavailable.", e)
        }
    }

    @ReactMethod
    fun dismissWaiting(key: String, promise: Promise) {
        try {
            val prefs = app.getSharedPreferences("payment-flight-progress", Context.MODE_PRIVATE)
            if (prefs.getInt(key, -2) == -1) {
                app.getSystemService(NotificationManager::class.java).cancel(key, 41)
            }
            promise.resolve("")
        } catch (error: Exception) {
            promise.reject("flight_unavailable", "Could not dismiss this update.", error)
        }
    }

    /** USDT: `key` is SHA-256 of the scoped receipt and is all the notification
     *  carries. `receipt` is the checkout's bearer capability; it goes only to the
     *  sealed store and the fixed status query, never into a notification.
     *  `wallet`, `address` and `network` come from the saved, Flash-verified sale
     *  in the foreground app; every background reply must match them. */
    @ReactMethod
    fun followUsdt(key: String, amountMinor: Double, stage: Int, receipt: String, endpoint: String,
                   wallet: String?, address: String?, network: String?, promise: Promise) {
        try {
            require(amountMinor.isFinite() && amountMinor == amountMinor.toLong().toDouble())
            val minor = amountMinor.toLong()
            require(UsdtFlightLogic.validKey(key) && UsdtFlightLogic.validAmount(minor) &&
                stage in UsdtFlightLogic.AWAITING..UsdtFlightLogic.PAID && UsdtFlightLogic.validReceipt(receipt))
            requireNotNull(UsdtFlightLogic.endpoint(endpoint, app.packageName == "com.flash_pos.preview"))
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
    fun stopUsdt(key: String, promise: Promise) {
        try {
            require(UsdtFlightLogic.validKey(key))
            UsdtFlightService.stopIfAwaiting(app, key)
            promise.resolve("")
        } catch (e: Exception) {
            promise.reject("flight_unavailable", "Could not dismiss this update.")
        }
    }

    companion object {
        internal const val CHANNEL = "flash_pos_chain_activity"
        private val titles = listOf("Payment detected", "First confirmation", "Second confirmation", "Wallet credited")
        private val stopImages = intArrayOf(R.id.flight_stop_image_0, R.id.flight_stop_image_1, R.id.flight_stop_image_2, R.id.flight_stop_image_3)
        private val flowers = intArrayOf(R.drawable.flight_flower_0, R.drawable.flight_flower_1, R.drawable.flight_flower_2, R.drawable.flight_flower_3)
        private val birds = intArrayOf(R.drawable.flight_play_0, R.drawable.flight_play_1, R.drawable.flight_play_2, R.drawable.flight_play_3)

        private val restingBirds = intArrayOf(R.drawable.flight_perch_0, R.drawable.flight_perch_1, R.drawable.flight_perch_2, R.drawable.flight_perch_3)

        private fun flightView(ctx: Context, stage: Int, title: String, detail: String, expanded: Boolean, animate: Boolean = true): RemoteViews {
            val layout = if (expanded) R.layout.payment_flight_expanded else R.layout.payment_flight_compact
            return RemoteViews(ctx.packageName, layout).apply {
                setTextViewText(R.id.flight_title, title)
                if (expanded) setTextViewText(R.id.flight_detail, detail)
                stopImages.forEachIndexed { index, view ->
                    val image = when {
                        index != stage -> flowers[index]
                        animate -> birds[index]
                        else -> restingBirds[index]
                    }
                    setImageViewResource(view, image)
                    setInt(view, "setImageAlpha", if (index <= stage) 255 else 175)
                }
            }
        }

        @JvmStatic @Synchronized
        fun publish(ctx: Context, key: String, sats: Long, stage: Int, cents: Int) {
            require(key.matches(Regex("[a-f0-9]{64}")) && sats in 1..2100000000000000L && stage in -1..3 && cents >= 0 && (stage == 3 || cents == 0))
            if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                throw IllegalStateException("Notifications disabled")
            }
            val manager = ctx.getSystemService(NotificationManager::class.java)
            val prefs = ctx.getSharedPreferences("payment-flight-progress", Context.MODE_PRIVATE)
            val previous = prefs.getInt(key, -2)
            if (previous > stage || (previous == stage && manager.activeNotifications.any {
                    it.tag == key && it.id == 41 && it.notification.extras.getBoolean("flash.pos.flowerRow")
                })) return
            val title = if (stage < 0) "Awaiting payment" else titles[stage]
            // The public expanded template can show the bird on a locked Pixel.
            // Keep merchant names and amounts inside the authenticated POS.
            val detail = when (stage) {
                0 -> "In the Bitcoin mempool"
                1 -> "1 Bitcoin confirmation"
                2 -> "Awaiting wallet credit"
                3 -> "In your Flash account"
                else -> "Bitcoin on-chain"
            }
            if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(NotificationChannel(CHANNEL,"On-chain payments", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    setSound(null, null)
                    enableVibration(false)
                })
            }
            val showCreditBeat = stage == 3 && Build.VERSION.SDK_INT >= 28
            fun base(): Notification.Builder = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else Notification.Builder(ctx))
                .setSmallIcon(R.drawable.ic_flight_notification).setContentTitle(title)
                .setShowWhen(false).setOnlyAlertOnce(true).setOngoing(stage < 3 || showCreditBeat)
            val builder = base().setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentText(detail).setColor(Color.rgb(22, 110, 86))
            ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
                builder.setContentIntent(PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            }
            builder.setStyle(Notification.DecoratedCustomViewStyle())
                .setCustomContentView(flightView(ctx, stage, title, detail, expanded = false))
                .setCustomBigContentView(flightView(ctx, stage, title, detail, expanded = true))
            if (showCreditBeat) builder.setTimeoutAfter(300_000)
            builder.extras.putBoolean("flash.pos.flowerRow", true)
            manager.notify(key, 41, builder.build())
            // Let SystemUI render the last flower before releasing the ongoing slot.
            if (showCreditBeat) {
                Handler(Looper.getMainLooper()).postDelayed({
                    if (manager.activeNotifications.any { it.tag == key && it.id == 41 }) {
                        builder.setOngoing(false).setTimeoutAfter(0)
                            .setCustomContentView(flightView(ctx, stage, title, detail, expanded = false, animate = false))
                            .setCustomBigContentView(flightView(ctx, stage, title, detail, expanded = true, animate = false))
                        manager.notify(key, 41, builder.build())
                    }
                }, 2400)
            }
            prefs.edit().putInt(key, stage).apply()
        }
    }
}
