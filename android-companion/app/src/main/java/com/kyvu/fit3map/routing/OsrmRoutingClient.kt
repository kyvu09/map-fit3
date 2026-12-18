package com.kyvu.fit3map.routing

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

data class GeoPoint(
    val lat: Double,
    val lon: Double,
)

data class SearchPlace(
    val name: String,
    val subtitle: String,
    val point: GeoPoint,
)

data class RouteStep(
    val maneuverPoint: GeoPoint,
    val turnType: String,
    val instruction: String,
    val streetName: String,
    val distanceMeters: Double,
    val durationSeconds: Double,
)

data class ActiveRoute(
    val destinationName: String,
    val geometry: List<GeoPoint>,
    val steps: List<RouteStep>,
    val totalDistanceMeters: Double,
    val totalDurationSeconds: Double,
)

data class LocalRoadSegment(
    val tier: Int, // 1=arterial, 2=primary, 3=secondary
    val maxSpeedKmh: Int,
    val points: List<GeoPoint>,
)

object GeoMath {
    fun distanceMeters(a: GeoPoint, b: GeoPoint): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(b.lat - a.lat)
        val dLon = Math.toRadians(b.lon - a.lon)
        val lat1 = Math.toRadians(a.lat)
        val lat2 = Math.toRadians(b.lat)
        val sinDLat = sin(dLat / 2.0)
        val sinDLon = sin(dLon / 2.0)
        val h = sinDLat * sinDLat + cos(lat1) * cos(lat2) * sinDLon * sinDLon
        return 2.0 * r * atan2(sqrt(h), sqrt((1.0 - h).coerceAtLeast(0.0)))
    }

    fun bearingDegrees(a: GeoPoint, b: GeoPoint): Double {
        val lat1 = Math.toRadians(a.lat)
        val lat2 = Math.toRadians(b.lat)
        val dLon = Math.toRadians(b.lon - a.lon)
        val y = sin(dLon) * cos(lat2)
        val x = cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(dLon)
        val deg = Math.toDegrees(atan2(y, x))
        return (deg + 360.0) % 360.0
    }
}

object OsrmRoutingClient {
    private val json = Json { ignoreUnknownKeys = true }
    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .build()

