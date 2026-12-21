package com.flash_pos

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** USB laboratory transport. Android enforces the shell-only permission in the manifest.
 * Bind one checkout first, so an old observation cannot advance another sale. */
class PreviewFlightReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (context.packageName != "com.flash_pos.preview") return
        val key = intent.getStringExtra("sale") ?: return
        val sats = intent.getLongExtra("sats", 0)
        if (!key.matches(Regex("[a-f0-9]{64}")) || sats !in 1..2100000000000000L) return
        val binding = context.getSharedPreferences("flight-lab-binding", Context.MODE_PRIVATE)
        when (intent.action) {
            "com.flash_pos.preview.BIND_FLIGHT" -> {
                binding.edit().putString("sale", key).putLong("sats", sats).apply()
                PaymentFlightModule.publish(context, key, sats, -1, 0)
            }
            "com.flash_pos.preview.UPDATE_FLIGHT" -> {
                if (binding.getString("sale", null) != key || binding.getLong("sats", 0) != sats) return
                val stage = intent.getIntExtra("stage", -2)
                val cents = intent.getIntExtra("cents", 0)
                if (stage !in 0..3 || cents < 0 || (stage != 3 && cents != 0)) return
                PaymentFlightModule.publish(context, key, sats, stage, cents)
            }
        }
    }
}
