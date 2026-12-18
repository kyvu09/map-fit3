package com.kyvu.fit3map.map

import com.kyvu.fit3map.routing.GeoPoint
import com.kyvu.fit3map.routing.LocalRoadSegment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WatchMapPngEncoderTest {

    @Test
    fun encodesCompact408x480IndexedPngUnderInlineBudget() {
        val center = GeoPoint(21.0245, 105.8530)
        val route = listOf(
            GeoPoint(21.0235, 105.8530),
            GeoPoint(21.0245, 105.8530),
            GeoPoint(21.0258, 105.8530),
            GeoPoint(21.0258, 105.8550),
        )
        val roads = listOf(
            LocalRoadSegment(1, 50, listOf(GeoPoint(21.0265, 105.8520), GeoPoint(21.0250, 105.8560))),
            LocalRoadSegment(2, 50, listOf(GeoPoint(21.0220, 105.8530), GeoPoint(21.0270, 105.8530))),
            LocalRoadSegment(2, 40, listOf(GeoPoint(21.0258, 105.8500), GeoPoint(21.0258, 105.8565))),
            LocalRoadSegment(3, 40, listOf(GeoPoint(21.0240, 105.8510), GeoPoint(21.0240, 105.8550))),
        )

        val result = WatchMapPngEncoder.renderAndEncode(
            center = center,
            headingDeg = 0.0,
            routePoints = route,
            passedIndex = 1,
            nearbyRoads = roads,
            buildPreviewBitmap = false,
        )

        assertEquals(408, result.width)
        assertEquals(480, result.height)
        // Valid PNG signature
        assertEquals(0x89.toByte(), result.pngBytes[0])
        assertEquals('P'.code.toByte(), result.pngBytes[1])
        assertEquals('N'.code.toByte(), result.pngBytes[2])
        assertEquals('G'.code.toByte(), result.pngBytes[3])
        // Must fit comfortably in Fit 3 inline PNG budget (<= 1,050 B raw => <= 1,400 chars Base64)
        assertTrue(
            "Expected compact PNG <= 1050 B for Fit 3 inline transfer, got ${result.pngBytes.size} B",
            result.pngBytes.size <= 1050,
        )
    }
}