    suspend fun searchPlaces(query: String, bias: GeoPoint?): List<SearchPlace> = withContext(Dispatchers.IO) {
        val q = query.trim()
        if (q.length < 2) return@withContext emptyList()
        val enc = URLEncoder.encode(q, "UTF-8")
        val biasPart = if (bias != null && (bias.lat != 0.0 || bias.lon != 0.0)) {
            "&lat=${bias.lat}&lon=${bias.lon}"
        } else {
            "&lat=21.0285&lon=105.8542" // Default bias: Hanoi, VN
        }
        val url = "https://photon.komoot.io/api/?q=$enc&limit=6$biasPart"
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "Fit3MapCompanion/1.0")
            .build()

        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return@withContext emptyList()
            val root = json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
            val features = root["features"]?.jsonArray ?: return@withContext emptyList()
            features.mapNotNull { el ->
                val obj = el.jsonObject
                val coords = obj["geometry"]?.jsonObject?.get("coordinates")?.jsonArray ?: return@mapNotNull null
                if (coords.size < 2) return@mapNotNull null
                val lon = coords[0].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
                val lat = coords[1].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
                val props = obj["properties"]?.jsonObject ?: return@mapNotNull null
                val name = props["name"]?.jsonPrimitive?.content
                    ?: props["street"]?.jsonPrimitive?.content
                    ?: return@mapNotNull null
                val subParts = listOfNotNull(
                    props["street"]?.jsonPrimitive?.content?.takeIf { it != name },
                    props["district"]?.jsonPrimitive?.content,
                    props["city"]?.jsonPrimitive?.content ?: props["state"]?.jsonPrimitive?.content,
                ).distinct()
                SearchPlace(
                    name = name,
                    subtitle = subParts.joinToString(", "),
                    point = GeoPoint(lat, lon),
                )
            }
        }
    }

    suspend fun fetchRoute(origin: GeoPoint, destination: GeoPoint, destName: String): ActiveRoute? =
        withContext(Dispatchers.IO) {
            val url = String.format(
                Locale.US,
                "https://router.project-osrm.org/route/v1/driving/%.6f,%.6f;%.6f,%.6f?overview=full&geometries=geojson&steps=true",
                origin.lon,
                origin.lat,
                destination.lon,
                destination.lat,
            )
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "Fit3MapCompanion/1.0")
                .build()

            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@withContext null
                val root = json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val routes = root["routes"]?.jsonArray ?: return@withContext null
                if (routes.isEmpty()) return@withContext null
                val r0 = routes[0].jsonObject
                val totalDist = r0["distance"]?.jsonPrimitive?.doubleOrNull ?: 0.0
                val totalDur = r0["duration"]?.jsonPrimitive?.doubleOrNull ?: 0.0

                val geomCoords = r0["geometry"]?.jsonObject?.get("coordinates")?.jsonArray ?: JsonArray(emptyList())
                val geom = geomCoords.mapNotNull { c ->
                    val arr = c.jsonArray
                    if (arr.size >= 2) {
                        val lon = arr[0].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
                        val lat = arr[1].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
                        GeoPoint(lat, lon)
                    } else null
                }
                if (geom.size < 2) return@withContext null

                val legs = r0["legs"]?.jsonArray ?: JsonArray(emptyList())
                val steps = mutableListOf<RouteStep>()
                for (legEl in legs) {
                    val stepArr = legEl.jsonObject["steps"]?.jsonArray ?: continue
                    for (stEl in stepArr) {
                        val stObj = stEl.jsonObject
                        val man = stObj["maneuver"]?.jsonObject ?: continue
                        val loc = man["location"]?.jsonArray ?: continue
                        if (loc.size < 2) continue
                        val mLon = loc[0].jsonPrimitive.doubleOrNull ?: continue
                        val mLat = loc[1].jsonPrimitive.doubleOrNull ?: continue
                        val type = man["type"]?.jsonPrimitive?.content.orEmpty()
                        val mod = man["modifier"]?.jsonPrimitive?.content.orEmpty()
                        val exitNum = man["exit"]?.jsonPrimitive?.intOrNull
                        val street = stObj["name"]?.jsonPrimitive?.content.orEmpty().trim()
                        val dist = stObj["distance"]?.jsonPrimitive?.doubleOrNull ?: 0.0
                        val dur = stObj["duration"]?.jsonPrimitive?.doubleOrNull ?: 0.0

                        val turn = mapOsrmTurn(type, mod)
                        val instr = formatVietnameseInstruction(turn, street, exitNum, destName)
                        steps.add(
                            RouteStep(
                                maneuverPoint = GeoPoint(mLat, mLon),
                                turnType = turn,
                                instruction = instr,
                                streetName = street,
                                distanceMeters = dist,
                                durationSeconds = dur,
                            )
                        )
                    }
                }

                ActiveRoute(
                    destinationName = destName,
                    geometry = geom,
                    steps = steps,
                    totalDistanceMeters = totalDist,
                    totalDurationSeconds = totalDur,
                )
            }
        }

    /**
     * Fetches nearby road network & OSM maxspeed tags within ~450m radius using Overpass API.
     * Cached in memory so phone only queries when moving into a new area.
     */
    suspend fun fetchNearbyRoads(center: GeoPoint, radiusMeters: Int = 450): List<LocalRoadSegment> =
        withContext(Dispatchers.IO) {
            val query = String.format(
                Locale.US,
                "[out:json][timeout:8];way(around:%d,%.5f,%.5f)[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified)$\"];out geom;",
                radiusMeters,
                center.lat,
                center.lon,
            )
            val url = "https://overpass-api.de/api/interpreter?data=" + URLEncoder.encode(query, "UTF-8")
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "Fit3MapCompanion/1.0")
                .build()

            runCatching {
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use emptyList()
                    val root = json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                    val elements = root["elements"]?.jsonArray ?: return@use emptyList()
                    elements.mapNotNull { el ->
                        parseOverpassWay(el.jsonObject)
                    }
                }
            }.getOrDefault(emptyList())
        }

    private fun parseOverpassWay(obj: JsonObject): LocalRoadSegment? {
        val geom = obj["geometry"]?.jsonArray ?: return null
        if (geom.size < 2) return null
        val tags = obj["tags"]?.jsonObject
        val hw = tags?.get("highway")?.jsonPrimitive?.content.orEmpty()
        val tier = when (hw) {
            "motorway", "trunk", "primary" -> 1
            "secondary", "tertiary" -> 2
            else -> 3
        }
        val rawSpeed = tags?.get("maxspeed")?.jsonPrimitive?.content.orEmpty()
        val maxSpeed = Regex("""(\d{2,3})""").find(rawSpeed)?.groupValues?.getOrNull(1)?.toIntOrNull()
            ?.takeIf { it in 20..120 }
            ?: when (tier) {
                1 -> 60
                2 -> 50
                else -> 40
            }

        val pts = geom.mapNotNull { ptEl ->
            val p = ptEl.jsonObject
            val lat = p["lat"]?.jsonPrimitive?.doubleOrNull ?: return@mapNotNull null
            val lon = p["lon"]?.jsonPrimitive?.doubleOrNull ?: return@mapNotNull null
            GeoPoint(lat, lon)
        }
        if (pts.size < 2) return null
        return LocalRoadSegment(tier = tier, maxSpeedKmh = maxSpeed, points = pts)
    }

    private fun mapOsrmTurn(type: String, modifier: String): String = when {
        type == "arrive" -> "arrive"
        type == "roundabout" || type == "rotary" -> "roundabout"
        modifier == "uturn" -> "uturn"
        modifier == "right" || modifier == "sharp right" -> "right"
        modifier == "slight right" -> "slight_right"
        modifier == "left" || modifier == "sharp left" -> "left"
        modifier == "slight left" -> "slight_left"
        else -> "straight"
    }

    private fun formatVietnameseInstruction(
        turn: String,
        street: String,
        exitNum: Int?,
        destName: String,
    ): String {
        val target = if (street.isNotEmpty()) " vào $street" else ""
        return when (turn) {
            "arrive" -> "Đến $destName"
            "roundabout" -> if (exitNum != null) "Vòng xuyến ra lối $exitNum$target" else "Vào vòng xuyến$target"
            "uturn" -> "Quay đầu$target"
            "right" -> "Rẽ phải$target"
            "slight_right" -> "Chếch phải$target"
            "left" -> "Rẽ trái$target"
            "slight_left" -> "Chếch trái$target"
            else -> if (street.isNotEmpty()) "Đi thẳng theo $street" else "Tiếp tục đi thẳng"
        }
    }
}
