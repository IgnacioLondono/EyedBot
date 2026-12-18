package me.eyedcomun.eyedowner.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean

class PcmPlayer(
    private val sampleRate: Int = 48_000
) {
    private val running = AtomicBoolean(false)
    private var track: AudioTrack? = null

    fun start() {
        if (running.getAndSet(true)) return
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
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
            .also { it.play() }
    }

    fun writeFrame(payload: ByteArray) {
        // binary: [2][speakerId u16 LE][pcm int16 LE mono]
        if (payload.size < 5 || payload[0].toInt() != 2) return
        val pcm = payload.copyOfRange(3, payload.size)
        if (pcm.size % 2 != 0) return
        val t = track ?: return
        t.write(pcm, 0, pcm.size)
    }

    fun stop() {
        running.set(false)
        try {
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
