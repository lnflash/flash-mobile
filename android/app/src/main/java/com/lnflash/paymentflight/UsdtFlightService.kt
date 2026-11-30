package com.lnflash.paymentflight

import com.lnflash.R
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.widget.RemoteViews
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.lang.ref.WeakReference
import java.util.concurrent.TimeUnit

/**
 * Untethered USDT delivery without FCM: a user-started, bounded `dataSync`
 * foreground service that polls exactly one receive-only checkout through the
 * fixed status query, while the phone is locked, and reconciles into
 * [UsdtFlightStore]. It stops at PAID, on the user's Stop action, on a
 * mismatched reply, after [UsdtFlightLogic.BOUND_MS], or on the system's
 * dataSync timeout. Not exported; there is no broadcast receiver and no
 * general URL fetch.
 */
class UsdtFlightService : Service() {
    private enum class Outcome { REMOVE, DETACH, IDLE }

    internal lateinit var handler: Handler
    private lateinit var worker: HandlerThread
    private var wakeLock: PowerManager.WakeLock? = null
    @Volatile private var polling: String? = null
    private var failures = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        worker = HandlerThread("usdt-flight").also { it.start() }
        handler = Handler(worker.looper)
        active = WeakReference(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            val key = intent.getStringExtra(EXTRA_KEY)
            handler.post { finish(key, Outcome.REMOVE) }
            return START_NOT_STICKY
        }
        // ACTION_START, or a sticky restart (null intent) after process death.
        val store = UsdtFlightStore(this)
        val flight = synchronized(UsdtFlightStore.LOCK) { store.load() }
        // A legacy record without an enrolled binding fails closed: it is retired
        // below and stays stopped until the foreground app follows it again.
        val live = flight != null && flight.following && flight.bound && flight.stage < UsdtFlightLogic.PAID &&
            System.currentTimeMillis() < flight.deadline
        // A startForegroundService() call must reach the foreground even to stop at once.
        // Render the recorded truth so this never overwrites a newer notification.
        val stage = flight?.stage ?: UsdtFlightLogic.AWAITING
        val beat = intent?.getBooleanExtra(EXTRA_BEAT, false) == true && intent.getStringExtra(EXTRA_KEY) == flight?.key
        val shown = try {
            val notification = UsdtFlightNotification.build(this, stage, ongoing = live, animate = live && beat && stage >= 0,
                stoppable = live)
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(UsdtFlightNotification.ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(UsdtFlightNotification.ID, notification)
            }
            true
        } catch (e: Exception) { false }
        if (!shown || !live) {
            handler.post { finish(flight?.key, if (stage >= UsdtFlightLogic.DETECTED) Outcome.IDLE else Outcome.REMOVE) }
            return START_NOT_STICKY
        }
        active = WeakReference(this)
        handler.post { begin(flight!!) }
        return START_STICKY
    }

    /** Android 15+: the system's dataSync allowance is exhausted. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        handler.post { finish(polling, Outcome.IDLE) }
    }

    override fun onDestroy() {
        if (active?.get() === this) active = null
        handler.removeCallbacksAndMessages(null)
        worker.quitSafely()
        releaseWake()
        super.onDestroy()
    }

    // Worker thread from here on.

    private fun begin(flight: UsdtFlightStore.Flight) {
        polling = flight.key
        failures = 0
        holdWake(flight.deadline - System.currentTimeMillis())
        handler.removeCallbacks(poll)
        handler.post(poll)
    }

    /** In-process hand-off from the module when the service is already running. */
    internal fun resume(key: String, beat: Boolean) {
        val store = UsdtFlightStore(this)
        synchronized(UsdtFlightStore.LOCK) {
            val flight = store.load()
            if (flight == null || flight.key != key || !flight.following || !flight.bound ||
                flight.stage >= UsdtFlightLogic.PAID) return
            notifyStage(flight.stage, beat && flight.stage >= 0)
            begin(flight)
        }
    }

    private val poll = object : Runnable {
        override fun run() {
            val store = UsdtFlightStore(this@UsdtFlightService)
            val flight = synchronized(UsdtFlightStore.LOCK) { store.load() }
            if (flight == null || !flight.following) {
                finish(polling, Outcome.IDLE)
                return
            }
            // follow() switched checkouts; its resume() is already queued behind us.
            if (flight.key != polling) return
            val now = System.currentTimeMillis()
            if (now >= flight.deadline) { finish(flight.key, Outcome.IDLE); return }
            // Unbound (legacy) or a receipt that does not open under its binding: stop.
            val bound = flight.pin
            val capability = store.capability(flight)
            if (bound == null || capability == null) { finish(flight.key, Outcome.IDLE); return }
            val seen = fetch(flight, capability, bound)
            // The checkout may have been replaced while the request was in flight.
            val replaced = synchronized(UsdtFlightStore.LOCK) { store.load()?.key != flight.key }
            if (replaced || flight.key != polling) return
            when (seen) {
                is UsdtFlightLogic.Observation.Status -> {
                    failures = 0
                    val stage = seen.checkout.stage
                    var terminal = false
                    synchronized(UsdtFlightStore.LOCK) {
                        val latest = store.load()
                        // The reply was checked against `bound`; the record must still carry it.
                        if (latest?.key != flight.key || !latest.following || latest.pin != bound) return
                        if (stage != null && store.advance(flight.key, stage)) {
                            if (stage >= UsdtFlightLogic.PAID) terminal = true else notifyStage(stage, beat = true)
                        }
                    }
                    if (terminal || (stage ?: 0) >= UsdtFlightLogic.PAID) {
                        showTerminal(this@UsdtFlightService, flight.key)
                        return
                    }
                    // Expired, cancelled or another closing status: stop without advancing.
                    if (stage == null) { finish(flight.key, Outcome.IDLE); return }
                }
                UsdtFlightLogic.Observation.Refused -> { finish(flight.key, Outcome.IDLE); return }
                UsdtFlightLogic.Observation.Unavailable -> {
                    if (++failures >= UsdtFlightLogic.MAX_FAILURES) { finish(flight.key, Outcome.IDLE); return }
                }
            }
            handler.postDelayed(this, UsdtFlightLogic.nextDelayMs(now - flight.startedAt, failures))
        }
    }

    private fun fetch(flight: UsdtFlightStore.Flight, capability: String, bound: UsdtFlightLogic.Pin): UsdtFlightLogic.Observation {
        val url = UsdtFlightLogic.endpoint(flight.endpoint) ?: return UsdtFlightLogic.Observation.Refused
        val request = Request.Builder().url(url)
            .header("Accept", "application/json")
            .post(UsdtFlightLogic.requestBody(capability).toRequestBody(JSON))
            .build()
        return try {
            client.newCall(request).execute().use { response ->
                // Redirects are disabled; a 3xx or a rewritten URL is never followed.
                if (response.code != 200 || response.request.url != url || response.priorResponse != null) {
                    return UsdtFlightLogic.Observation.Unavailable
                }
                val source = response.body?.source() ?: return UsdtFlightLogic.Observation.Unavailable
                if (source.request(UsdtFlightLogic.MAX_BODY_BYTES + 1)) return UsdtFlightLogic.Observation.Unavailable
                UsdtFlightLogic.parse(source.readUtf8(), capability, flight.amountMinor, bound)
            }
        } catch (e: Exception) {
            UsdtFlightLogic.Observation.Unavailable
        }
    }

    private fun notifyStage(stage: Int, beat: Boolean) {
        manager(this).notify(UsdtFlightNotification.ID,
            UsdtFlightNotification.build(this, stage, ongoing = true, animate = beat, stoppable = true))
    }

    private fun finish(key: String?, outcome: Outcome) {
        val currentKey = synchronized(UsdtFlightStore.LOCK) { UsdtFlightStore(this).load()?.key }
        if (key != null && currentKey != key) return
        handler.removeCallbacksAndMessages(null)
        polling = null
        if (active?.get() === this) active = null
        val store = UsdtFlightStore(this)
        synchronized(UsdtFlightStore.LOCK) {
            val flight = store.load()
            // A null key (notification Stop, system timeout) means the current flight.
            val target = key ?: flight?.key
            val mine = target != null && flight?.key == target
            if (mine) store.retire(target!!)
            val stage = if (mine) flight!!.stage else UsdtFlightLogic.AWAITING
            when {
                outcome == Outcome.DETACH || stage >= UsdtFlightLogic.PAID -> stopForeground(STOP_FOREGROUND_DETACH)
                outcome == Outcome.IDLE && stage >= UsdtFlightLogic.DETECTED -> {
                    stopForeground(STOP_FOREGROUND_DETACH)
                    manager(this).notify(UsdtFlightNotification.ID, UsdtFlightNotification.build(
                        this, stage, ongoing = false, animate = false, stoppable = false, idle = true))
                }
                else -> stopForeground(STOP_FOREGROUND_REMOVE)
            }
        }
        releaseWake()
        stopSelf()
    }

    // Handler.postDelayed uses uptime, which stops in deep sleep. A partial wake
    // lock, bounded by the follow's deadline, keeps the locked poll on schedule.
    private fun holdWake(ms: Long) {
        if (ms <= 0) return
        val lock = wakeLock ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "flash_mobile:usdt-flight")
            .also { it.setReferenceCounted(false); wakeLock = it }
        lock.acquire(minOf(ms, UsdtFlightLogic.BOUND_MS))
    }

    private fun releaseWake() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    companion object {
        private const val ACTION_START = "com.lnflash.usdt.FOLLOW"
        private const val ACTION_STOP = "com.lnflash.usdt.STOP"
        private const val EXTRA_KEY = "key"
        private const val EXTRA_BEAT = "beat"
        private val JSON = "application/json".toMediaType()
        // Service restarts share this stateless client. OkHttp closes idle TLS sockets off the UI thread.
        private val client = OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false).cache(null)
            .callTimeout(20, TimeUnit.SECONDS).build()
        @Volatile private var active: WeakReference<UsdtFlightService>? = null

        private fun manager(ctx: Context) = ctx.getSystemService(NotificationManager::class.java)

        /** Called by the module from the foreground app with the saved sale's
         *  binding (merchant wallet, Ethereum address and network). Throws on
         *  invalid input, a changed binding, or when the system refuses the
         *  foreground service. */
        fun follow(ctx: Context, key: String, amountMinor: Long, stage: Int, capability: String, endpoint: String,
                   pin: UsdtFlightLogic.Pin) {
            val app = ctx.applicationContext
            val store = UsdtFlightStore(app)
            val result = synchronized(UsdtFlightStore.LOCK) {
                store.follow(key, amountMinor, stage, capability, endpoint, pin, System.currentTimeMillis())
            }
            when (result) {
                UsdtFlightStore.Follow.STALE -> return
                UsdtFlightStore.Follow.UNCHANGED -> if (active?.get()?.polling != key) start(app, key, beat = false)
                UsdtFlightStore.Follow.RESUMED, UsdtFlightStore.Follow.ADVANCED -> {
                    if (stage >= UsdtFlightLogic.PAID) {
                        showTerminal(app, key)
                    } else {
                        start(app, key, beat = result == UsdtFlightStore.Follow.ADVANCED)
                    }
                }
            }
        }

        /** Stop this wallet’s follow when dismissed or signed out. */
        fun stop(ctx: Context, key: String) {
            val app = ctx.applicationContext
            val store = UsdtFlightStore(app)
            synchronized(UsdtFlightStore.LOCK) {
                val flight = store.load()
                if (flight?.key != key) return
                // Retire now, so a request already in flight cannot publish after sign-out.
                store.retire(key)
                manager(app).cancel(UsdtFlightNotification.ID)
                val service = active?.get()
                if (service != null) {
                    service.handler.post { service.finish(key, Outcome.REMOVE) }
                }
            }
        }

        private fun start(app: Context, key: String, beat: Boolean) {
            val running = active?.get()
            if (running != null) {
                running.handler.post { running.resume(key, beat) }
                return
            }
            val intent = Intent(app, UsdtFlightService::class.java)
                .setAction(ACTION_START).putExtra(EXTRA_KEY, key).putExtra(EXTRA_BEAT, beat)
            if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(intent) else app.startService(intent)
        }

        /** The terminal flower, exactly once per checkout, whichever path saw PAID. */
        internal fun showTerminal(ctx: Context, key: String) {
            val app = ctx.applicationContext
            val store = UsdtFlightStore(app)
            val manager = manager(app)
            val beat = Build.VERSION.SDK_INT >= 28
            val claimed = synchronized(UsdtFlightStore.LOCK) {
                val claimed = store.claimTerminal(key)
                if (claimed) {
                    manager.notify(UsdtFlightNotification.ID, UsdtFlightNotification.build(
                        app, UsdtFlightLogic.PAID, ongoing = beat, animate = true, stoppable = false,
                        timeoutMs = if (beat) 300_000L else 0L))
                }
                store.retire(key)
                claimed
            }
            active?.get()?.let { service -> service.handler.post { service.finish(key, Outcome.DETACH) } }
            if (!claimed || !beat) return
            // Let SystemUI render the final flower before releasing the ongoing slot.
            Handler(Looper.getMainLooper()).postDelayed({
                val sameFinal = synchronized(UsdtFlightStore.LOCK) {
                    store.load()?.let { it.key == key && it.terminalShown } == true
                }
                if (sameFinal && manager.activeNotifications.any { it.id == UsdtFlightNotification.ID && it.tag == null }) {
                    manager.notify(UsdtFlightNotification.ID, UsdtFlightNotification.build(
                        app, UsdtFlightLogic.PAID, ongoing = false, animate = false, stoppable = false))
                }
            }, 2400)
        }

        internal fun stopIntent(ctx: Context, key: String?): PendingIntent =
            PendingIntent.getService(ctx, 43, Intent(ctx, UsdtFlightService::class.java)
                .setAction(ACTION_STOP).putExtra(EXTRA_KEY, key),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
}

