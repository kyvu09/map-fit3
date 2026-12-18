package com.kyvu.fit3map.relay

import android.content.Context
import com.kyvu.fit3map.core.LiveTelemetryBus
import com.kyvu.fit3map.core.RelayConfigStore
import com.kyvu.fit3map.core.WatchNavPayload
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

object RelayUploader {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val json = Json { encodeDefaults = true }
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val binMedia = "application/octet-stream".toMediaType()

    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .writeTimeout(8, TimeUnit.SECONDS)
        .build()

    private val lastPushMs = AtomicLong(0L)
    @Volatile
    private var lastSignature: String = ""

    fun pushStateAsync(context: Context, payload: WatchNavPayload, force: Boolean = false) {
        val now = System.currentTimeMillis()
        val sig = "${payload.turn}|${payload.tdist}|${payload.instr}|${payload.eta}|${payload.spd}|${payload.lim}"
        val elapsed = now - lastPushMs.get()
        if (!force && sig == lastSignature && elapsed < 4000L) {
            return
        }
        if (!force && elapsed < 1100L) {
            return
        }
        lastPushMs.set(now)
        lastSignature = sig

        val cfg = RelayConfigStore.load(context)
        val base = cfg.relayUrl.trim().trimEnd('/')
        if (!base.startsWith("https://")) {
            LiveTelemetryBus.recordPushResult(false, "URL phải bắt đầu bằng https://")
            return
        }

        scope.launch {
            try {
                val roomEnc = URLEncoder.encode(cfg.roomId, "UTF-8")
                val url = "$base/push/state?room=$roomEnc"
                val bodyStr = json.encodeToString(WatchNavPayload.serializer(), payload)
                val reqBuilder = Request.Builder()
                    .url(url)
                    .post(bodyStr.toRequestBody(jsonMedia))
                if (cfg.relayToken.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer ${cfg.relayToken}")
                }
                client.newCall(reqBuilder.build()).execute().use { resp ->
                    if (resp.isSuccessful) {
                        LiveTelemetryBus.recordPushResult(true, "HTTP ${resp.code} · ${bodyStr.length} B")
                    } else {
                        LiveTelemetryBus.recordPushResult(false, "HTTP ${resp.code}")
                    }
                }
            } catch (e: Exception) {
                LiveTelemetryBus.recordPushResult(false, "Lỗi mạng: ${e.message ?: e.javaClass.simpleName}")
            }
        }
    }

    fun pushPngMapAsync(context: Context, frameId: String, pngBytes: ByteArray) {
        val cfg = RelayConfigStore.load(context)
        val base = cfg.relayUrl.trim().trimEnd('/')
        if (!base.startsWith("https://") || pngBytes.isEmpty()) return

        scope.launch {
            try {
                val roomEnc = URLEncoder.encode(cfg.roomId, "UTF-8")
                val idEnc = URLEncoder.encode(frameId, "UTF-8")
                val url = "$base/push/map?room=$roomEnc&id=$idEnc&fmt=png"
                val reqBuilder = Request.Builder()
                    .url(url)
                    .post(pngBytes.toRequestBody(binMedia))
                if (cfg.relayToken.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer ${cfg.relayToken}")
                }
                client.newCall(reqBuilder.build()).execute().use { resp ->
                    if (resp.isSuccessful) {
                        LiveTelemetryBus.recordPushResult(true, "MAP PNG OK (${pngBytes.size} B)")
                    } else {
                        LiveTelemetryBus.recordPushResult(false, "MAP HTTP ${resp.code}")
                    }
                }
            } catch (e: Exception) {
                LiveTelemetryBus.recordPushResult(false, "MAP lỗi: ${e.message ?: "network"}")
            }
        }
    }

    fun sendTestPulse(context: Context) {
        val testPayload = WatchNavPayload(
            eta = "6 phút · 2.4 km · 15:12",
            spd = 45,
            lim = 50,
            nlim = 40,
            ndist = "220 m",
            turn = "right",
            tdist = "140 m",
            instr = "Rẽ phải vào Phố Tràng Tiền",
            pan = 0.35,
        )
        LiveTelemetryBus.updateGuidance("Test Pulse", testPayload)
        pushStateAsync(context, testPayload, force = true)
    }
}
