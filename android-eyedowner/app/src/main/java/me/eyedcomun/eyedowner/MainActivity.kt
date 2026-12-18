package me.eyedcomun.eyedowner

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import me.eyedcomun.eyedowner.auth.LoginActivity
import me.eyedcomun.eyedowner.data.BotItem
import me.eyedcomun.eyedowner.data.ChannelItem
import me.eyedcomun.eyedowner.data.GuildControlItem
import me.eyedcomun.eyedowner.data.RegistryUser
import me.eyedcomun.eyedowner.ui.AppViewModel
import me.eyedcomun.eyedowner.ui.EyedAccent
import me.eyedcomun.eyedowner.ui.EyedAccent2
import me.eyedcomun.eyedowner.ui.EyedBg
import me.eyedcomun.eyedowner.ui.EyedBg2
import me.eyedcomun.eyedowner.ui.EyedDanger
import me.eyedcomun.eyedowner.ui.EyedLine
import me.eyedcomun.eyedowner.ui.EyedMuted
import me.eyedcomun.eyedowner.ui.EyedOk
import me.eyedcomun.eyedowner.ui.EyedOwnerTheme
import me.eyedcomun.eyedowner.ui.EyedSurface
import me.eyedcomun.eyedowner.ui.EyedSurface2
import me.eyedcomun.eyedowner.ui.EyedText
import me.eyedcomun.eyedowner.ui.EyedWarn
import me.eyedcomun.eyedowner.ui.UiState

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            EyedOwnerTheme {
                val state by vm.state.collectAsState()
                val loginLauncher = rememberLauncherForActivityResult(
                    ActivityResultContracts.StartActivityForResult()
                ) { vm.onLoginFinished() }
                val notifPermission = rememberLauncherForActivityResult(
                    ActivityResultContracts.RequestPermission()
                ) { }

                LaunchedEffect(Unit) {
                    if (Build.VERSION.SDK_INT >= 33) {
                        notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }
                }
                LaunchedEffect(state.message) {
                    if (state.message.isNotBlank()) {
                        Toast.makeText(this@MainActivity, state.message, Toast.LENGTH_SHORT).show()
                        vm.toastConsumed()
                    }
                }

                AppRoot(
                    state = state,
                    onLogin = { loginLauncher.launch(Intent(this, LoginActivity::class.java)) },
                    onLogout = vm::logout,
                    onSelectGuild = vm::selectGuild,
                    onSelectChannel = vm::selectChannel,
                    onConsent = vm::setConsent,
                    onStart = vm::startListening,
                    onStop = vm::stopListening,
                    onDeaf = vm::toggleDeaf,
                    onRefreshOverview = vm::loadOverview,
                    onRefreshUsers = vm::loadUsers,
                    onBilling = vm::billing,
                    onRefreshBots = vm::loadBots,
                    onToggleBot = vm::toggleBot,
                    onRefreshGuilds = vm::loadGuildControls,
                    onPatchGuild = vm::patchGuild,
                    onRefreshLogs = vm::loadLogs,
                    onSaveApi = vm::setApiBase,
                    onCheckUpdate = { vm.checkUpdates(silent = false) },
                    onInstallUpdate = vm::installUpdate
                )
            }
        }
    }
}

private enum class Tab { Audio, Home, People, Bots, More }

