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
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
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
import me.eyedcomun.eyedowner.ui.EyedDanger
import me.eyedcomun.eyedowner.ui.EyedMuted
import me.eyedcomun.eyedowner.ui.EyedOk
import me.eyedcomun.eyedowner.ui.EyedOwnerTheme
import me.eyedcomun.eyedowner.ui.EyedSurface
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
                ) {
                    vm.onLoginFinished()
                }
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
                    onSaveApi = vm::setApiBase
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
    onSaveApi: (String) -> Unit
) {
    var tab by remember { mutableStateOf(Tab.Audio) }
    var morePage by remember { mutableStateOf("menu") }

    Box(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(listOf(Color(0xFF1A1030), EyedBg))
            )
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
                        GlassDock(tab) {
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
                            .padding(horizontal = 14.dp)
                    ) {
                        Header(state)
                        Spacer(Modifier.height(10.dp))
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
                                onSaveApi = onSaveApi
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Header(state: UiState) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f)) {
            Text("EyedOwner", fontWeight = FontWeight.Bold, fontSize = 24.sp, color = Color.White)
            Text(
                if (state.listening) "Audio activo en segundo plano"
                else state.displayName.ifBlank { "Panel propietario nativo" },
                color = if (state.listening) EyedOk else EyedMuted,
                fontSize = 12.sp
            )
        }
        if (state.avatarUrl.isNotBlank()) {
            AsyncImage(
                model = state.avatarUrl,
                contentDescription = null,
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .border(1.5.dp, EyedAccent.copy(0.55f), CircleShape)
            )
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
        GlassCard {
            Text("EyedOwner", fontWeight = FontWeight.Bold, fontSize = 28.sp, color = Color.White)
            Spacer(Modifier.height(8.dp))
            Text(
                "App Android independiente. Se conecta a la API de EyedBot; no abre el panel web como interfaz.",
                color = EyedMuted
            )
            Spacer(Modifier.height(16.dp))
            if (state.message.isNotBlank()) {
                Text(state.message, color = EyedDanger)
                Spacer(Modifier.height(12.dp))
            }
            Button(
                onClick = onLogin,
                colors = ButtonDefaults.buttonColors(containerColor = EyedAccent),
                shape = RoundedCornerShape(999.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Entrar con Discord")
            }
        }
    }
}

@Composable
private fun GlassDock(tab: Tab, onSelect: (Tab) -> Unit) {
    NavigationBar(
        containerColor = Color(0xE01E1E26),
        tonalElevation = 0.dp,
        modifier = Modifier
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .navigationBarsPadding()
            .clip(RoundedCornerShape(28.dp))
            .border(1.dp, Color.White.copy(0.14f), RoundedCornerShape(28.dp))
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
                    selectedIconColor = EyedAccent2,
                    selectedTextColor = Color.White,
                    unselectedIconColor = EyedMuted,
                    unselectedTextColor = EyedMuted,
                    indicatorColor = Color.White.copy(0.1f)
                )
            )
        }
    }
}

