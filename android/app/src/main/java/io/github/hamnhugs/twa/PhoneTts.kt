package io.github.hamnhugs.twa

import android.content.Context
import android.media.AudioAttributes
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import java.util.Locale

/**
 * The phone's own TextToSpeech behind the page's `speechSynthesis`
 * (src/lib/nativeSpeech.ts). It speaks with the screen off, and reports word
 * ranges so the BookWorm's mouth and read-along keep moving. The page queues;
 * this speaks one utterance at a time (QUEUE_FLUSH).
 */
class PhoneTts(context: Context) : TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    private var ready = false
    private var pending: (() -> Unit)? = null

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) {
            VoiceHub.emit("notice", "text" to "This phone's text-to-speech isn't available.", "error" to true)
            return
        }
        ready = true
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        val loc = Locale.getDefault()
        if (loc.language != "en" || tts.isLanguageAvailable(loc) < TextToSpeech.LANG_AVAILABLE) {
            tts.language = Locale.US
        }
        bestVoice()
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) = VoiceHub.emit("tts-start", "id" to id)
            override fun onDone(id: String) = VoiceHub.emit("tts-end", "id" to id)
            @Deprecated("Deprecated in Java")
            override fun onError(id: String) = VoiceHub.emit("tts-error", "id" to id)
            override fun onError(id: String, errorCode: Int) = VoiceHub.emit("tts-error", "id" to id)
            override fun onRangeStart(id: String, start: Int, end: Int, frame: Int) =
                VoiceHub.emit("tts-boundary", "id" to id, "charIndex" to start, "charLength" to (end - start))
            override fun onStop(id: String, interrupted: Boolean) { /* the page stopped it — it knows */ }
        })
        pending?.invoke()
        pending = null
    }

    /**
     * The free voice, at its best: of the voices already on this phone for its
     * language, the one Android rates highest. Only when that beats the one
     * in use, so somebody who chose a voice in Android's settings keeps it
     * unless it is a poorer one. Never one that needs a connection.
     */
    private fun bestVoice() {
        try {
            val now = tts.voice ?: return
            val best = tts.voices.orEmpty()
                .filter { it.locale.language == now.locale.language && it.locale.country == now.locale.country }
                .filter { !it.isNetworkConnectionRequired && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features }
                .maxWithOrNull(compareBy<Voice> { it.quality }.thenByDescending { it.latency }.thenBy { it.name }) ?: return
            if (best.quality > now.quality) tts.voice = best
        } catch (e: RuntimeException) { /* some engines list nothing: keep theirs */ }
    }

    fun speak(id: String, text: String, rate: Double, pitch: Double) {
        val run = {
            tts.setSpeechRate(rate.toFloat().coerceIn(0.25f, 4f))
            tts.setPitch(pitch.toFloat().coerceIn(0.25f, 4f))
            val clipped = text.take(TextToSpeech.getMaxSpeechInputLength() - 1)
            if (tts.speak(clipped, TextToSpeech.QUEUE_FLUSH, Bundle(), id) != TextToSpeech.SUCCESS) {
                VoiceHub.emit("tts-error", "id" to id)
            }
        }
        if (ready) run() else pending = run
    }

    fun stop() {
        pending = null
        if (ready) tts.stop()
    }

    fun shutdown() {
        tts.shutdown()
    }
}
