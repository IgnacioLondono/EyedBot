package me.eyedcomun.eyedowner.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.tanh

/**
 * Mezcla PCM int16 LE mono 48 kHz (tramas del voice-monitor) en un ring buffer
 * y reproduce a ritmo estable. Sin boost agresivo: evita la distorsión.
 */
class PcmPlayer(
    private val sampleRate: Int = 48_000
) {
    private val running = AtomicBoolean(false)
    private var track: AudioTrack? = null
    private var thread: Thread? = null

    // ~1.5 s de mezcla en float
    private val mix = FloatArray(sampleRate + sampleRate / 2)
    private var writePos = 0
    private var readPos = 0
    private var available = 0
    private val lock = Any()

    @Volatile var level: Float = 0f
        private set

    fun start() {
        if (running.getAndSet(true)) return
        synchronized(lock) {
            writePos = 0
            readPos = 0
            available = 0
        }
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(sampleRate / 5 * 2)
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
            .setBufferSizeInBytes(minBuf * 8)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
            .also {
                it.setVolume(1f)
                it.play()
            }

        thread = Thread({
            val chunkSamples = sampleRate / 50 // 20 ms
            val out = ShortArray(chunkSamples)
            val scratch = FloatArray(chunkSamples)
            while (running.get()) {
                val got = pull(scratch)
                if (got <= 0) {
                    try {
                        Thread.sleep(4)
                    } catch (_: InterruptedException) {
                        break
                    }
                    continue
                }
                var peak = 0f
                for (i in 0 until got) {
                    // Soft limit suave (sin clipping duro de un boost x2+)
                    val s = tanh(scratch[i] * 1.05f)
                    peak = maxOf(peak, abs(s))
                    out[i] = (s * 32767f).toInt().coerceIn(-32767, 32767).toShort()
                }
                level = level * 0.82f + peak * 0.18f
                val t = track
                if (t != null) {
                    t.write(out, 0, got, AudioTrack.WRITE_BLOCKING)
                }
            }
        }, "eyed-pcm-out").also {
            it.isDaemon = true
            it.priority = Thread.MAX_PRIORITY
            it.start()
        }
    }

    fun writeFrame(payload: ByteArray) {
        if (payload.size < 5 || payload[0].toInt() != 2) return
        val pcm = payload
        val start = 3
        val bytes = pcm.size - start
        if (bytes < 2 || bytes % 2 != 0) return
        val samples = bytes / 2
        synchronized(lock) {
            var wp = writePos
            var avail = available
            for (i in 0 until samples) {
                val lo = pcm[start + i * 2].toInt() and 0xff
                val hi = pcm[start + i * 2 + 1].toInt()
                val sample = ((hi shl 8) or lo).toShort().toInt() / 32768f
                if (avail < mix.size) {
                    mix[wp] = mix[wp] + sample
                    wp++
                    if (wp >= mix.size) wp = 0
                    avail++
                } else {
                    // Buffer lleno: avanza lectura (drop oldest) y sigue mezclando
                    mix[readPos] = 0f
                    readPos++
                    if (readPos >= mix.size) readPos = 0
                    avail--
                    mix[wp] = mix[wp] + sample
                    wp++
                    if (wp >= mix.size) wp = 0
                    avail++
                }
            }
            writePos = wp
            available = avail
        }
    }

    private fun pull(dst: FloatArray): Int {
        synchronized(lock) {
            if (available <= 0) return 0
            val n = min(dst.size, available)
            var rp = readPos
            for (i in 0 until n) {
                dst[i] = mix[rp]
                mix[rp] = 0f
                rp++
                if (rp >= mix.size) rp = 0
            }
            readPos = rp
            available -= n
            return n
        }
    }

    fun stop() {
        running.set(false)
        level = 0f
        try {
            thread?.interrupt()
            thread?.join(500)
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
        synchronized(lock) {
            writePos = 0
            readPos = 0
            available = 0
            mix.fill(0f)
        }
    }
}