@Composable
private fun GlassCard(content: @Composable () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(EyedSurface.copy(alpha = 0.88f))
            .border(1.dp, Color.White.copy(0.12f), RoundedCornerShape(22.dp))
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

    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(28.dp))
                    .background(
                        Brush.linearGradient(
                            listOf(
                                if (state.listening) Color(0xFF123528) else Color(0xFF24183A),
                                EyedSurface.copy(0.95f)
                            )
                        )
                    )
                    .border(1.dp, Color.White.copy(0.12f), RoundedCornerShape(28.dp))
                    .padding(20.dp)
            ) {
                Column {
                    Text(
                        if (state.listening) "EN VIVO" else "MONITOR DE VOZ",
                        color = if (state.listening) EyedOk else EyedAccent2,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        selectedChannel?.name ?: "Elige un canal",
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        fontSize = 26.sp
                    )
                    Text(
                        selectedGuild?.name ?: "Selecciona un servidor abajo",
                        color = EyedMuted,
                        fontSize = 14.sp
                    )
                    Spacer(Modifier.height(16.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        repeat(7) { idx ->
                            val h = if (state.listening) (10 + ((idx * 17) % 28)).dp else 8.dp
                            Box(
                                Modifier
                                    .width(8.dp)
                                    .height(h)
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(
                                        if (state.listening) EyedOk.copy(0.35f + idx * 0.08f)
                                        else Color.White.copy(0.12f)
                                    )
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Text(
                            if (state.listening) "Sigue sonando en segundo plano" else "Listo para escuchar",
                            color = EyedMuted,
                            fontSize = 12.sp
                        )
                    }
                    Spacer(Modifier.height(18.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(
                            onClick = if (state.listening) onStop else onStart,
                            enabled = state.listening || (state.consented && state.selectedChannelId.isNotBlank()),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (state.listening) EyedDanger else EyedOk
                            ),
                            shape = RoundedCornerShape(18.dp),
                            modifier = Modifier.weight(1f).height(52.dp)
                        ) {
                            Text(if (state.listening) "Detener" else "Escuchar ahora", fontWeight = FontWeight.SemiBold)
                        }
                        Button(
                            onClick = onDeaf,
                            enabled = state.listening,
                            colors = ButtonDefaults.buttonColors(containerColor = Color.White.copy(0.08f)),
                            shape = RoundedCornerShape(18.dp),
                            modifier = Modifier.height(52.dp)
                        ) {
                            Text(if (state.selfDeaf) "Oír bot" else "Mute bot", color = Color.White)
                        }
                    }
                }
            }
        }

        item {
            GlassCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = state.consented, onCheckedChange = onConsent)
                    Text(
                        "Confirmo que todos en el canal aceptan el monitor de audio.",
                        color = EyedMuted,
                        fontSize = 13.sp
                    )
                }
            }
        }

        item {
            Text("Servidor", color = EyedMuted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        }
        items(state.guilds, key = { it.id }) { guild ->
            SelectRow(
                title = guild.name,
                subtitle = if (state.selectedGuildId == guild.id) "Seleccionado" else "Toca para abrir canales",
                selected = state.selectedGuildId == guild.id,
                image = guild.iconUrl,
                onClick = { onSelectGuild(guild.id) }
            )
        }

        if (state.selectedGuildId.isNotBlank()) {
            item {
                Text("Canal de voz", color = EyedMuted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
            items(state.channels, key = { it.id }) { channel: ChannelItem ->
                val tags = buildList {
                    if (channel.memberCount > 0) add("${channel.memberCount} conectados")
                    if (channel.botConnected) add("bot dentro")
                    if (channel.ttsSession) add("TTS")
                }.joinToString(" · ").ifBlank { "sin gente" }
                SelectRow(
                    title = "# ${channel.name}",
                    subtitle = tags,
                    selected = state.selectedChannelId == channel.id,
                    onClick = { onSelectChannel(channel.id) }
                )
            }
            if (state.channels.isEmpty()) {
                item {
                    GlassCard {
                        Text("No hay canales de voz visibles en este servidor.", color = EyedMuted)
                    }
                }
            }
        }
    }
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
            .background(if (selected) EyedAccent.copy(0.18f) else EyedSurface.copy(0.7f))
            .border(1.dp, if (selected) EyedAccent.copy(0.5f) else Color.White.copy(0.08f), RoundedCornerShape(18.dp))
            .clickable(onClick = onClick)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (!image.isNullOrBlank()) {
            AsyncImage(model = image, contentDescription = null, modifier = Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)))
            Spacer(Modifier.width(10.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, color = Color.White, fontWeight = FontWeight.Medium)
            Text(subtitle, color = EyedMuted, fontSize = 12.sp)
        }
    }
}

@Composable
private fun HomeScreen(state: UiState, onRefresh: () -> Unit) {
    val stats = state.stats
    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            GlassCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Resumen", fontWeight = FontWeight.SemiBold, color = Color.White)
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
                            .background(Color.White.copy(0.04f))
                            .padding(12.dp)
                    ) {
                        Text(label, color = EyedMuted, fontSize = 11.sp)
                        Text(value, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    }
                }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun PeopleScreen(state: UiState, onRefresh: () -> Unit, onBilling: (String, String) -> Unit) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 16.dp)) {
        item {
            GlassCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Usuarios", fontWeight = FontWeight.SemiBold, color = Color.White)
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
                Text(state.registrySummary.ifBlank { "—" }, color = EyedMuted, fontSize = 12.sp)
            }
        }
        items(state.users.take(40), key = { it.userId }) { user: RegistryUser ->
            GlassCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AsyncImage(
                        model = user.avatarUrl,
                        contentDescription = null,
                        modifier = Modifier.size(42.dp).clip(CircleShape)
                    )
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(user.globalName.ifBlank { user.username }, color = Color.White, fontWeight = FontWeight.Medium)
                        Text("${user.loginCount} accesos · ${user.managedGuildCount} guilds", color = EyedMuted, fontSize = 12.sp)
                    }
                    Text(if (user.billing.active) "Plus+" else user.billing.status, color = if (user.billing.active) EyedOk else EyedMuted, fontSize = 12.sp)
                }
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

