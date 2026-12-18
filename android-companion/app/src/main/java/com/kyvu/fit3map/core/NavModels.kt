package com.kyvu.fit3map.core

import android.graphics.Bitmap
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable

@Serializable
data class WatchNavPayload(
    val eta: String = "Chờ chỉ dẫn...",
    val spd: Int = 0,
    val lim: Int = 0,
    val nlim: Int = 0,
    val ndist: String = "",
    val turn: String = "straight",
    val tdist: String = "-- m",
    val instr: String = "Tìm điểm đến hoặc mở Google Maps",
    val pan: Double = 0.0,
    val imgId: String = "",
    val imgFmt: String = "png",
)

data class RelaySettings(
    val relayUrl: String = DEFAULT_RELAY_URL,
    val roomId: String = DEFAULT_ROOM_ID,
    val relayToken: String = "",
    val mirrorEnabled: Boolean = true,
) {
    companion object {
        const val DEFAULT_RELAY_URL = "https://fit3-map-relay.fit3-map-relay.workers.dev"
        const val DEFAULT_ROOM_ID = "fit3-main"
    }
}

data class GpsSnapshot(
    val latitude: Double = 0.0,
    val longitude: Double = 0.0,
    val speedKmh: Int = 0,
    val bearingDeg: Float = 0f,
    val accuracyMeters: Float = 0f,
    val hasFix: Boolean = false,
    val updatedAtMs: Long = 0L,
)

data class CompanionUiState(
    val gpsRunning: Boolean = false,
    val listenerConnected: Boolean = false,
    val activeSourceApp: String = "",
    val activeRouteDest: String = "",
    val simulatingRoute: Boolean = false,
    val roadSegmentsLoaded: Int = 0,
    val gps: GpsSnapshot = GpsSnapshot(),
    val currentNav: WatchNavPayload = WatchNavPayload(),
    val previewBitmap: Bitmap? = null,
    val lastPngBytes: Int = 0,
    val lastPushStatus: String = "Chưa đẩy gói nào",
    val lastPushTimeMs: Long = 0L,
    val pushOkCount: Int = 0,
    val pushErrCount: Int = 0,
    val lastNotifDebug: String = "",
)

object LiveTelemetryBus {
    private val _uiState = MutableStateFlow(CompanionUiState())
    val uiState: StateFlow<CompanionUiState> = _uiState.asStateFlow()

    fun update(transform: (CompanionUiState) -> CompanionUiState) {
        _uiState.value = transform(_uiState.value)
    }

    fun updateGps(snapshot: GpsSnapshot) {
        update { st ->
            st.copy(
                gps = snapshot,
                currentNav = st.currentNav.copy(spd = snapshot.speedKmh),
            )
        }
    }

    fun updateGuidance(sourceApp: String, nav: WatchNavPayload) {
        update { st ->
            val mergedSpeed = if (nav.spd > 0) nav.spd else st.gps.speedKmh
            st.copy(
                activeSourceApp = sourceApp,
                currentNav = nav.copy(spd = mergedSpeed),
            )
        }
    }

    fun updateMapPreview(bitmap: Bitmap?, pngBytes: Int) {
        update { st ->
            st.copy(
                previewBitmap = bitmap,
                lastPngBytes = pngBytes,
            )
        }
    }

    fun recordPushResult(ok: Boolean, statusText: String) {
        update { st ->
            st.copy(
                lastPushStatus = statusText,
                lastPushTimeMs = System.currentTimeMillis(),
                pushOkCount = if (ok) st.pushOkCount + 1 else st.pushOkCount,
                pushErrCount = if (!ok) st.pushErrCount + 1 else st.pushErrCount,
            )
        }
    }
}
