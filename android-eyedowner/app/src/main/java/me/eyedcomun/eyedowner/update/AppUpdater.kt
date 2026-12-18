package me.eyedcomun.eyedowner.update

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import me.eyedcomun.eyedowner.BuildConfig
import me.eyedcomun.eyedowner.data.SessionStore
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

data class UpdateInfo(
    val versionName: String,
    val versionCode: Int,
    val notes: String,
    val apkUrl: String,
    val available: Boolean
)

class AppUpdater(
    private val context: Context,
    private val session: SessionStore
) {
    private val http = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()

    suspend fun check(): UpdateInfo = withContext(Dispatchers.IO) {
        val base = session.apiBase.trimEnd('/')
        val req = Request.Builder()
            .url("$base/owner-app/version.json?t=${System.currentTimeMillis()}")
            .header("Accept", "application/json")
            .header("Cache-Control", "no-cache")
            .build()
        http.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("No se pudo consultar version.json (${resp.code})")
            val root = JSONObject(resp.body?.string().orEmpty())
            val apk = root.optJSONObject("apk")
            val remoteCode = when {
                apk != null && apk.has("versionCode") -> apk.optInt("versionCode")
                else -> root.optInt("build", 0)
            }
            val remoteName = when {
                apk != null && apk.optString("versionName").isNotBlank() -> apk.optString("versionName")
                else -> root.optString("version", "")
            }
            val path = when {
                apk != null && apk.optString("url").isNotBlank() -> apk.optString("url")
                else -> "/owner-app/eyedbot-owner.apk"
            }
            val apkUrl = if (path.startsWith("http")) path else base + path
            UpdateInfo(
                versionName = remoteName,
                versionCode = remoteCode,
                notes = root.optString("notes", "Nueva versión disponible"),
                apkUrl = apkUrl,
                available = remoteCode > BuildConfig.VERSION_CODE
            )
        }
    }

    suspend fun download(apkUrl: String, onProgress: (Int) -> Unit): File = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(apkUrl).header("Accept", "*/*").build()
        http.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("Descarga fallida (${resp.code})")
            val body = resp.body ?: throw IllegalStateException("Respuesta vacía")
            val total = body.contentLength()
            val out = File(context.cacheDir, "eyedowner-update.apk")
            body.byteStream().use { input ->
                out.outputStream().use { output ->
                    val buf = ByteArray(64 * 1024)
                    var readTotal = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        output.write(buf, 0, n)
                        readTotal += n
                        if (total > 0) onProgress(((readTotal * 100) / total).toInt().coerceIn(0, 100))
                    }
                    output.flush()
                }
            }
            onProgress(100)
            out
        }
    }

    fun install(apk: File) {
        if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
            val intent = Intent(
                android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            throw IllegalStateException("Activa «Instalar apps desconocidas» para EyedOwner y vuelve a actualizar.")
        }

        // Intent clásico con FileProvider: fiable en sideload y permite al usuario confirmar.
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apk)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    /** Alternativa PackageInstaller (sin UI de archivo); se deja por si se necesita más adelante. */
    fun installSession(apk: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        val sessionId = installer.createSession(params)
        installer.openSession(sessionId).use { session ->
            apk.inputStream().use { input ->
                session.openWrite("eyedowner", 0, apk.length()).use { out ->
                    input.copyTo(out)
                    session.fsync(out)
                }
            }
            val callback = PendingIntent.getBroadcast(
                context,
                sessionId,
                Intent(context, UpdateInstallReceiver::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            )
            session.commit(callback.intentSender)
        }
    }
}
