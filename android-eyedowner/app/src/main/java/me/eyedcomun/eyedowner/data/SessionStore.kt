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

    fun isLoggedIn(): Boolean = cookieHeader.contains("connect.sid") || cookieHeader.length > 20

    fun captureCookiesFromWebView(url: String = apiBase) {
        val raw = CookieManager.getInstance().getCookie(url).orEmpty()
        if (raw.isNotBlank()) cookieHeader = raw
    }

    fun clear() {
        prefs.edit().clear().apply()
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        apiBase = DEFAULT_API_BASE
    }

    companion object {
        const val DEFAULT_API_BASE = "https://eyedbot.eyedcomun.me"
        private const val KEY_API_BASE = "api_base"
        private const val KEY_COOKIE = "cookie"
        private const val KEY_NAME = "name"
        private const val KEY_AVATAR = "avatar"
        private const val KEY_USER_ID = "user_id"
    }
}
