package com.kyvu.fit3map.map

import android.graphics.Bitmap
import com.kyvu.fit3map.routing.GeoPoint
import com.kyvu.fit3map.routing.LocalRoadSegment
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.CRC32
import java.util.zip.Deflater
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Renders a crisp dark-mode navigation map directly into a 4-bit Indexed PNG (16 colors)
 * sized 408x480 (1:1 native Huawei Watch Fit 3 pixels) while keeping compressed size <= 1,050 B
 * (~1,400 chars Base64) so the Worker can inline it right inside GET /nav!
 */
object WatchMapPngEncoder {
    const val WATCH_W = 408
    const val WATCH_H = 480
    private const val ANCHOR_X = 204
    private const val ANCHOR_Y = 266
    private const val MAX_INLINE_PNG_BYTES = 1050

    // 16-color Dark Mode palette matching Watch Fit 3 HUD
    private val PALETTE_RGB: Array<IntArray> = arrayOf(
        intArrayOf(30, 32, 35),    // 0: Dark map background (#1E2023)
        intArrayOf(42, 45, 49),    // 1: Minor residential street (#2A2D31)
        intArrayOf(58, 62, 68),    // 2: Street casing (#3A3E44)
        intArrayOf(88, 94, 102),   // 3: Primary city street (#585E66)
        intArrayOf(168, 159, 122), // 4: Major arterial pale gold (#A89F7A)
        intArrayOf(128, 140, 156), // 5: Passed route gray-blue (#808C9C)
        intArrayOf(45, 89, 158),   // 6: Active route outer glow (#2D599E)
        intArrayOf(96, 165, 250),  // 7: Active route bright border (#60A5FA)
        intArrayOf(29, 111, 242),  // 8: Active route vivid blue core (#1D6FF2)
        intArrayOf(245, 194, 66),  // 9: Accent gold (#F5C242)
        intArrayOf(24, 44, 64),    // 10: Water (#182C40)
        intArrayOf(29, 46, 35),    // 11: Park (#1D2E23)
        intArrayOf(16, 18, 20),    // 12: Alley (#101214)
        intArrayOf(217, 43, 43),   // 13: Red (#D92B2B)
        intArrayOf(242, 246, 250), // 14: White (#F2F6FA)
        intArrayOf(120, 126, 134), // 15: Light gray (#787E86)
    )

    data class EncodedMapResult(
        val pngBytes: ByteArray,
        val width: Int,
        val height: Int,
        val previewBitmap: Bitmap?,
    )

    fun renderAndEncode(
        center: GeoPoint,
        headingDeg: Double,
        routePoints: List<GeoPoint>,
        passedIndex: Int,
        nearbyRoads: List<LocalRoadSegment>,
        metersPerPixel: Double = 1.15,
        buildPreviewBitmap: Boolean = true,
    ): EncodedMapResult {
        // First pass: full 408x480 with all road tiers
        val grid = ByteArray(WATCH_W * WATCH_H) // 0 = dark background
        drawMapOntoGrid(
            grid = grid,
            w = WATCH_W,
            h = WATCH_H,
            center = center,
            headingDeg = headingDeg,
            routePoints = routePoints,
            passedIndex = passedIndex,
            nearbyRoads = nearbyRoads,
            metersPerPixel = metersPerPixel,
            includeMinorRoads = true,
        )

        var png = encodeIndexedPng4(grid, WATCH_W, WATCH_H)

        // Adaptive fallback if dense urban area exceeds 1,050 B inline budget:
        // drop minor tier-3 streets so main roads + vivid blue route stay crystal clear <= 1,050 B!
        if (png.size > MAX_INLINE_PNG_BYTES && nearbyRoads.isNotEmpty()) {
            grid.fill(0)
            drawMapOntoGrid(
                grid = grid,
                w = WATCH_W,
                h = WATCH_H,
                center = center,
                headingDeg = headingDeg,
                routePoints = routePoints,
                passedIndex = passedIndex,
                nearbyRoads = nearbyRoads,
                metersPerPixel = metersPerPixel,
                includeMinorRoads = false,
            )
            png = encodeIndexedPng4(grid, WATCH_W, WATCH_H)
        }

        val bmp = if (buildPreviewBitmap) gridToPreviewBitmap(grid, WATCH_W, WATCH_H) else null
        return EncodedMapResult(
            pngBytes = png,
            width = WATCH_W,
            height = WATCH_H,
            previewBitmap = bmp,
        )
    }

