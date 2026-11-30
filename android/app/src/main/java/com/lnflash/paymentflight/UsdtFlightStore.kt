package com.lnflash.paymentflight

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Durable, monotonic state for the single followed USDT checkout. Every write is
 * a synchronous commit, so a process death never replays an earlier stage.
 *
 * The receipt capability is sealed with a non-exportable Android Keystore key
 * (AES-GCM) in app-private, non-backed-up storage. The associated data binds it
 * to the correlation key, the requested amount and the merchant wallet, address
 * and network the foreground app enrolled with, so a restored follow opens only
 * with exactly that binding. It is wiped as soon as the follow ends. The key
 * needs no user authentication, so the service can read it while the phone is
 * locked (after first unlock).
 *
 * A record written before enrolment carried a binding ([BINDING] absent) is
 * unbound: [Flight.pin] is null, it never polls, advances or shows Paid, and it
 * is replaced only by a fresh foreground follow.
 *
 * Callers hold [LOCK] around any read-modify-write and the publication that
 * depends on it.
 */
internal class UsdtFlightStore(ctx: Context) {
    companion object {
        val LOCK = Any()
        private const val PREFS = "usdt-flight-v1"
        private const val ALIAS = "mobile_usdt_flight_v1"
        private const val SEEN_LIMIT = 32
        /** Schema marker for records whose binding came from the foreground app. */
        private const val BINDING = 2
        private const val AAD_DOMAIN = "flash.pos.usdt-flight.binding.v2"
    }

    data class Flight(
        val key: String, val stage: Int, val amountMinor: Long, val endpoint: String,
        val startedAt: Long, val deadline: Long,
        /** The enrolled binding; null for a legacy, unbound record. */
        val pin: UsdtFlightLogic.Pin?,
        val following: Boolean, val terminalShown: Boolean,
    ) {
        val bound get() = pin != null
    }

    enum class Follow {
        /** Older than what is already recorded, or the checkout already finished. */
        STALE,
        /** Same stage, already following. */
        UNCHANGED,
        /** Following (re)started without a new stage: no flutter. */
        RESUMED,
        /** A new, later stage: flutter. */
        ADVANCED,
    }

    private val prefs = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun load(): Flight? {
        val key = prefs.getString("key", null) ?: return null
        val endpoint = prefs.getString("endpoint", null) ?: return null
        // Legacy records pinned "wallet"/"address"/"network" from the first poll.
        // Those are never trusted: only a binding enrolled by the foreground app,
        // under the current schema marker, counts.
        val pin = if (prefs.getInt("binding", 0) == BINDING) UsdtFlightLogic.binding(
            prefs.getString("boundWallet", null), prefs.getString("boundAddress", null),
            prefs.getString("boundNetwork", null)) else null
        return Flight(
            key, prefs.getInt("stage", UsdtFlightLogic.AWAITING), prefs.getLong("amount", 0), endpoint,
            prefs.getLong("started", 0), prefs.getLong("deadline", 0), pin,
            prefs.contains("cap"), prefs.getBoolean("terminal", false),
        )
    }

    /** Enrol or refresh a follow from the foreground app. Throws when the same
     *  checkout arrives with a different amount, binding or receipt. */
    fun follow(key: String, amountMinor: Long, stage: Int, capability: String, endpoint: String,
               pin: UsdtFlightLogic.Pin, now: Long): Follow {
        require(UsdtFlightLogic.validKey(key) && UsdtFlightLogic.endpoint(endpoint) != null &&
            UsdtFlightLogic.keyFor(endpoint, capability) == key && UsdtFlightLogic.validAmount(amountMinor) &&
            stage in UsdtFlightLogic.AWAITING..UsdtFlightLogic.PAID)
        require(UsdtFlightLogic.validReceipt(capability) && UsdtFlightLogic.binding(pin.wallet, pin.address, pin.network) == pin)
        val current = load()
        val same = current?.key == key
        if (same && current!!.amountMinor != amountMinor) throw IllegalArgumentException("Amount changed")
        if (same && current!!.bound && current.pin != pin) throw IllegalArgumentException("Checkout changed")
        // A live, bound follow of this checkout continues only if its sealed
        // receipt opens under this exact binding and is this receipt.
        val restored = if (same && current!!.following && current.bound) capability(current) else null
        if (restored != null && restored != capability) throw IllegalArgumentException("Receipt changed")
        val remembered = if (same) current!!.stage else seen()[key]
        if (remembered != null && (stage < remembered || remembered >= UsdtFlightLogic.PAID)) return Follow.STALE
        if (restored != null) {
            if (stage == current!!.stage) return Follow.UNCHANGED
            check(prefs.edit().putInt("stage", stage).commit())
            return Follow.ADVANCED
        }
        // New checkout, a re-follow of an ended one, or re-enrolment of a legacy
        // unbound record: fresh bound, and clear() drops any first-poll pin.
        val seen = seen()
        if (current != null) { seen.remove(current.key); seen[current.key] = current.stage }
        val sealed = seal(key, amountMinor, pin, capability)
        check(prefs.edit().clear()
            .putString("key", key).putInt("stage", stage).putLong("amount", amountMinor)
            .putString("endpoint", endpoint).putLong("started", now)
            .putLong("deadline", now + UsdtFlightLogic.BOUND_MS).putString("cap", sealed)
            .putInt("binding", BINDING).putString("boundWallet", pin.wallet)
            .putString("boundAddress", pin.address).putString("boundNetwork", pin.network)
            .putString("seen", encodeSeen(seen)).commit())
        return if (stage > (remembered ?: UsdtFlightLogic.AWAITING)) Follow.ADVANCED else Follow.RESUMED
    }

