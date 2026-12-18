package com.kyvu.fit3map.location

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.kyvu.fit3map.core.GpsSnapshot
import com.kyvu.fit3map.core.LiveTelemetryBus
import com.kyvu.fit3map.relay.RelayUploader
import com.kyvu.fit3map.ui.MainActivity
import kotlin.math.roundToInt

class GpsForegroundService : Service(), LocationListener {

    private var locationManager: LocationManager? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        startForeground(NOTIF_ID, buildNotification("Đang chạy GPS nền gửi sang Watch Fit 3"))
        startLocationUpdates()
        LiveTelemetryBus.update { it.copy(gpsRunning = true) }
        return START_STICKY
    }

    override fun onDestroy() {
        stopLocationUpdates()
        LiveTelemetryBus.update { it.copy(gpsRunning = false) }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startLocationUpdates() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return
        locationManager = lm
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 1f, this)
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3000L, 5f, this)
            }
            lm.getLastKnownLocation(LocationManager.GPS_PROVIDER)?.let { onLocationChanged(it) }
        } catch (_: SecurityException) {
            // Ignored if permission revoked
        }
    }

    private fun stopLocationUpdates() {
        try {
            locationManager?.removeUpdates(this)
        } catch (_: Exception) {
            // Ignore
        }
        locationManager = null
    }

    override fun onLocationChanged(location: Location) {
        val speedKmh = if (location.hasSpeed()) {
            (location.speed * 3.6f).roundToInt().coerceIn(0, 220)
        } else {
            0
        }
        val snap = GpsSnapshot(
            latitude = location.latitude,
            longitude = location.longitude,
            speedKmh = speedKmh,
            bearingDeg = if (location.hasBearing()) location.bearing else 0f,
            accuracyMeters = location.accuracy,
            hasFix = true,
            updatedAtMs = System.currentTimeMillis(),
        )
        LiveTelemetryBus.updateGps(snap)
        com.kyvu.fit3map.navigation.ActiveNavigationEngine.onLiveGpsUpdate(applicationContext, snap)

        if (!com.kyvu.fit3map.navigation.ActiveNavigationEngine.isRouteActive()) {
            val currentNav = LiveTelemetryBus.uiState.value.currentNav
            RelayUploader.pushStateAsync(applicationContext, currentNav, force = false)
        }
    }

    @Deprecated("Deprecated in Android API")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Fit3 Map Live GPS",
                NotificationManager.IMPORTANCE_LOW,
            )
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Fit3 Map Companion")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setOngoing(true)
            .setContentIntent(pi)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "fit3_map_gps_channel"
        private const val NOTIF_ID = 301
        const val ACTION_START = "com.kyvu.fit3map.ACTION_START_GPS"
        const val ACTION_STOP = "com.kyvu.fit3map.ACTION_STOP_GPS"

        fun start(context: Context) {
            val i = Intent(context, GpsForegroundService::class.java).apply { action = ACTION_START }
            ContextCompat.startForegroundService(context, i)
        }

        fun stop(context: Context) {
            val i = Intent(context, GpsForegroundService::class.java).apply { action = ACTION_STOP }
            context.startService(i)
        }
    }
}
