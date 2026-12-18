package me.eyedcomun.eyedowner.auth

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import me.eyedcomun.eyedowner.EyedOwnerApp
import me.eyedcomun.eyedowner.data.SessionStore

/**
 * Solo se usa para Discord OAuth. La UI de la app es nativa;
 * aquí capturamos la cookie de sesión de EyedBot.
 */
class LoginActivity : ComponentActivity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val session = EyedOwnerApp.instance.sessionStore
        val base = session.apiBase.trimEnd('/')

        CookieManager.getInstance().setAcceptCookie(true)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    maybeCapture(url, session)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    maybeCapture(url, session)
                }

                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    maybeCapture(request?.url?.toString(), session)
                    return false
                }
            }
        }

        setContentView(FrameLayout(this).apply {
            addView(webView, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        })

        val loginUrl = "$base/auth/discord?next=/owner-app/"
        webView.loadUrl(loginUrl)
    }

    private fun maybeCapture(url: String?, session: SessionStore) {
        if (url.isNullOrBlank()) return
        val hostOk = url.contains("eyedbot.eyedcomun.me") || url.startsWith(session.apiBase)
        if (!hostOk) return
        val pathOk = listOf("/owner-app", "/dashboard", "/settings", "/").any { marker ->
            url.contains(marker) && !url.contains("/auth/discord") && !url.contains("/login")
        }
        // Tras callback suele caer en / o /owner-app/
        val afterOauth = url.contains("/callback").not() && (
            url.contains("/owner-app") ||
                url.endsWith("eyedcomun.me/") ||
                url.contains("/dashboard")
            )
        if (!pathOk && !afterOauth) return

        CookieManager.getInstance().flush()
        session.captureCookiesFromWebView(session.apiBase)
        if (session.isLoggedIn()) {
            setResult(Activity.RESULT_OK, Intent().putExtra("ok", true))
            finish()
        }
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
