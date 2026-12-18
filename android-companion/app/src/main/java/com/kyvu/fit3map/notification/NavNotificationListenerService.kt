package com.kyvu.fit3map.notification

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.kyvu.fit3map.core.LiveTelemetryBus
import com.kyvu.fit3map.core.RelayConfigStore
import com.kyvu.fit3map.relay.RelayUploader

class NavNotificationListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        LiveTelemetryBus.update { it.copy(listenerConnected = true) }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        LiveTelemetryBus.update { it.copy(listenerConnected = false) }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (!NotificationNavParser.isSupportedPackage(pkg)) return

        val cfg = RelayConfigStore.load(applicationContext)
        if (!cfg.mirrorEnabled) return

        val extras = sbn.notification?.extras ?: return
        val rawTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TITLE_BIG)?.toString()
            ?: ""
        val raw = RawNavNotification(
            packageName = pkg,
            title = rawTitle,
            text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty(),
            subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString().orEmpty(),
            bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty(),
            isOngoing = sbn.isOngoing,
        )
        LiveTelemetryBus.update {
            it.copy(lastNotifDebug = "${NotificationNavParser.sourceLabel(pkg)}: ${raw.title} | ${raw.text}".take(90))
        }

        // If user is running built-in OSRM route, don't let external notifications overwrite it
        if (com.kyvu.fit3map.navigation.ActiveNavigationEngine.isRouteActive()) return

        val currentSpeed = LiveTelemetryBus.uiState.value.gps.speedKmh
        val parsed = NotificationNavParser.parse(raw, currentSpeed) ?: return

        val existingImgId = LiveTelemetryBus.uiState.value.currentNav.imgId
        val merged = parsed.copy(imgId = existingImgId, imgFmt = "png")
        LiveTelemetryBus.updateGuidance(NotificationNavParser.sourceLabel(pkg), merged)
        RelayUploader.pushStateAsync(applicationContext, merged, force = false)
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (!NotificationNavParser.isSupportedPackage(pkg)) return
        if (!sbn.isOngoing) return

        LiveTelemetryBus.update { st ->
            if (st.activeSourceApp == NotificationNavParser.sourceLabel(pkg)) {
                st.copy(activeSourceApp = "")
            } else {
                st
            }
        }
    }
}
