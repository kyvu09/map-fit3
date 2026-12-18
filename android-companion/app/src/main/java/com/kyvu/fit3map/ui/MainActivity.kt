package com.kyvu.fit3map.ui

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.kyvu.fit3map.core.CompanionUiState
import com.kyvu.fit3map.core.LiveTelemetryBus
import com.kyvu.fit3map.core.RelayConfigStore
import com.kyvu.fit3map.location.GpsForegroundService
import com.kyvu.fit3map.navigation.ActiveNavigationEngine
import com.kyvu.fit3map.notification.NavNotificationListenerService
import com.kyvu.fit3map.relay.RelayUploader
import com.kyvu.fit3map.routing.GeoPoint
import com.kyvu.fit3map.routing.OsrmRoutingClient
import com.kyvu.fit3map.routing.SearchPlace
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val colors = darkColorScheme(
                primary = Color(0xFF3B82F6),
                background = Color(0xFF0B0E14),
                surface = Color(0xFF121822),
                onBackground = Color(0xFFF2F6FA),
                onSurface = Color(0xFFF2F6FA),
            )
            MaterialTheme(colorScheme = colors) {
                Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    CompanionRootScreen()
                }
            }
        }
    }
}

private fun isNotificationListenerEnabled(context: Context): Boolean {
    val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
    val cn = ComponentName(context, NavNotificationListenerService::class.java)
    return flat.contains(cn.flattenToString()) || flat.contains(cn.flattenToShortString())
}

private fun hasLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

@Composable
private fun CompanionRootScreen() {
    val uiState by LiveTelemetryBus.uiState.collectAsState()
    var selectedTab by remember { mutableIntStateOf(0) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
            Text(
                text = "Fit3 Map Companion",
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFFF2F6FA),
            )
            Text(
                text = "Bản đồ thật PNG 408×480 + Dẫn đường OSRM / Google Maps → Watch Fit 3",
                fontSize = 12.sp,
                color = Color(0xFF94A3B8),
            )
        }

        TabRow(
            selectedTabIndex = selectedTab,
            containerColor = Color(0xFF10151F),
            contentColor = Color(0xFF60A5FA),
        ) {
            Tab(selected = selectedTab == 0, onClick = { selectedTab = 0 }, text = { Text("Dẫn đường & Bản đồ") })
            Tab(selected = selectedTab == 1, onClick = { selectedTab = 1 }, text = { Text("Kết nối & Cài đặt") })
        }

        if (selectedTab == 0) {
            NavigationTab(uiState)
        } else {
            SettingsTab(uiState)
        }
    }
}

