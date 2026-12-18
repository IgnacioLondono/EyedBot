package me.eyedcomun.eyedowner.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class ApiClient(private val session: SessionStore) {
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private val http = OkHttpClient.Builder()
        .connectTimeout(25, TimeUnit.SECONDS)
        .readTimeout(40, TimeUnit.SECONDS)
        .writeTimeout(40, TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    private fun url(path: String): String {
        val base = session.apiBase.trimEnd('/')
        val clean = if (path.startsWith("/")) path else "/$path"
        return base + clean
    }

    private fun requestBuilder(path: String): Request.Builder {
        val builder = Request.Builder()
            .url(url(path))
            .header("Accept", "application/json")
            .header("User-Agent", "EyedOwner-Native/2.0")
        val cookie = session.cookieHeader
        if (cookie.isNotBlank()) builder.header("Cookie", cookie)
        return builder
    }

    private suspend fun <T> execute(path: String, parser: (String) -> T, block: Request.Builder.() -> Request.Builder = { this }): T =
        withContext(Dispatchers.IO) {
            val request = requestBuilder(path).block().build()
            http.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val message = runCatching { org.json.JSONObject(body).optString("error") }.getOrNull()
                        ?.takeIf { it.isNotBlank() }
                        ?: "HTTP ${response.code}"
                    throw ApiException(response.code, message)
                }
                parser(body)
            }
        }

    suspend fun me(): MeResponse = execute("/api/user", ::parseMe)
    suspend fun voiceGuilds(): GuildsResponse = execute("/api/owner/voice-monitor/guilds", ::parseGuilds)
    suspend fun voiceChannels(guildId: String): ChannelsResponse =
        execute("/api/owner/voice-monitor/guilds/$guildId/channels", ::parseChannels)

    suspend fun startVoice(guildId: String, channelId: String): VoiceStatus =
        execute("/api/owner/voice-monitor/start", ::parseVoiceStatus) {
            post("""{"guildId":"$guildId","channelId":"$channelId","consented":true}""".toRequestBody(jsonType))
        }

    suspend fun stopVoice(): Unit = execute("/api/owner/voice-monitor/stop", { }) {
        post("{}".toRequestBody(jsonType))
    }

    suspend fun selfDeaf(selfDeaf: Boolean): VoiceStatus =
        execute("/api/owner/voice-monitor/self-deafen", ::parseVoiceStatus) {
            post("""{"selfDeaf":$selfDeaf}""".toRequestBody(jsonType))
        }

    suspend fun voiceTicket(): TicketResponse = execute("/api/owner/voice-monitor/ws-ticket", ::parseTicket)
    suspend fun stats(): StatsResponse = execute("/api/stats", ::parseStats)
    suspend fun registry(): RegistryResponse = execute("/api/admin/login-registry", ::parseRegistry)
    suspend fun bots(): BotsResponse = execute("/api/admin/bots", ::parseBots)
    suspend fun guildControl(): GuildControlResponse = execute("/api/admin/main-bot/guild-control", ::parseGuildControl)

    suspend fun patchGuildControl(guildId: String, key: String, value: Boolean) =
        execute("/api/admin/main-bot/guild-control/$guildId", { }) {
            put("""{"$key":$value}""".toRequestBody(jsonType))
        }

    suspend fun billing(userId: String, action: String, days: Int = 30) =
        execute("/api/admin/user/$userId/billing", { }) {
            val body = if (action == "revoke") """{"action":"revoke"}""" else """{"action":"$action","days":$days}"""
            put(body.toRequestBody(jsonType))
        }

    suspend fun logs(limit: Int = 80): List<LogItem> = execute("/api/logs?limit=$limit", ::parseLogs)

    suspend fun toggleBotPanel(botId: String, enabled: Boolean) =
        execute("/api/admin/bots/$botId", { }) {
            patch("""{"panelEnabled":$enabled}""".toRequestBody(jsonType))
        }

    fun wsAudioUrl(ticket: String): String {
        val base = session.apiBase.trimEnd('/')
            .replace("https://", "wss://")
            .replace("http://", "ws://")
        return "$base/api/owner/voice-monitor/audio?ticket=$ticket"
    }
}

class ApiException(val status: Int, override val message: String) : Exception(message)