    private fun drawMapOntoGrid(
        grid: ByteArray,
        w: Int,
        h: Int,
        center: GeoPoint,
        headingDeg: Double,
        routePoints: List<GeoPoint>,
        passedIndex: Int,
        nearbyRoads: List<LocalRoadSegment>,
        metersPerPixel: Double,
        includeMinorRoads: Boolean,
    ) {
        val rad = Math.toRadians(headingDeg)
        val cosH = cos(rad)
        val sinH = sin(rad)
        val metersPerDegLat = 111320.0
        val metersPerDegLon = (cos(Math.toRadians(center.lat)) * 111320.0).coerceAtLeast(1.0)
        val invMpp = 1.0 / metersPerPixel.coerceAtLeast(0.25)

        fun project(pt: GeoPoint): Pair<Int, Int> {
            val dxM = (pt.lon - center.lon) * metersPerDegLon
            val dyM = (pt.lat - center.lat) * metersPerDegLat
            val rx = dxM * cosH - dyM * sinH
            val ry = dxM * sinH + dyM * cosH
            val sx = (ANCHOR_X + rx * invMpp).roundToInt()
            val sy = (ANCHOR_Y - ry * invMpp).roundToInt()
            return sx to sy
        }

        // 1. Nearby OSM roads by tier (3 -> 2 -> 1)
        if (includeMinorRoads) {
            for (road in nearbyRoads) {
                if (road.tier == 3) {
                    drawPolyline(grid, w, h, road.points.map(::project), halfWidth = 3, color = 1)
                }
            }
        }
        for (road in nearbyRoads) {
            if (road.tier == 2) {
                drawPolyline(grid, w, h, road.points.map(::project), halfWidth = 6, color = 3)
            }
        }
        for (road in nearbyRoads) {
            if (road.tier == 1) {
                drawPolyline(grid, w, h, road.points.map(::project), halfWidth = 6, color = 4)
            }
        }

        // 2. Passed route (behind rider)
        if (routePoints.size >= 2) {
            val safeIdx = passedIndex.coerceIn(0, routePoints.lastIndex)
            if (safeIdx > 0) {
                val passedSlice = routePoints.subList(max(0, safeIdx - 25), safeIdx + 1).map(::project)
                drawPolyline(grid, w, h, passedSlice, halfWidth = 5, color = 5)
            }

            // 3. Active route ahead (3-layer crisp blue glow)
            val aheadSlice = routePoints.subList(safeIdx, min(routePoints.size, safeIdx + 60)).map(::project)
            if (aheadSlice.size >= 2) {
                drawPolyline(grid, w, h, aheadSlice, halfWidth = 9, color = 6)
                drawPolyline(grid, w, h, aheadSlice, halfWidth = 6, color = 7)
                drawPolyline(grid, w, h, aheadSlice, halfWidth = 4, color = 8)
            }
        }
    }

    private fun drawPolyline(
        grid: ByteArray,
        w: Int,
        h: Int,
        pts: List<Pair<Int, Int>>,
        halfWidth: Int,
        color: Int,
    ) {
        val cByte = color.toByte()
        for (i in 0 until pts.size - 1) {
            val (x0, y0) = pts[i]
            val (x1, y1) = pts[i + 1]
            val pad = halfWidth + 4
            if ((x0 < -pad && x1 < -pad) || (x0 > w + pad && x1 > w + pad) ||
                (y0 < -pad && y1 < -pad) || (y0 > h + pad && y1 > h + pad)
            ) {
                continue
            }
            drawThickSegment(grid, w, h, x0, y0, x1, y1, halfWidth, cByte)
        }
    }

    private fun drawThickSegment(
        grid: ByteArray,
        w: Int,
        h: Int,
        x0: Int,
        y0: Int,
        x1: Int,
        y1: Int,
        halfW: Int,
        color: Byte,
    ) {
        val dx = x1 - x0
        val dy = y1 - y0
        val steps = max(abs(dx), abs(dy)).coerceAtLeast(1)
        val stride = max(1, halfW / 2)
        var s = 0
        while (s <= steps) {
            val cx = x0 + (dx * s) / steps
            val cy = y0 + (dy * s) / steps
            fillSquare(grid, w, h, cx - halfW, cy - halfW, halfW * 2 + 1, color)
            if (s == steps) break
            s = min(steps, s + stride)
        }
    }