@Composable
private fun NavigationTab(uiState: CompanionUiState) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var routeMsg by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<SearchPlace>>(emptyList()) }

    val tfColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Color(0xFF3B82F6),
        unfocusedBorderColor = Color(0xFF334155),
        focusedTextColor = Color.White,
        unfocusedTextColor = Color.White,
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Search bar
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                label = { Text("Tìm điểm đến (VD: Hồ Hoàn Kiếm)") },
                singleLine = true,
                colors = tfColors,
                modifier = Modifier.weight(1f),
            )
            Spacer(modifier = Modifier.width(8.dp))
            Button(
                enabled = !searching && query.trim().length >= 2,
                onClick = {
                    searching = true
                    routeMsg = "Đang tìm địa điểm..."
                    val bias = if (uiState.gps.hasFix) GeoPoint(uiState.gps.latitude, uiState.gps.longitude) else null
                    scope.launch {
                        val found = runCatching { OsrmRoutingClient.searchPlaces(query, bias) }.getOrDefault(emptyList())
                        results = found
                        searching = false
                        routeMsg = if (found.isEmpty()) "Không tìm thấy địa điểm phù hợp" else "Chọn 1 điểm bên dưới:"
                    }
                },
            ) {
                Text(if (searching) "..." else "Tìm")
            }
        }

        if (routeMsg.isNotEmpty()) {
            Text(routeMsg, fontSize = 12.sp, color = Color(0xFF8AB4F8))
        }

        // Search results
        if (results.isNotEmpty()) {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color(0xFF11161F)),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (place in results) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Color(0xFF17202E), RoundedCornerShape(12.dp))
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text(place.name, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = Color.White)
                            if (place.subtitle.isNotEmpty()) {
                                Text(place.subtitle, fontSize = 12.sp, color = Color(0xFF94A3B8))
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        val origin = if (uiState.gps.hasFix) {
                                            GeoPoint(uiState.gps.latitude, uiState.gps.longitude)
                                        } else {
                                            // Fallback origin ~1.2km south-west if indoors without GPS fix yet
                                            GeoPoint(place.point.lat - 0.008, place.point.lon - 0.006)
                                        }
                                        if (!uiState.gpsRunning && hasLocationPermission(context)) {
                                            GpsForegroundService.start(context)
                                        }
                                        routeMsg = "Đang tính tuyến OSRM..."
                                        ActiveNavigationEngine.startRoute(
                                            context = context,
                                            origin = origin,
                                            destination = place.point,
                                            destName = place.name,
                                            simulate = false,
                                        ) { ok, msg ->
                                            routeMsg = msg
                                            if (ok) results = emptyList()
                                        }
                                    },
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Dẫn đường GPS", fontSize = 13.sp)
                                }
                                OutlinedButton(
                                    onClick = {
                                        val origin = if (uiState.gps.hasFix) {
                                            GeoPoint(uiState.gps.latitude, uiState.gps.longitude)
                                        } else {
                                            GeoPoint(place.point.lat - 0.009, place.point.lon - 0.006)
                                        }
                                        routeMsg = "Đang tạo mô phỏng tuyến thật..."
                                        ActiveNavigationEngine.startRoute(
                                            context = context,
                                            origin = origin,
                                            destination = place.point,
                                            destName = place.name,
                                            simulate = true,
                                        ) { ok, msg ->
                                            routeMsg = msg
                                            if (ok) results = emptyList()
                                        }
                                    },
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Chạy thử tuyến", fontSize = 13.sp)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Active Watch HUD + Live PNG Map Preview
        Card(
            colors = CardDefaults.cardColors(containerColor = Color(0xFF11161F)),
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Color(0xFF253245), RoundedCornerShape(18.dp)),
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(uiState.currentNav.eta, fontSize = 14.sp, color = Color(0xFFE2E8F0))
                    Text(
                        text = uiState.activeSourceApp.ifEmpty { "Chờ chỉ dẫn" },
                        fontSize = 12.sp,
                        color = Color(0xFF60A5FA),
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "${uiState.currentNav.tdist} · ${uiState.currentNav.turn.uppercase(Locale.ROOT)}",
                            fontSize = 24.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFFF5C242),
                        )
                        Text(uiState.currentNav.instr, fontSize = 15.sp, color = Color.White)
                    }
                    Box(
                        modifier = Modifier
                            .background(Color(0xFF1B2432), RoundedCornerShape(12.dp))
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("${uiState.currentNav.spd}", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Color.White)
                            Text(
                                text = if (uiState.currentNav.lim > 0) "Max ${uiState.currentNav.lim}" else "km/h",
                                fontSize = 11.sp,
                                color = Color(0xFF94A3B8),
                            )
                        }
                    }
                }

                // Live 408x480 PNG preview being sent to Watch Fit 3
                val bmp = uiState.previewBitmap
                if (bmp != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Image(
                            bitmap = bmp.asImageBitmap(),
                            contentDescription = "Watch Live Map Preview",
                            contentScale = ContentScale.Fit,
                            modifier = Modifier
                                .size(width = 204.dp, height = 240.dp)
                                .clip(RoundedCornerShape(22.dp))
                                .border(2.dp, Color(0xFF334155), RoundedCornerShape(22.dp)),
                        )
                    }
                    Text(
                        text = "Ảnh bản đồ thật gửi Fit 3: ${uiState.lastPngBytes} B PNG · ${uiState.roadSegmentsLoaded} đường OSM",
                        fontSize = 12.sp,
                        color = Color(0xFF4ADE80),
                    )
                }

                val timeStr = if (uiState.lastPushTimeMs > 0L) {
                    SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(uiState.lastPushTimeMs))
                } else "--:--:--"

                Text(
                    text = "Relay: ${uiState.lastPushStatus} ($timeStr) · OK:${uiState.pushOkCount} / ERR:${uiState.pushErrCount}",
                    fontSize = 12.sp,
                    color = Color(0xFF8AB4F8),
                )

                if (uiState.activeRouteDest.isNotEmpty()) {
                    Button(
                        onClick = {
                            ActiveNavigationEngine.stopRoute()
                            routeMsg = "Đã dừng dẫn đường"
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Dừng dẫn đường (${uiState.activeRouteDest})")
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsTab(uiState: CompanionUiState) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    var settings by remember { mutableStateOf(RelayConfigStore.load(context)) }
    var notifGranted by remember { mutableStateOf(isNotificationListenerEnabled(context)) }
    var gpsGranted by remember { mutableStateOf(hasLocationPermission(context)) }
    var savedMessage by remember { mutableStateOf("") }

    DisposableEffect(lifecycleOwner) {
        val obs = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                notifGranted = isNotificationListenerEnabled(context)
                gpsGranted = hasLocationPermission(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(obs)
        onDispose { lifecycleOwner.lifecycle.removeObserver(obs) }
    }

    val permLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        gpsGranted = hasLocationPermission(context)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Card(
            colors = CardDefaults.cardColors(containerColor = Color(0xFF11161F)),
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("1. Quyền & Dịch vụ chạy nền", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Quyền Đọc Thông Báo", fontSize = 14.sp)
                        Text(
                            text = if (notifGranted) "Đã cấp (đọc Google Maps / Vietmap)" else "Chưa cấp — bấm để bật",
                            fontSize = 12.sp,
                            color = if (notifGranted) Color(0xFF4ADE80) else Color(0xFFFBBF24),
                        )
                    }
                    OutlinedButton(onClick = {
                        context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                    }) {
                        Text(if (notifGranted) "Kiểm tra" else "Mở cài đặt")
                    }
                }

                if (uiState.lastNotifDebug.isNotEmpty()) {
                    Text(
                        text = "Thông báo map gần nhất: ${uiState.lastNotifDebug}",
                        fontSize = 11.sp,
                        color = Color(0xFF94A3B8),
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Quyền GPS & Thông báo", fontSize = 14.sp)
                        Text(
                            text = if (gpsGranted) "Đã cấp vị trí chính xác" else "Cần cấp để đo tốc độ thực tế",
                            fontSize = 12.sp,
                            color = if (gpsGranted) Color(0xFF4ADE80) else Color(0xFFFBBF24),
                        )
                    }
                    OutlinedButton(onClick = {
                        val perms = mutableListOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION,
                        )
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            perms.add(Manifest.permission.POST_NOTIFICATIONS)
                        }
                        permLauncher.launch(perms.toTypedArray())
                    }) {
                        Text(if (gpsGranted) "Đã cấp" else "Cấp quyền")
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Tự động mirror Google Maps / Vietmap", fontSize = 14.sp)
                    Switch(
                        checked = settings.mirrorEnabled,
                        onCheckedChange = { checked ->
                            settings = settings.copy(mirrorEnabled = checked)
                            RelayConfigStore.save(context, settings)
                        },
                    )
                }

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = {
                            if (uiState.gpsRunning) {
                                GpsForegroundService.stop(context)
                            } else {
                                GpsForegroundService.start(context)
                            }
                        },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (uiState.gpsRunning) Color(0xFFDC2626) else Color(0xFF2563EB),
                        ),
                    ) {
                        Text(if (uiState.gpsRunning) "Dừng GPS nền" else "Bật GPS nền")
                    }

                    Button(
                        onClick = { RelayUploader.sendTestPulse(context) },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0F766E)),
                    ) {
                        Text("Gửi thử Fit 3")
                    }
                }
            }
        }

        Card(
            colors = CardDefaults.cardColors(containerColor = Color(0xFF11161F)),
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("2. Cấu hình Cloudflare Worker Relay", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)

                val tfColors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Color(0xFF3B82F6),
                    unfocusedBorderColor = Color(0xFF334155),
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                )

                OutlinedTextField(
                    value = settings.relayUrl,
                    onValueChange = { settings = settings.copy(relayUrl = it) },
                    label = { Text("Worker URL (https://...)") },
                    singleLine = true,
                    colors = tfColors,
                    modifier = Modifier.fillMaxWidth(),
                )

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = settings.roomId,
                        onValueChange = { settings = settings.copy(roomId = it) },
                        label = { Text("Room ID") },
                        singleLine = true,
                        colors = tfColors,
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = settings.relayToken,
                        onValueChange = { settings = settings.copy(relayToken = it) },
                        label = { Text("Token (tùy chọn)") },
                        singleLine = true,
                        colors = tfColors,
                        modifier = Modifier.weight(1f),
                    )
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Button(onClick = {
                        RelayConfigStore.save(context, settings)
                        savedMessage = "Đã lưu cấu hình!"
                    }) {
                        Text("Lưu cấu hình")
                    }
                    if (savedMessage.isNotEmpty()) {
                        Spacer(modifier = Modifier.width(12.dp))
                        Text(savedMessage, color = Color(0xFF4ADE80), fontSize = 13.sp)
                    }
                }
            }
        }
    }
}