@Composable
private fun AppRoot(
    state: UiState,
    onLogin: () -> Unit,
    onLogout: () -> Unit,
    onSelectGuild: (String) -> Unit,
    onSelectChannel: (String) -> Unit,
    onConsent: (Boolean) -> Unit,
    onStart: () -> Unit,
    onStop: () -> Unit,
    onDeaf: () -> Unit,
    onRefreshOverview: () -> Unit,
    onRefreshUsers: () -> Unit,
    onBilling: (String, String) -> Unit,
    onRefreshBots: () -> Unit,
    onToggleBot: (BotItem) -> Unit,
    onRefreshGuilds: () -> Unit,
    onPatchGuild: (String, String, Boolean) -> Unit,
    onRefreshLogs: () -> Unit,
    onSaveApi: (String) -> Unit,
    onCheckUpdate: () -> Unit,
    onInstallUpdate: () -> Unit
) {
    var tab by remember { mutableStateOf(Tab.Audio) }
    var morePage by remember { mutableStateOf("menu") }

    Box(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(EyedBg2, EyedBg)))
    ) {
        when {
            state.booting -> {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = EyedAccent)
                }
            }
            !state.loggedIn -> LoginScreen(state, onLogin)
            else -> {
                Scaffold(
                    containerColor = Color.Transparent,
                    bottomBar = {
                        BottomDock(tab) {
                            tab = it
                            if (it == Tab.More) morePage = "menu"
                            when (it) {
                                Tab.Home -> onRefreshOverview()
                                Tab.People -> onRefreshUsers()
                                Tab.Bots -> onRefreshBots()
                                else -> Unit
                            }
                        }
                    }
                ) { padding ->
                    Column(
                        Modifier
                            .fillMaxSize()
                            .padding(padding)
                            .statusBarsPadding()
                            .padding(horizontal = 16.dp)
                    ) {
                        TopBar(state)
                        if (state.update?.available == true) {
                            Spacer(Modifier.height(10.dp))
                            UpdateBanner(state, onInstallUpdate)
                        }
                        Spacer(Modifier.height(12.dp))
                        when (tab) {
                            Tab.Audio -> AudioScreen(state, onSelectGuild, onSelectChannel, onConsent, onStart, onStop, onDeaf)
                            Tab.Home -> HomeScreen(state, onRefreshOverview)
                            Tab.People -> PeopleScreen(state, onRefreshUsers, onBilling)
                            Tab.Bots -> BotsScreen(state, onRefreshBots, onToggleBot)
                            Tab.More -> MoreScreen(
                                state, morePage,
                                onOpen = { morePage = it },
                                onBack = { morePage = "menu" },
                                onLogout = onLogout,
                                onRefreshGuilds = onRefreshGuilds,
                                onPatchGuild = onPatchGuild,
                                onRefreshLogs = onRefreshLogs,
                                onSaveApi = onSaveApi,
                                onCheckUpdate = onCheckUpdate,
                                onInstallUpdate = onInstallUpdate
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TopBar(state: UiState) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f)) {
            Text("EyedOwner", style = androidx.compose.material3.MaterialTheme.typography.headlineMedium)
            Text(
                if (state.listening) "Audio activo · segundo plano"
                else "v${state.localVersion} · ${state.displayName}",
                color = if (state.listening) EyedOk else EyedMuted,
                fontSize = 12.sp
            )
        }
        if (state.avatarUrl.isNotBlank()) {
            AsyncImage(
                model = state.avatarUrl,
                contentDescription = null,
                modifier = Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .border(1.5.dp, EyedAccent.copy(0.5f), CircleShape)
            )
        }
    }
}

@Composable
private fun UpdateBanner(state: UiState, onInstall: () -> Unit) {
    SurfaceCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Default.SystemUpdate, null, tint = EyedWarn, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("Actualización ${state.update?.versionName}", color = EyedText, fontWeight = FontWeight.SemiBold)
                Text(state.update?.notes ?: "", color = EyedMuted, fontSize = 12.sp, maxLines = 2)
                if (state.updateDownloading) {
                    Spacer(Modifier.height(8.dp))
                    LinearProgressIndicator(
                        progress = { state.updateProgress / 100f },
                        modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                        color = EyedAccent,
                        trackColor = Color.White.copy(0.08f)
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = onInstall,
                enabled = !state.updateDownloading,
                colors = ButtonDefaults.buttonColors(containerColor = EyedAccent, contentColor = Color(0xFF04201A)),
                shape = RoundedCornerShape(14.dp),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
            ) {
                Icon(Icons.Default.Download, null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text(if (state.updateDownloading) "${state.updateProgress}%" else "Instalar")
            }
        }
    }
}

@Composable
private fun LoginScreen(state: UiState, onLogin: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        SurfaceCard {
            Text("EyedOwner", fontWeight = FontWeight.Bold, fontSize = 32.sp, color = EyedText)
            Spacer(Modifier.height(6.dp))
            Text(
                "Panel propietario nativo. API directa, audio en vivo y actualizaciones desde la app.",
                color = EyedMuted
            )
            Spacer(Modifier.height(18.dp))
            if (state.message.isNotBlank()) {
                Text(state.message, color = EyedDanger)
                Spacer(Modifier.height(12.dp))
            }
            Button(
                onClick = onLogin,
                colors = ButtonDefaults.buttonColors(containerColor = EyedAccent, contentColor = Color(0xFF04201A)),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth().height(52.dp)
            ) {
                Text("Entrar con Discord", fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun BottomDock(tab: Tab, onSelect: (Tab) -> Unit) {
    NavigationBar(
        containerColor = EyedSurface.copy(alpha = 0.94f),
        tonalElevation = 0.dp,
        modifier = Modifier
            .padding(horizontal = 14.dp, vertical = 10.dp)
            .navigationBarsPadding()
            .clip(RoundedCornerShape(26.dp))
            .border(1.dp, EyedLine, RoundedCornerShape(26.dp))
    ) {
        val items = listOf(
            Tab.Audio to Icons.Default.Mic,
            Tab.Home to Icons.Default.Home,
            Tab.People to Icons.Default.People,
            Tab.Bots to Icons.Default.SmartToy,
            Tab.More to Icons.Default.MoreHoriz
        )
        items.forEach { (item, icon) ->
            NavigationBarItem(
                selected = tab == item,
                onClick = { onSelect(item) },
                icon = { Icon(icon, null) },
                label = {
                    Text(
                        when (item) {
                            Tab.Audio -> "Audio"
                            Tab.Home -> "Inicio"
                            Tab.People -> "Gente"
                            Tab.Bots -> "Bots"
                            Tab.More -> "Más"
                        },
                        fontSize = 11.sp
                    )
                },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = EyedAccent,
                    selectedTextColor = EyedText,
                    unselectedIconColor = EyedMuted,
                    unselectedTextColor = EyedMuted,
                    indicatorColor = EyedAccent.copy(0.14f)
                )
            )
        }
    }
}

@Composable
private fun SurfaceCard(content: @Composable () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(EyedSurface.copy(alpha = 0.92f))
            .border(1.dp, EyedLine, RoundedCornerShape(22.dp))
            .padding(16.dp)
    ) { content() }
}

@Composable
private fun AudioScreen(
    state: UiState,
    onSelectGuild: (String) -> Unit,
    onSelectChannel: (String) -> Unit,
    onConsent: (Boolean) -> Unit,
    onStart: () -> Unit,
    onStop: () -> Unit,
    onDeaf: () -> Unit
) {
    val selectedGuild = state.guilds.firstOrNull { it.id == state.selectedGuildId }
    val selectedChannel = state.channels.firstOrNull { it.id == state.selectedChannelId }
    var pickGuild by remember { mutableStateOf(false) }
    var pickChannel by remember { mutableStateOf(false) }
    val liveColor by animateColorAsState(
        if (state.listening) EyedOk else EyedAccent,
        label = "live"
    )

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(28.dp))
                .background(
                    Brush.linearGradient(
                        listOf(
                            if (state.listening) Color(0xFF10261C) else EyedSurface2,
                            EyedSurface
                        )
                    )
                )
                .border(1.dp, liveColor.copy(0.35f), RoundedCornerShape(28.dp))
                .padding(20.dp)
        ) {
            Column {
                Text(
                    if (state.listening) "EN VIVO" else "MONITOR DE VOZ",
                    color = liveColor,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    selectedChannel?.name ?: "Elige un canal",
                    color = EyedText,
                    fontWeight = FontWeight.Bold,
                    fontSize = 26.sp
                )
                Text(
                    selectedGuild?.name ?: "Primero elige un servidor",
                    color = EyedMuted,
                    fontSize = 14.sp
                )
                Spacer(Modifier.height(14.dp))
                LevelBars(active = state.listening)
                Spacer(Modifier.height(6.dp))
                Text(
                    if (state.listening) "Sigue en segundo plano con la notificación"
                    else "1 servidor · 2 canal · 3 escuchar",
                    color = EyedMuted,
                    fontSize = 12.sp
                )
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        onClick = if (state.listening) onStop else onStart,
                        enabled = state.listening || (state.consented && state.selectedChannelId.isNotBlank()),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (state.listening) EyedDanger else EyedAccent,
                            contentColor = if (state.listening) Color.White else Color(0xFF04201A)
                        ),
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.weight(1f).height(54.dp)
                    ) {
                        Text(
                            if (state.listening) "Detener" else "Escuchar",
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 16.sp
                        )
                    }
                    Button(
                        onClick = onDeaf,
                        enabled = state.listening,
                        colors = ButtonDefaults.buttonColors(containerColor = EyedSurface2),
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.height(54.dp)
                    ) {
                        Text(if (state.selfDeaf) "Oír bot" else "Mute bot", color = EyedText)
                    }
                }
            }
        }

        SurfaceCard {
            Text("Dónde escuchar", fontWeight = FontWeight.SemiBold, color = EyedText)
            Spacer(Modifier.height(12.dp))
            PickerField(
                label = "Servidor",
                value = selectedGuild?.name ?: "Toca para elegir",
                image = selectedGuild?.iconUrl,
                enabled = !state.listening
            ) { pickGuild = true }
            Spacer(Modifier.height(10.dp))
            PickerField(
                label = "Canal de voz",
                value = selectedChannel?.let { ch ->
                    val n = ch.memberCount
                    if (n > 0) "${ch.name} · $n conectados" else ch.name
                } ?: if (state.selectedGuildId.isBlank()) "Elige servidor antes" else "Toca para elegir",
                enabled = !state.listening && state.selectedGuildId.isNotBlank()
            ) { pickChannel = true }
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = state.consented,
                    onCheckedChange = onConsent,
                    enabled = !state.listening
                )
                Text(
                    "Consentimiento de quienes están en el canal",
                    color = EyedMuted,
                    fontSize = 13.sp
                )
            }
        }
    }

    if (pickGuild) {
        ChoiceDialog(
            title = "Servidor",
            onDismiss = { pickGuild = false }
        ) {
            if (state.guilds.isEmpty()) {
                Text("No hay servidores disponibles.", color = EyedMuted)
            } else {
                state.guilds.forEach { guild ->
                    DialogChoiceRow(
                        title = guild.name,
                        subtitle = if (guild.id == state.selectedGuildId) "Actual" else null,
                        image = guild.iconUrl,
                        selected = guild.id == state.selectedGuildId
                    ) {
                        onSelectGuild(guild.id)
                        pickGuild = false
                    }
                }
            }
        }
    }

    if (pickChannel) {
        ChoiceDialog(
            title = "Canal de voz",
            onDismiss = { pickChannel = false }
        ) {
            if (state.channels.isEmpty()) {
                Text("No hay canales de voz en este servidor.", color = EyedMuted)
            } else {
                state.channels.forEach { channel ->
                    val tags = buildList {
                        if (channel.memberCount > 0) add("${channel.memberCount} conectados")
                        if (channel.botConnected) add("bot")
                        if (channel.ttsSession) add("TTS")
                    }.joinToString(" · ").ifBlank { "vacío" }
                    DialogChoiceRow(
                        title = channel.name,
                        subtitle = tags,
                        selected = channel.id == state.selectedChannelId
                    ) {
                        onSelectChannel(channel.id)
                        pickChannel = false
                    }
                }
            }
        }
    }
}

