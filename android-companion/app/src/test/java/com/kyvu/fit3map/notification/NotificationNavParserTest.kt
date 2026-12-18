package com.kyvu.fit3map.notification

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

class NotificationNavParserTest {

    @Test
    fun parsesVietnameseGoogleMapsNotification() {
        val raw = RawNavNotification(
            packageName = NotificationNavParser.PKG_GOOGLE_MAPS,
            title = "150 m",
            text = "Rẽ phải vào Phố Tràng Tiền",
            subText = "7 phút · 3,4 km · 15:03",
            bigText = "",
            isOngoing = true,
        )
        val parsed = NotificationNavParser.parse(raw, currentSpeedKmh = 47)
        assertNotNull(parsed)
        assertEquals("right", parsed!!.turn)
        assertEquals("150 m", parsed.tdist)
        assertEquals("Rẽ phải vào Phố Tràng Tiền", parsed.instr)
        assertEquals("7 phút · 3,4 km · 15:03", parsed.eta)
        assertEquals(47, parsed.spd)
    }

    @Test
    fun parsesVietmapWithSpeedLimitAndRoundabout() {
        val raw = RawNavNotification(
            packageName = NotificationNavParser.PKG_VIETMAP_LIVE,
            title = "250 m · Vào vòng xuyến Nhà Hát Lớn",
            text = "Giới hạn: 40 km/h",
            subText = "5 phút · 1.8 km · 15:18",
            bigText = "",
            isOngoing = true,
        )
        val parsed = NotificationNavParser.parse(raw, currentSpeedKmh = 38)
        assertNotNull(parsed)
        assertEquals("roundabout", parsed!!.turn)
        assertEquals("250 m", parsed.tdist)
        assertEquals("Vào vòng xuyến Nhà Hát Lớn", parsed.instr)
        assertEquals(40, parsed.lim)
    }
}
