package me.eyedcomun.eyedowner.data

import android.content.Context
import android.webkit.CookieManager

class SessionStore(context: Context) {
    private val prefs = context.getSharedPreferences("eyedowner_session", Context.MODE_PRIVATE)

    var apiBase: String
        get() = prefs.getString(KEY_API_BASE, DEFAULT_API_BASE)?.trim()?.trimEnd('/') ?: DEFAULT_API_BASE
        set(value) = prefs.edit().putString(KEY_API_BASE, value.trim().trimEnd('/')).apply()

    var cookieHeader: String
        get() = prefs.getString(KEY_COOKIE, "") ?: ""
        set(value) = prefs.edit().putString(KEY_COOKIE, value).apply()

    var displayName: String
        get() = prefs.getString(KEY_NAME, "") ?: ""
        set(value) = prefs.edit().putString(KEY_NAME, value).apply()

    var avatarUrl: String
        get() = prefs.getString(KEY_AVATAR, "") ?: ""
        set(value) = prefs.edit().putString(KEY_AVATAR, value).apply()

    var userId: String
        get() = prefs.getString(KEY_USER_ID, "") ?: ""
        set(value) = prefs.edit().putString(KEY_USER_ID, value).apply()

    fun hasSessionCookie(): Boolean {
        val header = cookieHeader
        return SESSION_COOKIE_NAMES.any { name ->
            Regex("""(?:^|;\s*)${Regex.escape(name)}=""").containsMatchIn(header)
        }
    }

    fun isLoggedIn(): Boolean = hasSessionCookie()

    fun captureCookiesFromWebView(url: String = apiBase) {
        val manager = CookieManager.getInstance()
        val candidates = linkedSetOf(
            url,
            apiBase,
            "$apiBase/",
            "https://eyedbot.eyedcomun.me/",
            "https://eyedbot.eyedcomun.me"
        )
        val chunks = candidates.mapNotNull { candidate ->
            manager.getCookie(candidate)?.takeIf { it.isNotBlank() }
        }
        if (chunks.isEmpty()) return

        val merged = linkedMapOf<String, String>()
        for (chunk in chunks) {
            for (part in chunk.split(';')) {
                val trimmed = part.trim()
                if (trimmed.isEmpty() || !trimmed.contains('=')) continue
                val name = trimmed.substringBefore('=').trim()
                val value = trimmed.substringAfter('=').trim()
                if (name.isEmpty()) continue
                merged[name] = value
            }
        }
        if (merged.isEmpty()) return
        cookieHeader = merged.entries.joinToString("; ") { "${it.key}=${it.value}" }
    }

    fun clear() {
        val base = apiBase
        prefs.edit().clear().apply()
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        apiBase = base.ifBlank { DEFAULT_API_BASE }
    }

    companion object {
        const val DEFAULT_API_BASE = "https://eyedbot.eyedcomun.me"
        val SESSION_COOKIE_NAMES = listOf("tulabot.session", "connect.sid")
        private const val KEY_API_BASE = "api_base"
        private const val KEY_COOKIE = "cookie"
        private const val KEY_NAME = "name"
        private const val KEY_AVATAR = "avatar"
        private const val KEY_USER_ID = "user_id"
    }
}
