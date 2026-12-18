package me.eyedcomun.eyedowner.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import kotlin.math.min

class PcmPlayer(
    private val sampleRate: Int = 48_000,
    private val gain: Float = 2.4f
) {
    private val running = AtomicBoolean(false)
    private var track: AudioTrack? = null
    @Volatile var level: Float = 0f
        private set

    fun start() {
        if (running.getAndSet(true)) return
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
            .setBufferSizeInBytes(minBuf * 6)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
            .also {
                it.setVolume(1f)
                it.play()
            }
    }

    fun writeFrame(payload: ByteArray) {
        // binary: [2][speakerId u16 LE][pcm int16 LE mono]
        if (payload.size < 5 || payload[0].toInt() != 2) return
        val pcm = payload.copyOfRange(3, payload.size)
        if (pcm.size < 2 || pcm.size % 2 != 0) return
        val boosted = amplify(pcm)
        val t = track ?: return
        if (t.playState != AudioTrack.PLAYSTATE_PLAYING) {
            runCatching { t.play() }
        }
        t.write(boosted, 0, boosted.size, AudioTrack.WRITE_BLOCKING)
    }

    private fun amplify(pcm: ByteArray): ByteArray {
        val out = ByteArray(pcm.size)
        var peak = 1
        var i = 0
        while (i + 1 < pcm.size) {
            val sample = ((pcm[i + 1].toInt() shl 8) or (pcm[i].toInt() and 0xff)).toShort().toInt()
            val boosted = (sample * gain).toInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt())
            peak = max(peak, kotlin.math.abs(boosted))
            out[i] = (boosted and 0xff).toByte()
            out[i + 1] = ((boosted shr 8) and 0xff).toByte()
            i += 2
        }
        level = min(1f, peak / 32768f)
        return out
    }

    fun stop() {
        running.set(false)
        level = 0f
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

    companion object {
        fun peekSpeakerId(payload: ByteArray): Int {
            if (payload.size < 3) return -1
            return ByteBuffer.wrap(payload, 1, 2).order(ByteOrder.LITTLE_ENDIAN).short.toInt() and 0xffff
        }
    }
}
