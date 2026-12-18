package com.kyvu.fit3map.notification

import com.kyvu.fit3map.core.WatchNavPayload
import java.util.Locale
import kotlin.math.roundToInt

data class RawNavNotification(
    val packageName: String,
    val title: String,
    val text: String,
    val subText: String,
    val bigText: String,
    val isOngoing: Boolean,
)

/**
 * Parses turn-by-turn notifications from Google Maps, Vietmap Live, and Petal Maps
 * into the compact WatchNavPayload expected by Huawei Watch Fit 3.
 */
object NotificationNavParser {
    const val PKG_GOOGLE_MAPS = "com.google.android.apps.maps"
    const val PKG_PETAL_MAPS = "com.huawei.maps.app"
    const val PKG_VIETMAP_LIVE = "vn.vietmap.live"
    const val PKG_VIETMAP_S2 = "vn.vietmap.s2"

    private val distanceRegex = Regex(
        """(\d+(?:[.,]\d+)?)\s*(km|m)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val etaClockRegex = Regex("""\b(\d{1,2}:\d{2})\b""")
    private val speedLimitRegex = Regex(
        """(?:tốc độ|giới hạn|limit|max)\s*[:\-]?\s*(\d{2,3})\s*(?:km/h)?""",
        RegexOption.IGNORE_CASE,
    )
    private val leadingDistRegex = Regex(
        """^\s*\d+(?:[.,]\d+)?\s*(?:km|m)\s*[·\-–:•]?\s*""",
        RegexOption.IGNORE_CASE,
    )

    fun isSupportedPackage(pkg: String): Boolean {
        if (pkg == PKG_GOOGLE_MAPS || pkg == PKG_PETAL_MAPS || pkg == PKG_VIETMAP_LIVE || pkg == PKG_VIETMAP_S2) {
            return true
        }
        return pkg.lowercase(Locale.ROOT).contains("vietmap")
    }

    fun sourceLabel(pkg: String): String = when {
        pkg == PKG_GOOGLE_MAPS -> "Google Maps"
        pkg == PKG_PETAL_MAPS -> "Petal Maps"
        pkg.lowercase(Locale.ROOT).contains("vietmap") -> "Vietmap"
        else -> pkg
    }

    fun parse(raw: RawNavNotification, currentSpeedKmh: Int = 0): WatchNavPayload? {
        if (!isSupportedPackage(raw.packageName)) return null
        val title = raw.title.trim()
        val text = raw.text.trim()
        val sub = raw.subText.trim()
        val big = raw.bigText.trim()
        if (title.isEmpty() && text.isEmpty() && big.isEmpty()) return null

        val combined = listOf(title, text, big).filter { it.isNotEmpty() }.joinToString(" · ")

        // Ignore non-navigation status notifications (e.g. "Đang tải bản đồ ngoại tuyến")
        val lowerCombined = combined.lowercase(Locale.ROOT)
        if (!raw.isOngoing &&
            !distanceRegex.containsMatchIn(combined) &&
            !etaClockRegex.containsMatchIn(combined) &&
            !lowerCombined.contains("rẽ") &&
            !lowerCombined.contains("turn") &&
            !lowerCombined.contains("đi thẳng") &&
            !lowerCombined.contains("vòng xuyến")
        ) {
            return null
        }

        val titleDist = extractDistance(title)
        val turnDistMeters = titleDist ?: extractDistance(text) ?: extractDistance(big)
        val turnDistText = turnDistMeters?.let { formatMeters(it) } ?: "-- m"

        // Determine instruction text cleanly
        val strippedTitle = leadingDistRegex.replace(title, "").trim()
        val instruction = when {
            title.isNotEmpty() && titleDist != null && strippedTitle.isEmpty() ->
                text.ifEmpty { big }.ifEmpty { title }
            strippedTitle.isNotEmpty() -> strippedTitle
            text.isNotEmpty() -> leadingDistRegex.replace(text, "").trim().ifEmpty { text }
            else -> big
        }.take(60)

        // Extract ETA summary line (Google Maps puts "7 phút · 3,4 km · 15:03" in subText)
        val etaLine = when {
            sub.isNotEmpty() && (sub.contains("·") || sub.contains("phút") || sub.contains("min") || etaClockRegex.containsMatchIn(sub)) -> sub
            text.contains("·") && text != instruction -> text
            big.contains("·") && big != instruction -> big
            else -> "Đang dẫn đường"
        }.take(38)

        val turnType = classifyTurn(combined)
        val speedLimit = speedLimitRegex.find(combined)?.groupValues?.getOrNull(1)?.toIntOrNull()
            ?.takeIf { it in 20..120 } ?: 0

        // Compute smooth 0..1 pan progress as user approaches turn (< 300m)
        val panProgress = when {
            turnDistMeters == null -> 0.2
            turnDistMeters >= 300 -> 0.0
            else -> ((300 - turnDistMeters) / 300.0).coerceIn(0.0, 1.0)
        }

        return WatchNavPayload(
            eta = etaLine,
            spd = currentSpeedKmh,
            lim = speedLimit,
            nlim = 0,
            ndist = "",
            turn = turnType,
            tdist = turnDistText,
            instr = instruction.ifEmpty { "Đi thẳng" },
            pan = panProgress,
        )
    }

    fun classifyTurn(rawText: String): String {
        val s = rawText.lowercase(Locale.ROOT)
        return when {
            s.contains("đã đến") || s.contains("điểm đến") || s.contains("arrived") || s.contains("destination") -> "arrive"
            s.contains("vòng xuyến") || s.contains("bùng binh") || s.contains("vòng xoay") || s.contains("roundabout") -> "roundabout"
            s.contains("quay đầu") || s.contains("quay xe") || s.contains("vòng ngược") || s.contains("u-turn") || s.contains("u turn") -> "uturn"
            s.contains("chếch sang phải") || s.contains("chếch phải") || s.contains("nhánh bên phải") || s.contains("slight right") || s.contains("keep right") -> "slight_right"
            s.contains("chếch sang trái") || s.contains("chếch trái") || s.contains("nhánh bên trái") || s.contains("slight left") || s.contains("keep left") -> "slight_left"
            s.contains("rẽ phải") || s.contains("quẹo phải") || s.contains("ngoặt phải") || s.contains("turn right") || s.contains("right onto") -> "right"
            s.contains("rẽ trái") || s.contains("quẹo trái") || s.contains("ngoặt trái") || s.contains("turn left") || s.contains("left onto") -> "left"
            else -> "straight"
        }
    }

    private fun extractDistance(text: String): Int? {
        val m = distanceRegex.find(text) ?: return null
        val num = m.groupValues[1].replace(',', '.').toDoubleOrNull() ?: return null
        val unit = m.groupValues[2].lowercase(Locale.ROOT)
        return when (unit) {
            "km" -> (num * 1000.0).roundToInt()
            "m" -> num.roundToInt()
            else -> null
        }
    }

    private fun formatMeters(meters: Int): String {
        if (meters >= 1000) {
            val km = (meters / 100.0).roundToInt() / 10.0
            return String.format(Locale.US, "%.1f km", km)
        }
        return "$meters m"
    }
}
