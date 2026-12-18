package me.eyedcomun.eyedowner.auth

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import me.eyedcomun.eyedowner.EyedOwnerApp
import me.eyedcomun.eyedowner.data.ApiClient
import me.eyedcomun.eyedowner.data.ApiException
import me.eyedcomun.eyedowner.data.SessionStore
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Solo se usa para Discord OAuth. La UI de la app es nativa;
 * aquí capturamos la cookie de sesión de EyedBot (`tulabot.session`).
 */
class LoginActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private val finishing = AtomicBoolean(false)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val session = EyedOwnerApp.instance.sessionStore
        val base = session.apiBase.trimEnd('/')

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            // Discord rechaza UAs de WebView genéricos.
            settings.userAgentString =
                "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 " +
                    "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
            cookieManager.setAcceptThirdPartyCookies(this, true)

            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    // No capturar aquí: /callback y redirects prematuros abortarían el OAuth.
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    // Esperar un instante a que CookieManager reciba Set-Cookie del redirect.
                    view?.postDelayed({ maybeCapture(url, session) }, 350)
                }

                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val next = request?.url?.toString().orEmpty()
                    // Dejar que el WebView navegue; solo observamos al terminar la página.
                    if (isSuccessUrl(next, session)) {
                        // Forzar evaluación tras el redirect final.
                        view?.post { maybeCapture(next, session) }
                    }
                    return false
                }
            }
        }

        setContentView(FrameLayout(this).apply {
            addView(webView, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        })

        // next dedicado para app nativa (misma ruta owner-app en servidor).
        val loginUrl = "$base/auth/discord?next=${java.net.URLEncoder.encode("/owner-app/", "UTF-8")}"
        webView.loadUrl(loginUrl)
    }

    private fun isSuccessUrl(url: String, session: SessionStore): Boolean {
        if (url.isBlank()) return false
        val hostOk = url.contains("eyedbot.eyedcomun.me") ||
            url.startsWith(session.apiBase.trimEnd('/'))
        if (!hostOk) return false
        if (url.contains("/auth/discord") || url.contains("/callback") || url.contains("/login")) {
            return false
        }
        return url.contains("/owner-app")
    }

    private fun maybeCapture(url: String?, session: SessionStore) {
        if (url.isNullOrBlank() || finishing.get()) return
        if (!isSuccessUrl(url, session)) return

        CookieManager.getInstance().flush()
        session.captureCookiesFromWebView(session.apiBase)
        session.captureCookiesFromWebView(url)
        if (!session.hasSessionCookie()) return

        if (!finishing.compareAndSet(false, true)) return

        lifecycleScope.launch {
            val ok = verifySession(session)
            if (ok) {
                setResult(Activity.RESULT_OK, Intent().putExtra("ok", true))
                finish()
            } else {
                finishing.set(false)
                Toast.makeText(
                    this@LoginActivity,
                    "Sesión incompleta. Completa el login de Discord.",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    private suspend fun verifySession(session: SessionStore): Boolean = withContext(Dispatchers.IO) {
        try {
            val me = ApiClient(session).me()
            me.user != null
        } catch (_: ApiException) {
            // Reintentar una vez tras re-capturar cookies (Set-Cookie tardío).
            CookieManager.getInstance().flush()
            session.captureCookiesFromWebView(session.apiBase)
            try {
                ApiClient(session).me().user != null
            } catch (_: Exception) {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }
}