@Composable
private fun PickerField(
    label: String,
    value: String,
    image: String? = null,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    Column {
        Text(label, color = EyedMuted, fontSize = 12.sp)
        Spacer(Modifier.height(6.dp))
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(if (enabled) EyedSurface2 else EyedSurface2.copy(alpha = 0.5f))
                .border(1.dp, EyedLine, RoundedCornerShape(16.dp))
                .clickable(enabled = enabled, onClick = onClick)
                .padding(horizontal = 14.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (!image.isNullOrBlank()) {
                AsyncImage(
                    model = image,
                    contentDescription = null,
                    modifier = Modifier.size(28.dp).clip(RoundedCornerShape(8.dp))
                )
                Spacer(Modifier.width(10.dp))
            }
            Text(value, color = EyedText, modifier = Modifier.weight(1f), fontWeight = FontWeight.Medium)
            Icon(Icons.Default.ExpandMore, null, tint = EyedMuted)
        }
    }
}

@Composable
private fun ChoiceDialog(
    title: String,
    onDismiss: () -> Unit,
    content: @Composable () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = EyedSurface,
        title = { Text(title, color = EyedText, fontWeight = FontWeight.SemiBold) },
        text = {
            Column(
                Modifier
                    .fillMaxWidth()
                    .height(360.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) { content() }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Cerrar", color = EyedAccent2) }
        }
    )
}

