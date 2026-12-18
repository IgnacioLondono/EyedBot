package me.eyedcomun.eyedowner.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import me.eyedcomun.eyedowner.EyedOwnerApp
import me.eyedcomun.eyedowner.MainActivity
import me.eyedcomun.eyedowner.R
import me.eyedcomun.eyedowner.data.ApiClient
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class VoiceMonitorService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val player = PcmPlayer()
    private var socket: WebSocket? = null
    private var job: Job? = null
    private val active = AtomicBoolean(false)
    private val frames = AtomicLong(0)
    private var wakeLock: PowerManager.WakeLock? = null
    private var focusRequest: AudioFocusRequest? = null
    private var channelLabel: String = "Audio en vivo"

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopInternal(stopBot = true)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START -> {
                val guildId = intent.getStringExtra(EXTRA_GUILD_ID).orEmpty()
                val channelId = intent.getStringExtra(EXTRA_CHANNEL_ID).orEmpty()
                channelLabel = intent.getStringExtra(EXTRA_CHANNEL_NAME).orEmpty().ifBlank { "Audio en vivo" }
                if (guildId.isBlank() || channelId.isBlank()) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                startAsForeground(channelLabel)
                acquireWakeLock()
                requestFocus()
                if (active.compareAndSet(false, true)) {
                    job = scope.launch { runSession(guildId, channelId) }
                }
            }
        }
        return START_STICKY
    }

    private fun startAsForeground(title: String) {
        val notification = buildNotification(title, "Conectando…")
        if (Build.VERSION.SDK_INT >= 29) {
            ServiceCompat.startForeground(
                this,
                NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private suspend fun runSession(guildId: String, channelId: String) {
        val session = EyedOwnerApp.instance.sessionStore
        val api = ApiClient(session)
        var attempt = 0
        try {
            api.startVoice(guildId, channelId)
            player.start()
            while (scope.isActive && active.get()) {
                attempt += 1
                val connected = connectOnce(api)
                if (!active.get() || !scope.isActive) break
                updateNotification(channelLabel, if (connected) "Reconectando…" else "Sin audio · reintento $attempt")
                delay((1500L * attempt).coerceAtMost(8_000L))
            }
        } catch (e: Exception) {
            updateNotification(channelLabel, "Error: ${e.message ?: "fallo"}")
            delay(1200)
            stopInternal(stopBot = true)
            stopSelf()
        }
    }

    private suspend fun connectOnce(api: ApiClient): Boolean {
        val ticket = try {
            api.voiceTicket().ticket
        } catch (_: Exception) {
            return false
        }
        frames.set(0)
        val client = OkHttpClient.Builder()
            .pingInterval(15, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .build()
        val request = Request.Builder()
            .url(api.wsAudioUrl(ticket))
            .header("Origin", apiBaseOrigin())
            .header("User-Agent", "EyedOwner-Native/2.0")
            .build()

        var failed = false
        var opened = false
        val latchDone = AtomicBoolean(false)
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                opened = true
                updateNotification(channelLabel, "Escuchando en segundo plano")
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                // JSON ready/status — ignore for playback
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                player.writeFrame(bytes.toByteArray())
                val n = frames.incrementAndGet()
                if (n == 1L || n % 250L == 0L) {
                    updateNotification(channelLabel, "En vivo · ${n} tramas")
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                failed = true
                latchDone.set(true)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                latchDone.set(true)
            }
        })

        while (active.get() && scope.isActive && !latchDone.get()) {
            delay(400)
        }
        try {
            socket?.close(1000, "reconnect")
        } catch (_: Exception) {
        }
        socket = null
        return opened && !failed
    }

    private fun apiBaseOrigin(): String =
        EyedOwnerApp.instance.sessionStore.apiBase.trimEnd('/').ifBlank { "https://eyedbot.eyedcomun.me" }

    private fun stopInternal(stopBot: Boolean) {
        active.set(false)
        try {
            socket?.close(1000, "stop")
        } catch (_: Exception) {
        }
        socket = null
        player.stop()
        job?.cancel()
        job = null
        releaseFocus()
        releaseWakeLock()
        if (stopBot) {
            scope.launch {
                runCatching {
                    ApiClient(EyedOwnerApp.instance.sessionStore).stopVoice()
                }
            }
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java)
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "eyedowner:voice").also {
            it.setReferenceCounted(false)
            it.acquire(6 * 60 * 60 * 1000L)
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
        wakeLock = null
    }

    private fun requestFocus() {
        val am = getSystemService(AudioManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setOnAudioFocusChangeListener { }
                .build()
            focusRequest = req
            am.requestAudioFocus(req)
        } else {
            @Suppress("DEPRECATION")
            am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
        }
    }

    private fun releaseFocus() {
        val am = getSystemService(AudioManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            focusRequest?.let { am.abandonAudioFocusRequest(it) }
        } else {
            @Suppress("DEPRECATION")
            am.abandonAudioFocus(null)
        }
        focusRequest = null
    }

    private fun updateNotification(title: String, text: String) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        manager.notify(NOTIF_ID, buildNotification(title, text))
    }

    private fun buildNotification(title: String, text: String): Notification {
        val channelId = "eyedowner_voice"
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(channelId, "Audio en vivo", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Reproduce el monitor de voz aunque la app esté en segundo plano"
                    setShowBadge(false)
                }
            )
        }
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 1,
            Intent(this, VoiceMonitorService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, channelId)
            .setContentTitle("EyedOwner · $title")
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_stat_eyed)
            .setContentIntent(open)
            .addAction(0, "Detener", stop)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()
    }

    override fun onDestroy() {
        stopInternal(stopBot = true)
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "me.eyedcomun.eyedowner.voice.START"
        const val ACTION_STOP = "me.eyedcomun.eyedowner.voice.STOP"
        const val EXTRA_GUILD_ID = "guildId"
        const val EXTRA_CHANNEL_ID = "channelId"
        const val EXTRA_CHANNEL_NAME = "channelName"
        private const val NOTIF_ID = 42
    }
}