/**
 * Public lock screen view for a USDT flight: the Bitcoin flight's bird, flowers
 * and channel, on two flowers. No amount, account, address or receipt.
 */
internal object UsdtFlightNotification {
    const val ID = 43
    private val images = intArrayOf(R.id.flight_usdt_image_0, R.id.flight_usdt_image_1)
    private val flowers = intArrayOf(R.drawable.flight_flower_0, R.drawable.flight_flower_3)
    private val birds = intArrayOf(R.drawable.flight_play_0, R.drawable.flight_play_3)
    private val restingBirds = intArrayOf(R.drawable.flight_perch_0, R.drawable.flight_perch_3)

    fun title(stage: Int) = when (stage) {
        UsdtFlightLogic.DETECTED -> "Payment detected"
        UsdtFlightLogic.PAID -> "Paid"
        else -> "Awaiting payment"
    }

    fun detail(stage: Int, idle: Boolean) = when {
        idle -> "Open Flash to check this payment"
        stage == UsdtFlightLogic.DETECTED -> "Seen on Ethereum"
        stage == UsdtFlightLogic.PAID -> "In your Flash account"
        else -> "USDT on Ethereum"
    }

    private fun view(ctx: Context, stage: Int, title: String, detail: String, expanded: Boolean, animate: Boolean) =
        RemoteViews(ctx.packageName, if (expanded) R.layout.payment_flight_usdt_expanded else R.layout.payment_flight_usdt_compact).apply {
            setTextViewText(R.id.flight_title, title)
            if (expanded) setTextViewText(R.id.flight_detail, detail)
            images.forEachIndexed { index, view ->
                setImageViewResource(view, when {
                    index != stage -> flowers[index]
                    animate -> birds[index]
                    else -> restingBirds[index]
                })
                setInt(view, "setImageAlpha", if (index <= stage) 255 else 175)
            }
        }

