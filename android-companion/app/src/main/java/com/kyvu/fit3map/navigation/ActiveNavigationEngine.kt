package com.kyvu.fit3map.navigation

import android.content.Context
import com.kyvu.fit3map.core.GpsSnapshot
import com.kyvu.fit3map.core.LiveTelemetryBus
import com.kyvu.fit3map.core.WatchNavPayload
import com.kyvu.fit3map.map.WatchMapPngEncoder
import com.kyvu.fit3map.relay.RelayUploader
import com.kyvu.fit3map.routing.ActiveRoute
import com.kyvu.fit3map.routing.GeoMath
import com.kyvu.fit3map.routing.GeoPoint
import com.kyvu.fit3map.routing.LocalRoadSegment
import com.kyvu.fit3map.routing.OsrmRoutingClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.roundToInt

/**
 * Coordinates real turn-by-turn navigation (OSRM + OSM roads/speed limits) AND live
 * 408x480 4-bit Indexed PNG map snapshots pushed to Huawei Watch Fit 3 via Cloudflare Worker.
 */
object ActiveNavigationEngine {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val frameCounter = AtomicInteger(1)

    @Volatile
    private var activeRoute: ActiveRoute? = null
    @Volatile
    private var cachedRoads: List<LocalRoadSegment> = emptyList()
    @Volatile
    private var lastRoadFetchCenter: GeoPoint? = null
    @Volatile
    private var lastMapPushMs: Long = 0L
    @Volatile
    private var lastMapPushCenter: GeoPoint? = null
    @Volatile
    private var currentFrameId: String = ""

    private var simJob: Job? = null

    fun isRouteActive(): Boolean = activeRoute != null

    fun stopRoute() {
        simJob?.cancel()
        simJob = null
        activeRoute = null
        LiveTelemetryBus.update {
            it.copy(
                activeRouteDest = "",
                simulatingRoute = false,
                activeSourceApp = if (it.activeSourceApp == "OSRM Live" || it.activeSourceApp == "OSRM Sim") "" else it.activeSourceApp,
            )
        }
    }

    fun startRoute(
        context: Context,
        origin: GeoPoint,
        destination: GeoPoint,
        destName: String,
        simulate: Boolean,
        onResult: (Boolean, String) -> Unit,
    ) {
        val appCtx = context.applicationContext
        stopRoute()

        scope.launch {
            val route = OsrmRoutingClient.fetchRoute(origin, destination, destName)
            if (route == null) {
                onResult(false, "Không tìm thấy tuyến đường OSRM")
                return@launch
            }
            activeRoute = route
            LiveTelemetryBus.update {
                it.copy(
                    activeRouteDest = destName,
                    simulatingRoute = simulate,
                    activeSourceApp = if (simulate) "OSRM Sim" else "OSRM Live",
                )
            }

            // Load surrounding OSM roads & maxspeed in background
            refreshRoadsIfNeeded(origin, force = true)
            onResult(true, "Đã lập tuyến ${formatKm(route.totalDistanceMeters)} → $destName")

            if (simulate) {
                startSimulationLoop(appCtx, route)
            } else {
                // Immediately push first live map frame & guidance
                val heading = if (route.geometry.size >= 2) {
                    GeoMath.bearingDegrees(route.geometry[0], route.geometry[1])
                } else 0.0
                processPositionOnRoute(appCtx, origin, heading, speedKmh = 0, forceMap = true)
            }
        }
    }

    fun onLiveGpsUpdate(context: Context, snap: GpsSnapshot) {
        if (!snap.hasFix) return
        val pos = GeoPoint(snap.latitude, snap.longitude)
        val route = activeRoute
        if (route != null && !LiveTelemetryBus.uiState.value.simulatingRoute) {
            scope.launch {
                refreshRoadsIfNeeded(pos, force = false)
                processPositionOnRoute(
                    context = context.applicationContext,
                    pos = pos,
                    headingDeg = snap.bearingDeg.toDouble(),
                    speedKmh = snap.speedKmh,
                    forceMap = false,
                )
            }
            return
        }

        // Mirror mode (Google Maps / Vietmap): also render real OSM surrounding roads around GPS!
        val now = System.currentTimeMillis()
        val movedEnough = lastMapPushCenter?.let { GeoMath.distanceMeters(it, pos) >= 35.0 } ?: true
        if (movedEnough || now - lastMapPushMs >= 6000L) {
            scope.launch {
                refreshRoadsIfNeeded(pos, force = false)
                pushMapSnapshot(
                    context = context.applicationContext,
                    pos = pos,
                    headingDeg = snap.bearingDeg.toDouble(),
                    routePoints = emptyList(),
                    passedIndex = 0,
                )
            }
        }
    }

    private fun startSimulationLoop(context: Context, route: ActiveRoute) {
        simJob?.cancel()
        simJob = scope.launch {
            val pts = route.geometry
            var idx = 0
            while (isActive && activeRoute == route && idx < pts.size) {
                val cur = pts[idx]
                val next = pts[(idx + 1).coerceAtMost(pts.lastIndex)]
                val heading = if (idx < pts.lastIndex) GeoMath.bearingDegrees(cur, next) else 0.0
                refreshRoadsIfNeeded(cur, force = false)
                processPositionOnRoute(
                    context = context,
                    pos = cur,
                    headingDeg = heading,
                    speedKmh = 42,
                    forceMap = (idx == 0),
                )
                idx += 2
                if (idx >= pts.size) {
                    idx = 0
                }
                delay(2500L)
            }
        }
    }

