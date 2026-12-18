package me.eyedcomun.eyedowner.data

import org.json.JSONArray
import org.json.JSONObject

fun JSONObject.str(key: String, fallback: String = ""): String =
    if (isNull(key)) fallback else optString(key, fallback)

fun JSONObject.bool(key: String, fallback: Boolean = false): Boolean =
    if (isNull(key)) fallback else optBoolean(key, fallback)

fun JSONObject.int(key: String, fallback: Int = 0): Int =
    if (isNull(key)) fallback else optInt(key, fallback)

fun JSONObject.long(key: String, fallback: Long = 0L): Long =
    if (isNull(key)) fallback else optLong(key, fallback)

fun JSONArray.mapObjects(): List<JSONObject> =
    (0 until length()).mapNotNull { idx -> optJSONObject(idx) }

fun parseMe(raw: String): MeResponse {
    val root = JSONObject(raw)
    val userObj = root.optJSONObject("user")
    val user = if (userObj == null) null else UserPayload(
        id = userObj.str("id"),
        username = userObj.str("username"),
        global_name = if (userObj.isNull("global_name")) null else userObj.optString("global_name"),
        avatar = if (userObj.isNull("avatar")) null else userObj.optString("avatar")
    )
    return MeResponse(user = user, isOwner = root.bool("isOwner"))
}

fun parseGuilds(raw: String): GuildsResponse {
    val arr = JSONObject(raw).optJSONArray("guilds") ?: JSONArray()
    return GuildsResponse(
        guilds = arr.mapObjects().map {
            GuildItem(id = it.str("id"), name = it.str("name"), iconUrl = it.optString("iconUrl", null))
        }
    )
}

fun parseChannels(raw: String): ChannelsResponse {
    val arr = JSONObject(raw).optJSONArray("channels") ?: JSONArray()
    return ChannelsResponse(
        channels = arr.mapObjects().map {
            ChannelItem(
                id = it.str("id"),
                name = it.str("name"),
                type = it.str("type", "voice"),
                memberCount = it.int("memberCount", it.int("members")),
                botConnected = it.bool("botConnected"),
                ttsSession = it.bool("ttsSession")
            )
        }
    )
}

fun parseVoiceStatus(raw: String): VoiceStatus {
    val o = JSONObject(raw)
    return VoiceStatus(
        active = o.bool("active"),
        guildId = o.optString("guildId", null),
        guildName = o.optString("guildName", null),
        channelId = o.optString("channelId", null),
        channelName = o.optString("channelName", null),
        selfDeaf = o.bool("selfDeaf")
    )
}

fun parseTicket(raw: String): TicketResponse = TicketResponse(JSONObject(raw).str("ticket"))

fun parseStats(raw: String): StatsResponse {
    val o = JSONObject(raw)
    return StatsResponse(
        guilds = o.int("guilds"),
        users = o.int("users"),
        channels = o.int("channels"),
        commands = o.int("commands"),
        ping = if (o.isNull("ping")) null else o.optInt("ping"),
        uptime = o.long("uptime"),
        nodeVersion = o.optString("nodeVersion", null),
        platform = o.optString("platform", null)
    )
}

fun parseRegistry(raw: String): RegistryResponse {
    val root = JSONObject(raw)
    val summaryObj = root.optJSONObject("summary") ?: JSONObject()
    val users = (root.optJSONArray("users") ?: JSONArray()).mapObjects().map {
        val billing = it.optJSONObject("billing") ?: JSONObject()
        RegistryUser(
            userId = it.str("userId"),
            username = it.str("username"),
            globalName = it.str("globalName", it.str("username")),
            avatarUrl = it.optString("avatarUrl", null),
            loginCount = it.int("loginCount"),
            lastLoginAt = it.optString("lastLoginAt", null),
            managedGuildCount = it.int("managedGuildCount", it.int("guildCount")),
            billing = BillingInfo(active = billing.bool("active"), status = billing.str("status", "inactive"))
        )
    }
    return RegistryResponse(
        summary = RegistrySummary(
            totalLogins = summaryObj.int("totalLogins"),
            uniqueUsers = summaryObj.int("uniqueUsers"),
            uniqueGuildsSeen = summaryObj.int("uniqueGuildsSeen")
        ),
        users = users
    )
}

fun parseBots(raw: String): BotsResponse {
    val arr = JSONObject(raw).optJSONArray("bots") ?: JSONArray()
    return BotsResponse(
        bots = arr.mapObjects().map {
            BotItem(
                id = it.str("id"),
                label = it.optString("label", null),
                slug = it.optString("slug", null),
                username = it.optString("username", null),
                avatarUrl = it.optString("avatarUrl", null),
                panelEnabled = it.bool("panelEnabled")
            )
        }
    )
}

fun parseGuildControl(raw: String): GuildControlResponse {
    val arr = JSONObject(raw).optJSONArray("guilds") ?: JSONArray()
    return GuildControlResponse(
        guilds = arr.mapObjects().map {
            GuildControlItem(
                guildId = it.str("guildId"),
                name = it.str("name"),
                iconUrl = it.optString("iconUrl", null),
                memberCount = if (it.isNull("memberCount")) null else it.optInt("memberCount"),
                commandsDisabled = it.bool("commandsDisabled"),
                dataCollectionDisabled = it.bool("dataCollectionDisabled"),
                hiddenFromPanel = it.bool("hiddenFromPanel")
            )
        }
    )
}

fun parseLogs(raw: String): List<LogItem> {
    val arr = JSONArray(raw)
    return arr.mapObjects().map {
        LogItem(
            timestamp = it.str("timestamp"),
            level = it.str("level", "info"),
            message = it.str("message")
        )
    }
}