@Composable
private fun DialogChoiceRow(
    title: String,
    subtitle: String? = null,
    image: String? = null,
    selected: Boolean,
    onClick: () -> Unit
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(if (selected) EyedAccent.copy(0.14f) else EyedSurface2)
            .clickable(onClick = onClick)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (!image.isNullOrBlank()) {
            AsyncImage(model = image, contentDescription = null, modifier = Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)))
            Spacer(Modifier.width(10.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, color = EyedText, fontWeight = FontWeight.Medium)
            if (!subtitle.isNullOrBlank()) Text(subtitle, color = EyedMuted, fontSize = 12.sp)
        }
    }
}

@Composable
private fun LevelBars(active: Boolean) {
    Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.Bottom) {
        val heights = listOf(10, 18, 28, 16, 24, 12, 22)
        heights.forEachIndexed { idx, base ->
            val target = if (active) (base + ((idx * 9) % 14)).toFloat() else 8f
            val h by animateFloatAsState(target, label = "bar$idx")
            Box(
                Modifier
                    .width(7.dp)
                    .height(h.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(if (active) EyedOk.copy(0.35f + idx * 0.07f) else Color.White.copy(0.1f))
            )
        }
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(text, color = EyedMuted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
}

@Composable
private fun SelectRow(
    title: String,
    subtitle: String,
    selected: Boolean,
    image: String? = null,
    onClick: () -> Unit
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(if (selected) EyedAccent.copy(0.12f) else EyedSurface.copy(0.75f))
            .border(1.dp, if (selected) EyedAccent.copy(0.45f) else EyedLine, RoundedCornerShape(18.dp))
            .clickable(onClick = onClick)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (!image.isNullOrBlank()) {
            AsyncImage(model = image, contentDescription = null, modifier = Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)))
            Spacer(Modifier.width(10.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, color = EyedText, fontWeight = FontWeight.Medium)
            Text(subtitle, color = EyedMuted, fontSize = 12.sp)
        }
    }
}

