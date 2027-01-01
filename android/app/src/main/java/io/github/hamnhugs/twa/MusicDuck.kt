package io.github.hamnhugs.twa

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager

/**
 * Other apps' sound dips while hands-free is speaking, and comes back up when
 * it stops: YouTube Music can keep playing under a conversation instead of
 * drowning it out.
 *
 * The page reports every hands-free state (the "handsfree-state" message). While
 * it is "speaking" the app holds TRANSIENT_MAY_DUCK focus with assistant
 * speech attributes, which tells Android to lower the other app (Android 8+
 * ducks for it, with no help from that app) rather than pause it. Any other
 * state gives the focus back. Nothing here touches the microphone: the speech
 * engine records with AudioRecord whatever is playing, so listening works with
 * music on. Earbuds keep the music out of the mic.
 */
object MusicDuck {
    private var held: AudioFocusRequest? = null

    private val request: AudioFocusRequest by lazy {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            // Losing focus to a call or an alarm changes nothing here: the
            // voice is the page's, and the page has its own rules for sound.
            .setOnAudioFocusChangeListener { }
            .build()
    }

    /** Follow the hands-free state: duck while speaking, otherwise let go. */
    @Synchronized
    fun follow(ctx: Context, handsFree: Boolean, state: String) {
        val am = ctx.getSystemService(AudioManager::class.java) ?: return
        val want = handsFree && state == "speaking"
        if (want && held == null) {
            if (am.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) held = request
        } else if (!want && held != null) {
            am.abandonAudioFocusRequest(held!!)
            held = null
        }
    }

    /** The session is over, whatever the last state said. */
    fun release(ctx: Context) = follow(ctx, handsFree = false, state = "idle")
}
