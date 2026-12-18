package com.kyvu.fit3map.core

import android.content.Context

object RelayConfigStore {
    private const val PREF_NAME = "fit3_map_companion_prefs"
    private const val KEY_URL = "relay_url"
    private const val KEY_ROOM = "room_id"
    private const val KEY_TOKEN = "relay_token"
    private const val KEY_MIRROR = "mirror_enabled"

    fun load(context: Context): RelaySettings {
        val prefs = context.applicationContext.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        return RelaySettings(
            relayUrl = prefs.getString(KEY_URL, RelaySettings.DEFAULT_RELAY_URL)
                ?.trim().orEmpty().ifEmpty { RelaySettings.DEFAULT_RELAY_URL },
            roomId = prefs.getString(KEY_ROOM, RelaySettings.DEFAULT_ROOM_ID)
                ?.trim().orEmpty().ifEmpty { RelaySettings.DEFAULT_ROOM_ID },
            relayToken = prefs.getString(KEY_TOKEN, "")?.trim().orEmpty(),
            mirrorEnabled = prefs.getBoolean(KEY_MIRROR, true),
        )
    }

    fun save(context: Context, settings: RelaySettings) {
        val prefs = context.applicationContext.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_URL, settings.relayUrl.trim().trimEnd('/'))
            .putString(KEY_ROOM, settings.roomId.trim().ifEmpty { RelaySettings.DEFAULT_ROOM_ID })
            .putString(KEY_TOKEN, settings.relayToken.trim())
            .putBoolean(KEY_MIRROR, settings.mirrorEnabled)
            .apply()
    }
}