@Composable
private fun HomeScreen(state: UiState, onRefresh: () -> Unit) {
    val stats = state.stats
    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            SurfaceCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Resumen", fontWeight = FontWeight.SemiBold, color = EyedText)
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
                Spacer(Modifier.height(8.dp))
                if (stats == null) Text("Sin datos", color = EyedMuted)
                else {
                    StatGrid(
                        "Servidores" to "${stats.guilds}",
                        "Usuarios" to "${stats.users}",
                        "Canales" to "${stats.channels}",
                        "Ping" to (stats.ping?.let { "$it ms" } ?: "—"),
                        "Comandos" to "${stats.commands}",
                        "Node" to (stats.nodeVersion ?: "—")
                    )
                }
            }
        }
    }
}

@Composable
private fun StatGrid(vararg pairs: Pair<String, String>) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        pairs.toList().chunked(2).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                row.forEach { (label, value) ->
                    Column(
                        Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(16.dp))
                            .background(EyedSurface2)
                            .padding(12.dp)
                    ) {
                        Text(label, color = EyedMuted, fontSize = 11.sp)
                        Text(value, color = EyedText, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    }
                }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun PeopleScreen(state: UiState, onRefresh: () -> Unit, onBilling: (String, String) -> Unit) {
    var expandedId by remember { mutableStateOf<String?>(null) }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 16.dp)) {
        item {
            SurfaceCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column {
                        Text("Usuarios", fontWeight = FontWeight.SemiBold, color = EyedText)
                        Text(state.registrySummary.ifBlank { "Toca uno para Plus+/prueba" }, color = EyedMuted, fontSize = 12.sp)
                    }
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
            }
        }
        items(state.users.take(40), key = { it.userId }) { user: RegistryUser ->
            val open = expandedId == user.userId
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(EyedSurface.copy(0.9f))
                    .border(1.dp, EyedLine, RoundedCornerShape(16.dp))
                    .clickable { expandedId = if (open) null else user.userId }
                    .padding(12.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AsyncImage(model = user.avatarUrl, contentDescription = null, modifier = Modifier.size(40.dp).clip(CircleShape))
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(user.globalName.ifBlank { user.username }, color = EyedText, fontWeight = FontWeight.Medium)
                        Text("${user.loginCount} accesos · ${user.managedGuildCount} guilds", color = EyedMuted, fontSize = 12.sp)
                    }
                    Text(if (user.billing.active) "Plus+" else user.billing.status, color = if (user.billing.active) EyedOk else EyedMuted, fontSize = 12.sp)
                }
                if (open) {
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        TextButton(onClick = { onBilling(user.userId, "grant") }) { Text("Plus 30d") }
                        TextButton(onClick = { onBilling(user.userId, "trial") }) { Text("Prueba 7d") }
                        TextButton(onClick = { onBilling(user.userId, "revoke") }) { Text("Quitar") }
                    }
                }
            }
        }
    }
}

