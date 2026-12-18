package me.eyedcomun.eyedowner.ui

import android.app.Application
import android.content.Intent
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import me.eyedcomun.eyedowner.BuildConfig
import me.eyedcomun.eyedowner.EyedOwnerApp
import me.eyedcomun.eyedowner.data.ApiClient
import me.eyedcomun.eyedowner.data.ApiException
import me.eyedcomun.eyedowner.data.BotItem
import me.eyedcomun.eyedowner.data.ChannelItem
import me.eyedcomun.eyedowner.data.GuildControlItem
import me.eyedcomun.eyedowner.data.GuildItem
import me.eyedcomun.eyedowner.data.LogItem
import me.eyedcomun.eyedowner.data.RegistryUser
import me.eyedcomun.eyedowner.data.StatsResponse
import me.eyedcomun.eyedowner.update.AppUpdater
import me.eyedcomun.eyedowner.update.UpdateInfo
import me.eyedcomun.eyedowner.voice.VoiceMonitorService

data class UiState(
    val booting: Boolean = true,
    val loggedIn: Boolean = false,
    val isOwner: Boolean = false,
    val displayName: String = "",
    val avatarUrl: String = "",
    val message: String = "",
    val guilds: List<GuildItem> = emptyList(),
    val channels: List<ChannelItem> = emptyList(),
    val selectedGuildId: String = "",
    val selectedChannelId: String = "",
    val consented: Boolean = false,
    val listening: Boolean = false,
    val selfDeaf: Boolean = false,
    val stats: StatsResponse? = null,
    val users: List<RegistryUser> = emptyList(),
    val registrySummary: String = "",
    val bots: List<BotItem> = emptyList(),
    val guildControls: List<GuildControlItem> = emptyList(),
    val logs: List<LogItem> = emptyList(),
    val apiBase: String = "",
    val localVersion: String = BuildConfig.VERSION_NAME,
    val localVersionCode: Int = BuildConfig.VERSION_CODE,
    val update: UpdateInfo? = null,
    val updateChecking: Boolean = false,
    val updateDownloading: Boolean = false,
    val updateProgress: Int = 0
)

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val session = EyedOwnerApp.instance.sessionStore
    private val api = ApiClient(session)
    private val updater = AppUpdater(app, session)

    private val _state = MutableStateFlow(UiState(apiBase = session.apiBase))
    val state: StateFlow<UiState> = _state

    init {
        viewModelScope.launch { bootstrap() }
        viewModelScope.launch {
            while (isActive) {
                runCatching { checkUpdates(silent = true) }
                delay(5 * 60_000L)
            }
        }
    }

    private suspend fun bootstrap() {
        _state.update { it.copy(booting = true, apiBase = session.apiBase) }
        checkUpdates(silent = true)
        if (!session.isLoggedIn()) {
            _state.update { it.copy(booting = false, loggedIn = false, message = "Inicia sesión con Discord") }
            return
        }
        refreshMe()
    }

    fun toastConsumed() = _state.update { it.copy(message = "") }

    fun setConsent(value: Boolean) = _state.update { it.copy(consented = value) }

    fun setApiBase(value: String) {
        session.apiBase = value.ifBlank { "https://eyedbot.eyedcomun.me" }
        _state.update { it.copy(apiBase = session.apiBase, message = "API guardada") }
    }

    fun onLoginFinished() {
        session.captureCookiesFromWebView(session.apiBase)
        session.captureCookiesFromWebView("${session.apiBase}/owner-app/")
        viewModelScope.launch {
            if (!session.hasSessionCookie()) {
                _state.update {
                    it.copy(
                        booting = false,
                        loggedIn = false,
                        message = "No se recibió la sesión. Vuelve a intentar Entrar con Discord."
                    )
                }
                return@launch
            }
            refreshMe()
        }
    }

    fun logout() {
        getApplication<Application>().stopService(
            Intent(getApplication(), VoiceMonitorService::class.java).setAction(VoiceMonitorService.ACTION_STOP)
        )
        session.clear()
        _state.value = UiState(booting = false, loggedIn = false, apiBase = session.apiBase, message = "Sesión cerrada")
    }

    fun checkUpdates(silent: Boolean = false) = viewModelScope.launch {
        if (!silent) _state.update { it.copy(updateChecking = true) }
        try {
            val info = updater.check()
            _state.update {
                it.copy(
                    update = info,
                    updateChecking = false,
                    message = when {
                        silent -> it.message
                        info.available -> "Hay una actualización (${info.versionName})"
                        else -> "Ya tienes la última versión"
                    }
                )
            }
        } catch (e: Exception) {
            _state.update {
                it.copy(
                    updateChecking = false,
                    message = if (silent) it.message else (e.message ?: "No se pudo buscar actualización")
                )
            }
        }
    }

    fun installUpdate() = viewModelScope.launch {
        val info = _state.value.update ?: return@launch
        if (!info.available) return@launch
        _state.update { it.copy(updateDownloading = true, updateProgress = 0, message = "Descargando actualización…") }
        try {
            val file = updater.download(info.apkUrl) { progress ->
                _state.update { it.copy(updateProgress = progress) }
            }
            _state.update { it.copy(updateDownloading = false, updateProgress = 100, message = "Instala la actualización") }
            updater.install(file)
        } catch (e: Exception) {
            _state.update {
                it.copy(
                    updateDownloading = false,
                    message = e.message ?: "No se pudo actualizar"
                )
            }
        }
    }

    private suspend fun refreshMe() {
        try {
            val me = api.me()
            if (me.user == null) {
                _state.update { it.copy(booting = false, loggedIn = false, message = "Sesión inválida") }
                return
            }
            if (!me.isOwner) {
                _state.update { it.copy(booting = false, loggedIn = false, message = "Solo el propietario puede usar EyedOwner") }
                return
            }
            val name = me.user.global_name ?: me.user.username
            val avatar = if (!me.user.avatar.isNullOrBlank()) {
                "https://cdn.discordapp.com/avatars/${me.user.id}/${me.user.avatar}.png?size=128"
            } else {
                "https://cdn.discordapp.com/embed/avatars/0.png"
            }
            session.displayName = name
            session.avatarUrl = avatar
            session.userId = me.user.id
            _state.update {
                it.copy(
                    booting = false,
                    loggedIn = true,
                    isOwner = true,
                    displayName = name,
                    avatarUrl = avatar,
                    message = ""
                )
            }
            loadGuilds()
            loadOverview()
        } catch (e: ApiException) {
            _state.update { it.copy(booting = false, loggedIn = false, message = e.message) }
        } catch (e: Exception) {
            _state.update { it.copy(booting = false, loggedIn = false, message = e.message ?: "Error de red") }
        }
    }

    fun loadGuilds() = viewModelScope.launch {
        runCatching { api.voiceGuilds() }
            .onSuccess { res -> _state.update { it.copy(guilds = res.guilds) } }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudieron cargar servidores") } }
    }

    fun selectGuild(id: String) = viewModelScope.launch {
        _state.update { it.copy(selectedGuildId = id, selectedChannelId = "", channels = emptyList()) }
        runCatching { api.voiceChannels(id) }
            .onSuccess { res -> _state.update { it.copy(channels = res.channels) } }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudieron cargar canales") } }
    }

    fun selectChannel(id: String) = _state.update { it.copy(selectedChannelId = id) }

    fun startListening() {
        val s = _state.value
        if (s.selectedGuildId.isBlank() || s.selectedChannelId.isBlank()) {
            _state.update { it.copy(message = "Elige servidor y canal") }
            return
        }
        if (!s.consented) {
            _state.update { it.copy(message = "Marca el consentimiento") }
            return
        }
        val channelName = s.channels.firstOrNull { it.id == s.selectedChannelId }?.name ?: "Audio en vivo"
        val intent = Intent(getApplication(), VoiceMonitorService::class.java)
            .setAction(VoiceMonitorService.ACTION_START)
            .putExtra(VoiceMonitorService.EXTRA_GUILD_ID, s.selectedGuildId)
            .putExtra(VoiceMonitorService.EXTRA_CHANNEL_ID, s.selectedChannelId)
            .putExtra(VoiceMonitorService.EXTRA_CHANNEL_NAME, channelName)
        try {
            getApplication<Application>().startForegroundService(intent)
            _state.update { it.copy(listening = true, message = "Escuchando · sigue en segundo plano") }
        } catch (e: Exception) {
            _state.update { it.copy(listening = false, message = e.message ?: "No se pudo iniciar el audio") }
        }
    }

    fun stopListening() {
        getApplication<Application>().startService(
            Intent(getApplication(), VoiceMonitorService::class.java).setAction(VoiceMonitorService.ACTION_STOP)
        )
        _state.update { it.copy(listening = false, message = "Monitor detenido") }
    }

    fun toggleDeaf() = viewModelScope.launch {
        val next = !_state.value.selfDeaf
        runCatching { api.selfDeaf(next) }
            .onSuccess { status ->
                _state.update {
                    it.copy(
                        selfDeaf = status.selfDeaf,
                        message = if (status.selfDeaf) "Bot ensordecido" else "Bot escuchando"
                    )
                }
            }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudo cambiar deaf") } }
    }

    fun loadOverview() = viewModelScope.launch {
        runCatching { api.stats() }
            .onSuccess { stats -> _state.update { it.copy(stats = stats) } }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudo cargar resumen") } }
    }

    fun loadUsers() = viewModelScope.launch {
        runCatching { api.registry() }
            .onSuccess { reg ->
                _state.update {
                    it.copy(
                        users = reg.users,
                        registrySummary = "${reg.summary.uniqueUsers} usuarios · ${reg.summary.totalLogins} accesos"
                    )
                }
            }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudo cargar usuarios") } }
    }

    fun billing(userId: String, action: String) = viewModelScope.launch {
        runCatching { api.billing(userId, action, if (action == "trial") 7 else 30) }
            .onSuccess {
                _state.update { it.copy(message = "Billing actualizado") }
                loadUsers()
            }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "Error billing") } }
    }

    fun loadBots() = viewModelScope.launch {
        runCatching { api.bots() }
            .onSuccess { res -> _state.update { it.copy(bots = res.bots) } }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudieron cargar bots") } }
    }

    fun toggleBot(bot: BotItem) = viewModelScope.launch {
        runCatching { api.toggleBotPanel(bot.id, !bot.panelEnabled) }
            .onSuccess {
                _state.update { it.copy(message = "Bot actualizado") }
                loadBots()
            }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "Error bot") } }
    }

    fun loadGuildControls() = viewModelScope.launch {
        runCatching { api.guildControl() }
            .onSuccess { res -> _state.update { it.copy(guildControls = res.guilds) } }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudo cargar control") } }
    }

    fun patchGuild(guildId: String, key: String, value: Boolean) = viewModelScope.launch {
        runCatching { api.patchGuildControl(guildId, key, value) }
            .onSuccess {
                _state.update { state ->
                    state.copy(
                        guildControls = state.guildControls.map { g ->
                            if (g.guildId != guildId) g else when (key) {
                                "commandsDisabled" -> g.copy(commandsDisabled = value)
                                "dataCollectionDisabled" -> g.copy(dataCollectionDisabled = value)
                                "hiddenFromPanel" -> g.copy(hiddenFromPanel = value)
                                else -> g
                            }
                        },
                        message = "Servidor actualizado"
                    )
                }
            }
            .onFailure { err ->
                _state.update { it.copy(message = err.message ?: "Error al actualizar servidor") }
                loadGuildControls()
            }
    }

    fun loadLogs() = viewModelScope.launch {
        runCatching { api.logs() }
            .onSuccess { logs -> _state.update { it.copy(logs = logs) } }
            .onFailure { err -> _state.update { it.copy(message = err.message ?: "No se pudieron cargar logs") } }
    }
}