    private suspend fun refreshRoadsIfNeeded(center: GeoPoint, force: Boolean) {
        val last = lastRoadFetchCenter
        if (!force && last != null && GeoMath.distanceMeters(last, center) < 260.0) {
            return
        }
        lastRoadFetchCenter = center
        val roads = OsrmRoutingClient.fetchNearbyRoads(center, radiusMeters = 450)
        if (roads.isNotEmpty()) {
            cachedRoads = roads
            LiveTelemetryBus.update { it.copy(roadSegmentsLoaded = roads.size) }
        }
    }

    private fun processPositionOnRoute(
        context: Context,
        pos: GeoPoint,
        headingDeg: Double,
        speedKmh: Int,
        forceMap: Boolean,
    ) {
        val route = activeRoute ?: return
        val geom = route.geometry
        if (geom.size < 2) return

        // Find closest vertex on route geometry
        var bestIdx = 0
        var bestDist = Double.MAX_VALUE
        for (i in geom.indices) {
            val d = GeoMath.distanceMeters(pos, geom[i])
            if (d < bestDist) {
                bestDist = d
                bestIdx = i
            }
        }

        // Compute remaining route distance from bestIdx
        var remTotalM = 0.0
        for (i in bestIdx until geom.lastIndex) {
            remTotalM += GeoMath.distanceMeters(geom[i], geom[i + 1])
        }
        val effectiveSpeedMs = if (speedKmh >= 10) speedKmh / 3.6 else 9.0
        val remSec = (remTotalM / effectiveSpeedMs).roundToInt().coerceAtLeast(60)
        val remMin = (remSec / 60.0).roundToInt().coerceAtLeast(1)
        val etaClock = SimpleDateFormat("HH:mm", Locale.getDefault())
            .format(Date(System.currentTimeMillis() + remSec * 1000L))

        // Find next upcoming route step
        val nextStep = findNextStep(route, pos)
        val distToTurnM = nextStep?.let { GeoMath.distanceMeters(pos, it.maneuverPoint).roundToInt() } ?: 0

        // Estimate current speed limit from nearest OSM road segment
        val curLimit = estimateSpeedLimit(pos)

        val now = System.currentTimeMillis()
        val movedEnough = lastMapPushCenter?.let { GeoMath.distanceMeters(it, pos) >= 20.0 } ?: true
        if (forceMap || (movedEnough && now - lastMapPushMs >= 3500L) || now - lastMapPushMs >= 5500L) {
            pushMapSnapshot(
                context = context,
                pos = pos,
                headingDeg = headingDeg,
                routePoints = geom,
                passedIndex = bestIdx,
            )
        }

        val payload = WatchNavPayload(
            eta = "$remMin phút · ${formatKm(remTotalM)} · $etaClock",
            spd = speedKmh,
            lim = curLimit,
            nlim = 0,
            ndist = "",
            turn = nextStep?.turnType ?: "straight",
            tdist = formatMeters(distToTurnM),
            instr = nextStep?.instruction ?: "Đi thẳng tới ${route.destinationName}",
            pan = 0.0, // Real PNG map already centers on rider (204, 266)
            imgId = currentFrameId,
            imgFmt = "png",
        )
        LiveTelemetryBus.updateGuidance(
            if (LiveTelemetryBus.uiState.value.simulatingRoute) "OSRM Sim" else "OSRM Live",
            payload,
        )
        RelayUploader.pushStateAsync(context, payload, force = forceMap)
    }

    private fun pushMapSnapshot(
        context: Context,
        pos: GeoPoint,
        headingDeg: Double,
        routePoints: List<GeoPoint>,
        passedIndex: Int,
    ) {
        val encoded = WatchMapPngEncoder.renderAndEncode(
            center = pos,
            headingDeg = headingDeg,
            routePoints = routePoints,
            passedIndex = passedIndex,
            nearbyRoads = cachedRoads,
            metersPerPixel = 1.15,
            buildPreviewBitmap = true,
        )
        val frameId = "m${frameCounter.getAndIncrement()}"
        currentFrameId = frameId
        lastMapPushMs = System.currentTimeMillis()
        lastMapPushCenter = pos

        LiveTelemetryBus.updateMapPreview(encoded.previewBitmap, encoded.pngBytes.size)
        RelayUploader.pushPngMapAsync(context, frameId, encoded.pngBytes)
    }

    private fun findNextStep(route: ActiveRoute, pos: GeoPoint) =
        route.steps.drop(1).firstOrNull { step ->
            GeoMath.distanceMeters(pos, step.maneuverPoint) > 22.0
        } ?: route.steps.lastOrNull()

    private fun estimateSpeedLimit(pos: GeoPoint): Int {
        var bestLimit = 50
        var bestDist = 80.0
        for (road in cachedRoads) {
            for (p in road.points) {
                val d = GeoMath.distanceMeters(pos, p)
                if (d < bestDist) {
                    bestDist = d
                    bestLimit = road.maxSpeedKmh
                }
            }
        }
        return bestLimit
    }

    private fun formatMeters(m: Int): String {
        if (m >= 1000) {
            return String.format(Locale.US, "%.1f km", m / 1000.0)
        }
        val rounded = if (m >= 100) (m / 10) * 10 else if (m >= 20) (m / 5) * 5 else m
        return "$rounded m"
    }

    private fun formatKm(meters: Double): String {
        val km = (meters / 100.0).roundToInt() / 10.0
        return String.format(Locale.US, "%.1f km", km.coerceAtLeast(0.1))
    }
}
