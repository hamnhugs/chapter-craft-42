package io.github.hamnhugs.twa

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.util.Log
import android.view.KeyEvent

/**
 * A tap on an earbud pauses hands-free, and the next one carries on.
 *
 * Earbuds send play/pause. Android gives it to the app that started sound
 * last, so while hands-free is on this holds a media session and, when it
 * starts, plays a moment of silence: otherwise a tap would go to the music
 * that was on before. When hands-free ends the session is let go, and the
 * button is the music app's again.
 *
 * The page decides what a tap means (useHandsFree). Here it is only passed on.
 */
object EarbudTap {
    private const val TAG = "EarbudTap"
    private val KEYS = setOf(
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY,
        KeyEvent.KEYCODE_MEDIA_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK,
    )

    /** The page's setting; older pages never send it, so it starts off. */
    @Volatile private var wanted = false
    private var session: MediaSession? = null

    @Synchronized
    fun want(ctx: Context, on: Boolean) { wanted = on; follow(ctx, VoiceHub.handsFree) }

    /** Called on the main thread whenever a session starts or ends. */
    @Synchronized
    fun follow(ctx: Context, handsFree: Boolean) {
        val want = wanted && handsFree
        if (want == (session != null)) return
        if (!want) {
            session?.release()
            session = null
            return
        }
        try {
            session = MediaSession(ctx.applicationContext, "BookWorm hands-free").apply {
                setCallback(object : MediaSession.Callback() {
                    override fun onMediaButtonEvent(intent: Intent): Boolean {
                        val key = keyOf(intent) ?: return super.onMediaButtonEvent(intent)
                        if (key.keyCode !in KEYS) return super.onMediaButtonEvent(intent)
                        // Down and up both arrive; one tap is one tap.
                        if (key.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) VoiceHub.emit("earbud-tap")
                        return true
                    }
                    // Some earbuds are turned into these before they get here.
                    override fun onPlay() = VoiceHub.emit("earbud-tap")
                    override fun onPause() = VoiceHub.emit("earbud-tap")
                })
                setPlaybackState(
                    PlaybackState.Builder()
                        .setActions(PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE)
                        .setState(PlaybackState.STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f)
                        .build(),
                )
                isActive = true
            }
            hush()
        } catch (e: RuntimeException) { Log.w(TAG, "no media session", e) }
    }

    @Suppress("DEPRECATION")
    private fun keyOf(intent: Intent): KeyEvent? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
        else intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT)

    /** A fifth of a second of nothing, so this app is the last that played. */
    private fun hush() {
        val rate = 16000
        val silence = ShortArray(rate / 5)
        val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(silence.size * 2)
            .build()
        track.write(silence, 0, silence.size)
        track.setNotificationMarkerPosition(silence.size)
        track.setPlaybackPositionUpdateListener(object : AudioTrack.OnPlaybackPositionUpdateListener {
            override fun onMarkerReached(t: AudioTrack) = t.release()
            override fun onPeriodicNotification(t: AudioTrack) { }
        })
        track.play()
    }
}