@Composable
private fun BotsScreen(state: UiState, onRefresh: () -> Unit, onToggle: (BotItem) -> Unit) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            SurfaceCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Bots auxiliares", fontWeight = FontWeight.SemiBold, color = EyedText)
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
            }
        }
        items(state.bots, key = { it.id }) { bot ->
            SurfaceCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AsyncImage(model = bot.avatarUrl, contentDescription = null, modifier = Modifier.size(42.dp).clip(CircleShape))
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(bot.label ?: bot.username ?: bot.id, color = EyedText, fontWeight = FontWeight.Medium)
                        Text(bot.username ?: bot.id, color = EyedMuted, fontSize = 12.sp)
                    }
                    Switch(checked = bot.panelEnabled, onCheckedChange = { onToggle(bot) })
                }
            }
        }
    }
}

@Composable
private fun MoreScreen(
    state: UiState,
    page: String,
    onOpen: (String) -> Unit,
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onRefreshGuilds: () -> Unit,
    onPatchGuild: (String, String, Boolean) -> Unit,
    onRefreshLogs: () -> Unit,
    onSaveApi: (String) -> Unit,
    onCheckUpdate: () -> Unit,
    onInstallUpdate: () -> Unit
) {
    when (page) {
        "guilds" -> {
            LaunchedEffect(Unit) { onRefreshGuilds() }
            GuildControlScreen(state, onBack, onRefreshGuilds, onPatchGuild)
        }
        "logs" -> {
            LaunchedEffect(Unit) { onRefreshLogs() }
            LogsScreen(state, onBack, onRefreshLogs)
        }
        "settings" -> SettingsScreen(state, onBack, onLogout, onSaveApi, onCheckUpdate, onInstallUpdate)
        else -> {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    SurfaceCard {
                        Text("Más", fontWeight = FontWeight.SemiBold, color = EyedText)
                        Spacer(Modifier.height(10.dp))
                        MoreTile("Servidores", "Control del bot principal") { onOpen("guilds") }
                        Spacer(Modifier.height(8.dp))
                        MoreTile("Logs", "Eventos del bot") { onOpen("logs") }
                        Spacer(Modifier.height(8.dp))
                        MoreTile("Ajustes y actualizaciones", "API, versión e instalar APK") { onOpen("settings") }
                    }
                }
            }
        }
    }
}

@Composable
private fun MoreTile(title: String, subtitle: String, onClick: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(EyedSurface2)
            .clickable(onClick = onClick)
            .padding(14.dp)
    ) {
        Text(title, color = EyedText, fontWeight = FontWeight.Medium)
        Text(subtitle, color = EyedMuted, fontSize = 12.sp)
    }
}