@Composable
private fun BotsScreen(state: UiState, onRefresh: () -> Unit, onToggle: (BotItem) -> Unit) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            GlassCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Bots auxiliares", fontWeight = FontWeight.SemiBold, color = Color.White)
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
            }
        }
        items(state.bots, key = { it.id }) { bot ->
            GlassCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AsyncImage(model = bot.avatarUrl, contentDescription = null, modifier = Modifier.size(42.dp).clip(CircleShape))
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(bot.label ?: bot.username ?: bot.id, color = Color.White, fontWeight = FontWeight.Medium)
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
    onSaveApi: (String) -> Unit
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
        "settings" -> SettingsScreen(state, onBack, onLogout, onSaveApi)
        else -> {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    GlassCard {
                        Text("Más herramientas", fontWeight = FontWeight.SemiBold, color = Color.White)
                        Spacer(Modifier.height(10.dp))
                        MoreTile("Servidores", "Control del bot principal") { onOpen("guilds") }
                        Spacer(Modifier.height(8.dp))
                        MoreTile("Logs", "Eventos del bot") { onOpen("logs") }
                        Spacer(Modifier.height(8.dp))
                        MoreTile("Ajustes", "API y cuenta") { onOpen("settings") }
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
            .background(Color.White.copy(0.05f))
            .clickable(onClick = onClick)
            .padding(14.dp)
    ) {
        Text(title, color = Color.White, fontWeight = FontWeight.Medium)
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
            GlassCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = onBack) { Text("← Volver", color = EyedAccent2) }
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
                Text("Control de servidores", fontWeight = FontWeight.SemiBold, color = Color.White)
            }
        }
        items(state.guildControls.take(80), key = { it.guildId }) { g: GuildControlItem ->
            GlassCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AsyncImage(model = g.iconUrl, contentDescription = null, modifier = Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(g.name, color = Color.White, fontWeight = FontWeight.Medium)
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
        Text(label, color = Color.White)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
private fun LogsScreen(state: UiState, onBack: () -> Unit, onRefresh: () -> Unit) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        item {
            GlassCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = onBack) { Text("← Volver", color = EyedAccent2) }
                    TextButton(onClick = onRefresh) { Text("Actualizar", color = EyedAccent2) }
                }
                Text("Logs", fontWeight = FontWeight.SemiBold, color = Color.White)
            }
        }
        items(state.logs) { log ->
            Text(
                "[${log.level}] ${log.message}",
                color = when (log.level) {
                    "error" -> EyedDanger
                    "warn" -> Color(0xFFFFD60A)
                    else -> EyedMuted
                },
                fontSize = 12.sp,
                modifier = Modifier.padding(horizontal = 4.dp)
            )
        }
    }
}

@Composable
private fun SettingsScreen(state: UiState, onBack: () -> Unit, onLogout: () -> Unit, onSaveApi: (String) -> Unit) {
    var api by remember(state.apiBase) { mutableStateOf(state.apiBase) }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        GlassCard {
            TextButton(onClick = onBack) { Text("← Volver", color = EyedAccent2) }
            Text("Ajustes", fontWeight = FontWeight.SemiBold, color = Color.White)
            Spacer(Modifier.height(8.dp))
            Text("URL API EyedBot", color = EyedMuted, fontSize = 12.sp)
            OutlinedTextField(value = api, onValueChange = { api = it }, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            Button(onClick = { onSaveApi(api) }, colors = ButtonDefaults.buttonColors(containerColor = EyedAccent), shape = RoundedCornerShape(999.dp)) {
                Text("Guardar API")
            }
        }
        GlassCard {
            Text(state.displayName, color = Color.White, fontWeight = FontWeight.Medium)
            Text("Sesión owner activa", color = EyedMuted, fontSize = 12.sp)
            Spacer(Modifier.height(8.dp))
            Button(onClick = onLogout, colors = ButtonDefaults.buttonColors(containerColor = EyedDanger), shape = RoundedCornerShape(999.dp)) {
                Text("Cerrar sesión")
            }
        }
    }
}
