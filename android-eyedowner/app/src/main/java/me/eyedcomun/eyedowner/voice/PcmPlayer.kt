package me.eyedcomun.eyedowner.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

/**
 * Cola de paquetes PCM 48 kHz mono (como el panel web):
 * preroll para evitar cortes, sin boost ni soft-clip que coloreen el sonido.
 */
class PcmPlayer(
    private val sampleRate: Int = 48_000
) {
    private val running = AtomicBoolean(false)
    private val queue = ArrayBlockingQueue<ShortArray>(512)
    private var track: AudioTrack? = null
    private var thread: Thread? = null

    @Volatile var level: Float = 0f
        private set

    fun start() {
        if (running.getAndSet(true)) return
        queue.clear()
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(sampleRate / 4 * 2)
        track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .setLegacyStreamType(AudioManager.STREAM_MUSIC)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(sampleRate)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(minBuf * 4)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
            .also {
                it.setVolume(1f)
                it.play()
            }

        thread = Thread({
            var primed = false
            val prerollPackets = 5 // ~100 ms si llegan paquetes de ~20 ms
            while (running.get()) {
                if (!primed) {
                    if (queue.size < prerollPackets) {
                        try {
                            Thread.sleep(5)
                        } catch (_: InterruptedException) {
                            break
                        }
                        continue
                    }
                    primed = true
                }
                val chunk = try {
                    queue.poll(40, TimeUnit.MILLISECONDS)
                } catch (_: InterruptedException) {
                    break
                }
                if (chunk == null) {
                    // Underrun breve: no escribimos silencio (evita “clicks”).
                    continue
                }
                var peak = 0
                for (s in chunk) peak = maxOf(peak, abs(s.toInt()))
                level = level * 0.75f + (peak / 32768f) * 0.25f
                val t = track ?: continue
                if (t.playState != AudioTrack.PLAYSTATE_PLAYING) {
                    runCatching { t.play() }
                }
                t.write(chunk, 0, chunk.size, AudioTrack.WRITE_BLOCKING)
            }
        }, "eyed-pcm-out").also {
            it.isDaemon = true
            it.priority = Thread.MAX_PRIORITY
            it.start()
        }
    }

    fun writeFrame(payload: ByteArray) {
        if (!running.get()) return
        if (payload.size < 5 || payload[0].toInt() != 2) return
        val start = 3
        val bytes = payload.size - start
        if (bytes < 2 || bytes % 2 != 0) return
        val samples = bytes / 2
        val out = ShortArray(samples)
        var i = 0
        while (i < samples) {
            val lo = payload[start + i * 2].toInt() and 0xff
            val hi = payload[start + i * 2 + 1].toInt()
            out[i] = ((hi shl 8) or lo).toShort()
            i++
        }
        // Si hay presión, descarta el más viejo para no acumular latencia.
        while (!queue.offer(out)) {
            queue.poll()
        }
    }

    fun stop() {
        running.set(false)
        level = 0f
        queue.clear()
        try {
            thread?.interrupt()
            thread?.join(700)
        } catch (_: Exception) {
        }
        thread = null
        try {
            track?.pause()
            track?.flush()
            track?.stop()
        } catch (_: Exception) {
        }
        try {
            track?.release()
        } catch (_: Exception) {
        }
        track = null
    }
}
