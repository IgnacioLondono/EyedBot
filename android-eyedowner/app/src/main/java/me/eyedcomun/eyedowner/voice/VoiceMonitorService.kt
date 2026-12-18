package me.eyedcomun.eyedowner.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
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

class VoiceMonitorService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val player = PcmPlayer()
    private var socket: WebSocket? = null
    private var job: Job? = null
    private val active = AtomicBoolean(false)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopInternal()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START -> {
                val guildId = intent.getStringExtra(EXTRA_GUILD_ID).orEmpty()
                val channelId = intent.getStringExtra(EXTRA_CHANNEL_ID).orEmpty()
                val channelName = intent.getStringExtra(EXTRA_CHANNEL_NAME).orEmpty()
                if (guildId.isBlank() || channelId.isBlank()) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                startForeground(NOTIF_ID, buildNotification(channelName.ifBlank { "Audio en vivo" }))
                if (active.compareAndSet(false, true)) {
                    job = scope.launch { runSession(guildId, channelId) }
                }
            }
        }
        return START_STICKY
    }

    private suspend fun runSession(guildId: String, channelId: String) {
        val session = EyedOwnerApp.instance.sessionStore
        val api = ApiClient(session)
        try {
            api.startVoice(guildId, channelId)
            val ticket = api.voiceTicket().ticket
            player.start()
            val client = OkHttpClient.Builder()
                .pingInterval(20, TimeUnit.SECONDS)
                .build()
            val request = Request.Builder().url(api.wsAudioUrl(ticket)).build()
            socket = client.newWebSocket(request, object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    player.writeFrame(bytes.toByteArray())
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    stopInternal()
                    stopSelf()
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    stopInternal()
                    stopSelf()
                }
            })
            while (scope.isActive && active.get()) {
                kotlinx.coroutines.delay(1000)
            }
        } catch (_: Exception) {
            stopInternal()
            stopSelf()
        }
    }

    private fun stopInternal() {
        active.set(false)
        try { socket?.close(1000, "stop") } catch (_: Exception) {}
        socket = null
        player.stop()
        job?.cancel()
        job = null
        scope.launch {
            runCatching {
                ApiClient(EyedOwnerApp.instance.sessionStore).stopVoice()
            }
        }
    }

    private fun buildNotification(title: String): Notification {
        val channelId = "eyedowner_voice"
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(channelId, "Audio en vivo", NotificationManager.IMPORTANCE_LOW)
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
            .setContentTitle("EyedOwner")
            .setContentText(title)
            .setSmallIcon(R.drawable.ic_stat_eyed)
            .setContentIntent(open)
            .addAction(0, "Detener", stop)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        stopInternal()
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
