package com.lnflash.paymentflight

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class UsdtFlightLogicTest {
    private val receipt = "f".repeat(64)
    private val pin = UsdtFlightLogic.Pin("wallet-1", "0x" + "a".repeat(40), "ETHEREUM")
    private val endpoint = "https://api.test.flashapp.me/graphql"

    private fun reply(status: String, alter: (JSONObject.() -> Unit)? = null): String {
        val checkout = JSONObject().put("id", receipt).put("recipientWalletId", pin.wallet)
            .put("address", pin.address).put("network", pin.network).put("amountMinor", 125)
            .put("status", status)
        alter?.invoke(checkout)
        return JSONObject().put("data", JSONObject().put("posUsdtCheckoutStatus",
            JSONObject().put("checkout", checkout))).toString()
    }

    @Test fun onlyTheBoundCreditCanShowPaid() {
        for ((status, stage) in listOf("AWAITING_PAYMENT" to -1, "DETECTED" to 0, "PAID" to 1)) {
            val observed = UsdtFlightLogic.parse(reply(status), receipt, 125, pin)
            assertEquals(stage, (observed as UsdtFlightLogic.Observation.Status).checkout.stage)
        }
        val mutations: List<JSONObject.() -> Unit> = listOf(
            { put("amountMinor", 124) }, { put("recipientWalletId", "other") },
            { put("address", "0x" + "b".repeat(40)) }, { put("network", "OTHER") }, { put("id", "e".repeat(64)) }
        )
        for (change in mutations) {
            assertSame(UsdtFlightLogic.Observation.Refused,
                UsdtFlightLogic.parse(reply("PAID", change), receipt, 125, pin))
        }
    }

    @Test fun differentOriginsNeverShareTheSameFollow() {
        assertNotEquals(UsdtFlightLogic.keyFor(endpoint, receipt),
            UsdtFlightLogic.keyFor("https://api.flashapp.me/graphql", receipt))
        assertEquals(64, UsdtFlightLogic.keyFor(endpoint, receipt).length)
        assertNotNull(UsdtFlightLogic.endpoint(endpoint))
        assertNull(UsdtFlightLogic.endpoint("http://127.0.0.1/graphql"))
        assertNull(UsdtFlightLogic.endpoint("https://api.test.flashapp.me/graphql?x=1"))
    }
}