    fun build(ctx: Context, stage: Int, ongoing: Boolean, animate: Boolean, stoppable: Boolean,
              idle: Boolean = false, timeoutMs: Long = 0L): Notification {
        val manager = ctx.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(PaymentFlightModule.CHANNEL, "On-chain payments",
                NotificationManager.IMPORTANCE_DEFAULT).apply {
                setSound(null, null)
                enableVibration(false)
            })
        }
        val title = title(stage)
        val detail = detail(stage, idle)
        val builder = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, PaymentFlightModule.CHANNEL) else Notification.Builder(ctx))
            .setSmallIcon(R.drawable.ic_flight_notification).setContentTitle(title)
            .setShowWhen(false).setOnlyAlertOnce(true).setOngoing(ongoing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentText(detail).setColor(Color.rgb(22, 110, 86))
            .setStyle(Notification.DecoratedCustomViewStyle())
            .setCustomContentView(view(ctx, stage, title, detail, expanded = false, animate = animate))
            .setCustomBigContentView(view(ctx, stage, title, detail, expanded = true, animate = animate))
        if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
            builder.setContentIntent(PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        }
        if (stoppable) {
            val stop = UsdtFlightService.stopIntent(ctx, null)
            builder.addAction(Notification.Action.Builder(null, "Stop following", stop).build())
            // Android 14+ lets users swipe a foreground notification away: stop too.
            builder.setDeleteIntent(stop)
        }
        if (timeoutMs > 0) builder.setTimeoutAfter(timeoutMs)
        if (ongoing && Build.VERSION.SDK_INT >= 36) builder.extras.putBoolean("android.requestPromotedOngoing", true)
        return builder.build()
    }
}
