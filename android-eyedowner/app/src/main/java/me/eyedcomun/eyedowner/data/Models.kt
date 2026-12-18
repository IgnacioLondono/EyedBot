package me.eyedcomun.eyedowner.data

data class UserPayload(
    val id: String = "",
    val username: String = "",
    val global_name: String? = null,
    val avatar: String? = null
)

data class MeResponse(
    val user: UserPayload? = null,
    val isOwner: Boolean = false
)

data class GuildItem(val id: String = "", val name: String = "", val iconUrl: String? = null)
data class GuildsResponse(val guilds: List<GuildItem> = emptyList())

data class ChannelItem(
    val id: String = "",
    val name: String = "",
    val type: String = "voice",
    val memberCount: Int = 0,
    val botConnected: Boolean = false,
    val ttsSession: Boolean = false
)

data class ChannelsResponse(val channels: List<ChannelItem> = emptyList())

data class VoiceStatus(
    val active: Boolean = false,
    val guildId: String? = null,
    val guildName: String? = null,
    val channelId: String? = null,
    val channelName: String? = null,
    val selfDeaf: Boolean = false
)

data class TicketResponse(val ticket: String = "")

data class StatsResponse(
    val guilds: Int = 0,
    val users: Int = 0,
    val channels: Int = 0,
    val commands: Int = 0,
    val ping: Int? = null,
    val uptime: Long = 0,
    val nodeVersion: String? = null,
    val platform: String? = null
)

data class RegistrySummary(
    val totalLogins: Int = 0,
    val uniqueUsers: Int = 0,
    val uniqueGuildsSeen: Int = 0
)

data class BillingInfo(
    val active: Boolean = false,
    val status: String = "inactive"
)

data class RegistryUser(
    val userId: String = "",
    val username: String = "",
    val globalName: String = "",
    val avatarUrl: String? = null,
    val loginCount: Int = 0,
    val lastLoginAt: String? = null,
    val managedGuildCount: Int = 0,
    val billing: BillingInfo = BillingInfo()
)

data class RegistryResponse(
    val summary: RegistrySummary = RegistrySummary(),
    val users: List<RegistryUser> = emptyList()
)

data class BotItem(
    val id: String = "",
    val label: String? = null,
    val slug: String? = null,
    val username: String? = null,
    val avatarUrl: String? = null,
    val panelEnabled: Boolean = false
)

data class BotsResponse(val bots: List<BotItem> = emptyList())

data class GuildControlItem(
    val guildId: String = "",
    val name: String = "",
    val iconUrl: String? = null,
    val memberCount: Int? = null,
    val commandsDisabled: Boolean = false,
    val dataCollectionDisabled: Boolean = false,
    val hiddenFromPanel: Boolean = false
)

data class GuildControlResponse(val guilds: List<GuildControlItem> = emptyList())

data class LogItem(
    val timestamp: String = "",
    val level: String = "info",
    val message: String = ""
)

data class ApiError(val error: String = "Error")
