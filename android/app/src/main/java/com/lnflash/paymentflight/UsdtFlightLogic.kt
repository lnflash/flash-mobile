package com.lnflash.paymentflight

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Pure rules for following one USDT checkout. Uses only OkHttp's HttpUrl and
 * org.json (add `testImplementation "org.json:json"` to run on a plain JVM).
 *
 * The receipt id is a bearer capability for a single receive-only checkout. It
 * is only ever sent, inside this fixed query, to the fixed endpoint below.
 */
object UsdtFlightLogic {
    const val AWAITING = -1
    const val DETECTED = 0
    const val PAID = 1
    const val MAX_MINOR = 1_000_000_000_000_000L

    /** A follow lasts at most this long from the user's tap. */
    const val BOUND_MS = 30 * 60_000L
    /** Consecutive unavailable polls before the follow ends. */
    const val MAX_FAILURES = 30
    const val MAX_BODY_BYTES = 65_536L

    const val QUERY = "query PosUsdtCheckoutStatus(\$id: String!) { posUsdtCheckoutStatus(id: \$id) " +
        "{ errors { message } checkout { id recipientWalletId address network status amountMinor } } }"

    private val KEY = Regex("[a-f0-9]{64}")
    private val RECEIPT = Regex("[A-Za-z0-9_-]{16,256}")
    private val WALLET = Regex("[A-Za-z0-9_-]{1,128}")
    private val ADDRESS = Regex("0x[0-9a-fA-F]{40}")
    /** USDT checkouts are Ethereum mainnet ERC-20 only. */
    const val NETWORK = "ETHEREUM"
    private val DIGITS = Regex("[0-9]{1,16}")

    fun validKey(key: String) = KEY.matches(key)
    fun validReceipt(id: String) = RECEIPT.matches(id)
    fun validAmount(minor: Long) = minor in 1..MAX_MINOR

    fun stageOf(status: String): Int? = when (status) {
        "AWAITING_PAYMENT" -> AWAITING
        "DETECTED" -> DETECTED
        "PAID" -> PAID
        else -> null
    }

    /** Exact Flash origins; no redirects, alternate ports, userinfo or arbitrary paths. */
    fun endpoint(raw: String): HttpUrl? = when (raw) {
        "https://api.flashapp.me/graphql", "https://api.test.flashapp.me/graphql" -> raw.toHttpUrlOrNull()
        else -> null
    }

    fun keyFor(endpoint: String, receipt: String): String =
        java.security.MessageDigest.getInstance("SHA-256")
            .digest("flash.pos.usdt-flight.v1\n${endpoint}\n${receipt}".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    fun requestBody(receipt: String): String =
        JSONObject().put("query", QUERY).put("variables", JSONObject().put("id", receipt)).toString()

    /** The checkout's identity, known by the foreground app from its saved,
     *  Flash-verified sale. Address is normalised to lowercase hex. */
    data class Pin(val wallet: String, val address: String, val network: String)
    data class Checkout(val pin: Pin, val status: String, val stage: Int?)

    /** A well-formed binding, or null. Only [NETWORK] is accepted. */
    fun binding(wallet: String?, address: String?, network: String?): Pin? {
        if (wallet == null || address == null || network == null ||
            !WALLET.matches(wallet) || !ADDRESS.matches(address) || network != NETWORK) return null
        return Pin(wallet, address.lowercase(Locale.ROOT), network)
    }

    sealed class Observation {
        /** A verified status for exactly this checkout. `stage` is null for a
         *  status outside the three tracked ones (for example an expiry). */
        data class Status(val checkout: Checkout) : Observation()
        /** Transient: retry with backoff. */
        object Unavailable : Observation()
        /** The server answered for something other than this checkout. Stop. */
        object Refused : Observation()
    }

    /** Verify a status reply against the followed checkout. Every reply must
     *  carry exactly the receipt id, requested amount, merchant wallet, address
     *  and network the foreground app enrolled with. Nothing is learned from a
     *  poll: the identity is never taken from the server's first answer. */
    fun parse(body: String, receipt: String, amountMinor: Long, bound: Pin): Observation {
        val root = try { JSONObject(body) } catch (e: Exception) { return Observation.Unavailable }
        if (nonEmpty(root.opt("errors"))) return Observation.Unavailable
        val payload = root.optJSONObject("data")?.optJSONObject("posUsdtCheckoutStatus")
            ?: return Observation.Unavailable
        if (nonEmpty(payload.opt("errors"))) return Observation.Unavailable
        val checkout = payload.optJSONObject("checkout") ?: return Observation.Unavailable
        val id = text(checkout, "id")
        val wallet = text(checkout, "recipientWalletId")
        val address = text(checkout, "address")
        val network = text(checkout, "network")
        val status = text(checkout, "status")
        val amount = minor(checkout.opt("amountMinor"))
        // The checkout's amount must equal the requested amount before any stage,
        // PAID included, is accepted.
        if (id != receipt || amount != amountMinor || status == null) return Observation.Refused
        val pin = binding(wallet, address, network) ?: return Observation.Refused
        if (pin != bound) return Observation.Refused
        return Observation.Status(Checkout(pin, status, stageOf(status)))
    }

    /** Polling cadence: brisk while a customer is likely paying, then calmer,
     *  with exponential backoff on failure. */
    fun nextDelayMs(elapsedMs: Long, failures: Int): Long {
        val base = if (elapsedMs < 120_000L) 5_000L else 10_000L
        if (failures <= 0) return base
        return minOf(60_000L, base shl minOf(failures, 4))
    }

    private fun nonEmpty(errors: Any?) = errors is JSONArray && errors.length() > 0

    private fun text(obj: JSONObject, name: String): String? = obj.opt(name) as? String

    private fun minor(value: Any?): Long? = when (value) {
        is Int -> value.toLong()
        is Long -> value
        is String -> if (DIGITS.matches(value)) value.toLong() else null
        else -> null
    }?.takeIf { validAmount(it) }
}