    /** Record a polled stage. True only when it is newer than the recorded one. */
    fun advance(key: String, stage: Int): Boolean {
        val current = load() ?: return false
        if (current.key != key || !current.following || !current.bound || stage <= current.stage) return false
        check(prefs.edit().putInt("stage", stage).commit())
        return true
    }

    /** True exactly once per checkout: the terminal flutter's permit. An
     *  unbound legacy record never earns it. */
    fun claimTerminal(key: String): Boolean {
        val current = load() ?: return false
        if (current.key != key || !current.bound || current.stage < UsdtFlightLogic.PAID || current.terminalShown) return false
        return prefs.edit().putBoolean("terminal", true).commit()
    }

    /** End following: wipe the capability, keep the stage for monotonicity. */
    fun retire(key: String) {
        val current = load() ?: return
        if (current.key != key || !current.following) return
        val seen = seen().apply { put(key, current.stage) }
        check(prefs.edit().remove("cap").putString("seen", encodeSeen(seen)).commit())
    }

    /** The sealed receipt, only for a bound flight and only if it opens under
     *  that flight's exact key, amount and binding. */
    fun capability(flight: Flight): String? = try {
        val pin = flight.pin
        if (pin == null) null else prefs.getString("cap", null)
            ?.let { open(flight.key, flight.amountMinor, pin, it) }
            ?.takeIf { UsdtFlightLogic.validReceipt(it) }
    } catch (e: Exception) { null }

    private fun aad(key: String, amountMinor: Long, pin: UsdtFlightLogic.Pin) =
        listOf(AAD_DOMAIN, key, amountMinor.toString(), pin.wallet, pin.address, pin.network)
            .joinToString("\n").toByteArray(Charsets.UTF_8)

    private fun seen(): LinkedHashMap<String, Int> {
        val out = LinkedHashMap<String, Int>()
        try {
            val array = JSONArray(prefs.getString("seen", "[]"))
            for (i in 0 until array.length()) {
                val pair = array.getJSONArray(i)
                val key = pair.getString(0)
                if (UsdtFlightLogic.validKey(key)) out[key] = pair.getInt(1)
            }
        } catch (e: Exception) { /* An unreadable history only forgets older checkouts. */ }
        return out
    }

    private fun encodeSeen(seen: LinkedHashMap<String, Int>): String {
        val array = JSONArray()
        seen.entries.toList().takeLast(SEEN_LIMIT).forEach { array.put(JSONArray().put(it.key).put(it.value)) }
        return array.toString()
    }

    private fun secret(): SecretKey {
        val keystore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keystore.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build())
        }.generateKey()
    }

    private fun seal(key: String, amountMinor: Long, pin: UsdtFlightLogic.Pin, capability: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secret())
        cipher.updateAAD(aad(key, amountMinor, pin))
        val sealed = cipher.doFinal(capability.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    private fun open(key: String, amountMinor: Long, pin: UsdtFlightLogic.Pin, sealed: String): String {
        val (iv, body) = sealed.split(":", limit = 2).map { Base64.decode(it, Base64.NO_WRAP) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, iv))
        cipher.updateAAD(aad(key, amountMinor, pin))
        return String(cipher.doFinal(body), Charsets.UTF_8)
    }
}