@Composable
private fun GuildControlScreen(
    state: UiState,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
    onPatch: (String, String, Boolean) -> Unit
) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            SurfaceCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = onBack) { Text("← Volver", color = EyedAccent2) }
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
                Text("Control de servidores", fontWeight = FontWeight.SemiBold, color = EyedText)
            }
        }
        items(state.guildControls.take(80), key = { it.guildId }) { g: GuildControlItem ->
            SurfaceCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AsyncImage(model = g.iconUrl, contentDescription = null, modifier = Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(g.name, color = EyedText, fontWeight = FontWeight.Medium)
                        Text(g.guildId, color = EyedMuted, fontSize = 11.sp)
                    }
                }
                Spacer(Modifier.height(8.dp))
                ToggleLine("Sin comandos", g.commandsDisabled) { onPatch(g.guildId, "commandsDisabled", it) }
                ToggleLine("Sin recolección", g.dataCollectionDisabled) { onPatch(g.guildId, "dataCollectionDisabled", it) }
                ToggleLine("Oculto del panel", g.hiddenFromPanel) { onPatch(g.guildId, "hiddenFromPanel", it) }
            }
        }
    }
}

@Composable
private fun ToggleLine(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = EyedText)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
private fun LogsScreen(state: UiState, onBack: () -> Unit, onRefresh: () -> Unit) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        item {
            SurfaceCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = onBack) { Text("← Volver", color = EyedAccent2) }
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
                Text("Logs", fontWeight = FontWeight.SemiBold, color = EyedText)
            }
        }
        items(state.logs) { log ->
            Text(
                "[${log.level}] ${log.message}",
                color = when (log.level) {
                    "error" -> EyedDanger
                    "warn" -> EyedWarn
                    else -> EyedMuted
                },
                fontSize = 12.sp,
                modifier = Modifier.padding(horizontal = 4.dp)
            )
        }
    }
}

@Composable
private fun SettingsScreen(
    state: UiState,
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onSaveApi: (String) -> Unit,
    onCheckUpdate: () -> Unit,
    onInstallUpdate: () -> Unit
) {
    var api by remember(state.apiBase) { mutableStateOf(state.apiBase) }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(bottom = 20.dp)) {
        item {
            SurfaceCard {
                TextButton(onClick = onBack) { Text("← Volver", color = EyedAccent2) }
                Text("Actualizaciones", fontWeight = FontWeight.SemiBold, color = EyedText)
                Spacer(Modifier.height(6.dp))
                Text("Versión instalada: ${state.localVersion} (${state.localVersionCode})", color = EyedMuted, fontSize = 12.sp)
                if (state.update != null) {
                    Text(
                        "Servidor: ${state.update.versionName} (${state.update.versionCode})",
                        color = EyedMuted,
                        fontSize = 12.sp
                    )
                }
                Spacer(Modifier.height(10.dp))
                if (state.updateDownloading) {
                    LinearProgressIndicator(
                        progress = { state.updateProgress / 100f },
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                        color = EyedAccent,
                        trackColor = Color.White.copy(0.08f)
                    )
                    Spacer(Modifier.height(8.dp))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = onCheckUpdate,
                        enabled = !state.updateChecking && !state.updateDownloading,
                        colors = ButtonDefaults.buttonColors(containerColor = EyedSurface2),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Text(if (state.updateChecking) "Buscando…" else "Buscar", color = EyedText)
                    }
                    Button(
                        onClick = onInstallUpdate,
                        enabled = state.update?.available == true && !state.updateDownloading,
                        colors = ButtonDefaults.buttonColors(containerColor = EyedAccent, contentColor = Color(0xFF04201A)),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Text("Instalar")
                    }
                }
                if (state.update?.available == true) {
                    Spacer(Modifier.height(8.dp))
                    Text(state.update.notes, color = EyedMuted, fontSize = 12.sp)
                }
            }
        }
        item {
            SurfaceCard {
                Text("API", fontWeight = FontWeight.SemiBold, color = EyedText)
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(value = api, onValueChange = { api = it }, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = { onSaveApi(api) },
                    colors = ButtonDefaults.buttonColors(containerColor = EyedAccent, contentColor = Color(0xFF04201A)),
                    shape = RoundedCornerShape(14.dp)
                ) { Text("Guardar API") }
            }
        }
        item {
            SurfaceCard {
                Text(state.displayName, color = EyedText, fontWeight = FontWeight.Medium)
                Text("Sesión owner activa", color = EyedMuted, fontSize = 12.sp)
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = onLogout,
                    colors = ButtonDefaults.buttonColors(containerColor = EyedDanger),
                    shape = RoundedCornerShape(14.dp)
                ) { Text("Cerrar sesión") }
            }
        }
    }
}