    private fun fillSquare(grid: ByteArray, w: Int, h: Int, x0: Int, y0: Int, size: Int, color: Byte) {
        val sx = max(0, x0)
        val sy = max(0, y0)
        val ex = min(w, x0 + size)
        val ey = min(h, y0 + size)
        if (sx >= ex || sy >= ey) return
        for (y in sy until ey) {
            val rowOff = y * w
            for (x in sx until ex) {
                grid[rowOff + x] = color
            }
        }
    }

    private fun gridToPreviewBitmap(grid: ByteArray, w: Int, h: Int): Bitmap {
        val pixels = IntArray(w * h)
        for (i in grid.indices) {
            val rgb = PALETTE_RGB[grid[i].toInt() and 0x0F]
            pixels[i] = (0xFF shl 24) or (rgb[0] shl 16) or (rgb[1] shl 8) or rgb[2]
        }
        return Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888)
    }

    fun encodeIndexedPng4(indices: ByteArray, width: Int, height: Int): ByteArray {
        val rowBytes = (width + 1) / 2
        val raw = ByteArray((rowBytes + 1) * height)
        for (y in 0 until height) {
            val dstRow = y * (rowBytes + 1)
            raw[dstRow] = 0 // Filter: None
            val srcRow = y * width
            var x = 0
            while (x < width) {
                val hi = indices[srcRow + x].toInt() and 0x0F
                val lo = if (x + 1 < width) (indices[srcRow + x + 1].toInt() and 0x0F) else 0
                raw[dstRow + 1 + (x ushr 1)] = ((hi shl 4) or lo).toByte()
                x += 2
            }
        }

        // Deflate at BEST_COMPRESSION for minimal Bluetooth transfer size on Watch Fit 3
        val deflater = Deflater(Deflater.BEST_COMPRESSION)
        deflater.setInput(raw)
        deflater.finish()
        val idatOut = ByteArrayOutputStream(2048)
        val buf = ByteArray(1024)
        while (!deflater.finished()) {
            val count = deflater.deflate(buf)
            if (count > 0) idatOut.write(buf, 0, count)
        }
        deflater.end()

        val ihdr = ByteBuffer.allocate(13).order(ByteOrder.BIG_ENDIAN)
            .putInt(width)
            .putInt(height)
            .put(4.toByte()) // 4-bit indexed palette
            .put(3.toByte()) // color type 3 = indexed
            .put(0.toByte())
            .put(0.toByte())
            .put(0.toByte())
            .array()

        val plte = ByteArray(PALETTE_RGB.size * 3)
        for (i in PALETTE_RGB.indices) {
            plte[i * 3] = PALETTE_RGB[i][0].toByte()
            plte[i * 3 + 1] = PALETTE_RGB[i][1].toByte()
            plte[i * 3 + 2] = PALETTE_RGB[i][2].toByte()
        }

        val out = ByteArrayOutputStream(idatOut.size() + 256)
        out.write(byteArrayOf(137.toByte(), 80, 78, 71, 13, 10, 26, 10))
        writeChunk(out, "IHDR", ihdr)
        writeChunk(out, "PLTE", plte)
        writeChunk(out, "IDAT", idatOut.toByteArray())
        writeChunk(out, "IEND", ByteArray(0))
        return out.toByteArray()
    }

    private fun writeChunk(out: ByteArrayOutputStream, type: String, data: ByteArray) {
        val lenBytes = ByteBuffer.allocate(4).order(ByteOrder.BIG_ENDIAN).putInt(data.size).array()
        val typeBytes = type.toByteArray(Charsets.US_ASCII)
        val crc = CRC32()
        crc.update(typeBytes)
        crc.update(data)
        val crcBytes = ByteBuffer.allocate(4).order(ByteOrder.BIG_ENDIAN).putInt(crc.value.toInt()).array()
        out.write(lenBytes)
        out.write(typeBytes)
        out.write(data)
        out.write(crcBytes)
    }
}
