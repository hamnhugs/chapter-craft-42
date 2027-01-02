package io.github.hamnhugs.twa

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * The microphone, owned by the app instead of the browser.
 *
 * A foreground service of type "microphone", started while the app is on
 * screen (or by [AssistantService], or a tap on [ListenAgain]). Android keeps
 * giving it real audio after the screen turns off and after the app is closed
 * — the thing Chrome can't do for a web page on a phone (its background
 * capture service is desktop-Android only; a hidden tab's recognizer is
 * aborted).
 *
 * One audio thread reads 100 ms frames at 16 kHz and routes them:
 *   - a recognizer is open (hands-free turn / dictation) → VAD → Moonshine
 *     → "final" to the page; one-shot recognizers end after the first words
 *   - otherwise, wake phrase on → keyword spotter; a hit is checked by reading
 *     the last three seconds back with Moonshine, then VoiceHub.wakeHeard()
 *   - otherwise → dropped (mic stays open only while a session is live, so
 *     the next turn starts instantly without re-acquiring it in background)
 *
 * While a hands-free session is live a partial wake lock keeps the CPU up with
 * the screen off; the page ends idle sessions after five quiet minutes.
 */
class HandsFreeService : Service() {
    companion object {
        private const val TAG = "HandsFree"
        private const val CHANNEL = "handsfree"
        private const val NOTIFICATION_ID = 42
        const val ACTION_STOP = "io.github.hamnhugs.twa.STOP_LISTENING"

        @Volatile var instance: HandsFreeService? = null
            private set
    }

    @Volatile private var alive = false
    private var thread: Thread? = null
    private var cpuLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        VoiceHub.init(this)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW).apply {
                description = getString(R.string.channel_description)
                setShowBadge(false)
            },
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), type)
        } catch (e: Exception) {
            // Mic permission revoked, or Android refused a start from background.
            Log.w(TAG, "startForeground refused", e)
            VoiceHub.emit("notice", "text" to "BookWorm couldn't open the microphone.", "error" to true)
            if (VoiceHub.wakeEnabled && VoiceHub.hasMicPermission(this)) ListenAgain.show(this)
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action == ACTION_STOP) {
            onStopTapped()
            return START_NOT_STICKY
        }
        ListenAgain.clear(this)
        if (!alive) {
            alive = true
            thread = Thread(::audioLoop, "handsfree-audio").also { it.start() }
        }
        refreshNotification()
        // Killed for memory with the phrase on: come back. If Android refuses
        // the microphone then, the catch above asks for a tap instead.
        return if (VoiceHub.wakeEnabled && VoiceHub.wakeBackground) START_STICKY else START_NOT_STICKY
    }

    override fun onDestroy() {
        MusicDuck.release(this) // never leave other apps' music turned down
        EarbudTap.follow(this, handsFree = false)
        alive = false
        thread?.interrupt()
        thread = null
        releaseCpu()
        instance = null
        super.onDestroy()
    }

    /** The notification's Stop: ends a session, or turns the wake phrase off. */
    private fun onStopTapped() {
        if (VoiceHub.handsFree) {
            VoiceHub.handsFree = false
            VoiceHub.emit("handsfree-stop")
        } else if (VoiceHub.wakeEnabled) {
            VoiceHub.wakeOffFromNotification(this)
        }
        VoiceHub.sync(this)
    }

    fun refreshNotification() {
        if (VoiceHub.handsFree || VoiceHub.wakePending) holdCpu() else releaseCpu()
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification())
    }

    private fun buildNotification(): Notification {
        val text = when {
            VoiceHub.handsFree -> when (VoiceHub.handsFreeState) {
                "thinking" -> "Hands-free — thinking…"
                "speaking" -> "Hands-free — speaking"
                "paused" -> "Hands-free — paused"
                else -> "Hands-free — listening"
            }
            VoiceHub.wakePending -> "Starting hands-free…"
            VoiceHub.openListen != null -> "Listening…"
            else -> "Say “activate hands free mode”"
        }
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val stop = PendingIntent.getService(
            this, 1,
            Intent(this, HandsFreeService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification_icon)
            .setContentTitle("BookWorm")
            .setContentText(text)
            .setContentIntent(open)
            .addAction(0, "Stop", stop)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun holdCpu() {
        if (cpuLock?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java)
        cpuLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BookWorm:handsfree").apply {
            setReferenceCounted(false)
            acquire(60 * 60 * 1000L) // safety cap; the page ends quiet sessions at 5 min
        }
    }

    private fun releaseCpu() {
        cpuLock?.let { if (it.isHeld) it.release() }
        cpuLock = null
    }

    @SuppressLint("MissingPermission") // checked by VoiceHub.sync before start
    private fun audioLoop() {
        val engine = try {
            VoiceEngine.get(applicationContext)
        } catch (e: Throwable) {
            Log.e(TAG, "speech engine failed to load", e)
            VoiceHub.emit("notice", "text" to "Voice engine failed to load: ${e.message}", "error" to true)
            failOpenListen()
            stopSelf()
            return
        }

        val rate = VoiceEngine.SAMPLE_RATE
        val minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        // Two seconds of slack: a transcription (~0.5 s on a phone) blocks
        // reading, and a short buffer would drop the start of the next words.
        fun openMic(): AudioRecord? {
            val r = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION, rate,
                AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
                maxOf(minBuf, rate * 2 * 2),
            )
            if (r.state == AudioRecord.STATE_INITIALIZED) {
                // Where the phone has one, take the app's own voice out of
                // what the mic hears, so talking over it is heard as talking.
                if (AcousticEchoCanceler.isAvailable()) {
                    try { AcousticEchoCanceler.create(r.audioSessionId)?.enabled = true } catch (e: Exception) { Log.w(TAG, "echo canceler", e) }
                }
                try { r.startRecording() } catch (e: IllegalStateException) { Log.w(TAG, "startRecording", e) }
                if (r.recordingState == AudioRecord.RECORDSTATE_RECORDING) return r
            }
            r.release()
            return null
        }
        var rec = openMic()
        if (rec == null && VoiceHub.live()) {
            VoiceHub.emit("notice", "text" to "The microphone is busy in another app.", "error" to true)
            failOpenListen()
        }

        val frame = ShortArray(rate / 10)
        var kwsStream = engine.kws.createStream()
        var spotting = false
        val recent = RecentAudio(rate * 3)
        // What the open recognizer has heard, a little longer than the VAD's
        // longest turn, counted in samples from the same start as the VAD's.
        val turn = RecentAudio(rate * 35)
        var listenId: String? = null
        var continuous = false
        var speaking = false
        // Talking over the reply: heard by the stricter VAD while the page
        // speaks and no recognizer is open.
        var overVoice = false
        var bargeQuietUntil = 0L

        fun endListen() {
            val id = listenId ?: return
            listenId = null
            speaking = false
            engine.vad.reset()
            turn.clear()
            VoiceHub.emit("listen-end", "id" to id)
        }

        fun drainTurns() {
            while (!engine.vad.empty()) {
                val seg = engine.vad.front()
                engine.vad.pop()
                val id = listenId ?: continue
                // The VAD notices speech a moment after it starts and drops
                // what came before: "stop hands free" arrived as "top hands
                // free". Give the recognizer the half second before, too.
                val text = engine.transcribe(turn.slice(seg.start - rate / 2, seg.start) + seg.samples)
                Log.i(TAG, "turn: ${seg.samples.size / 16} ms, ${text.length} letters")
                if (text.isEmpty()) continue
                // Scored without the half second before: that may be someone else.
                VoiceHub.emit("final", "id" to id, "text" to text, "voice" to VoicePrint.hear(applicationContext, engine, seg.samples))
                if (!continuous) { endListen(); return }
            }
        }

        try {
            while (alive) {
                while (true) {
                    when (val c = VoiceHub.commands.poll() ?: break) {
                        is VoiceHub.Command.Listen -> {
                            endListen() // one recognizer at a time, like the browser
                            listenId = c.id
                            continuous = c.continuous
                            speaking = false
                            engine.vad.reset()
                            turn.clear()
                            VoiceHub.emit("listen-start", "id" to c.id)
                            Log.i(TAG, "mic open for a turn")
                        }
                        is VoiceHub.Command.StopListen -> if (c.id == listenId) {
                            if (c.flush) { engine.vad.flush(); drainTurns() }
                            endListen()
                        }
                    }
                }

                // An all-day listener outlives calls, other recorders and audio
                // server restarts: when the mic goes away, keep asking for it.
                val mic = rec ?: openMic()
                if (mic == null) { SystemClock.sleep(2000); continue }
                rec = mic
                val n = mic.read(frame, 0, frame.size)
                if (n < 0) {
                    Log.w(TAG, "AudioRecord.read=$n, reopening")
                    mic.release()
                    rec = null
                    SystemClock.sleep(200)
                    continue
                }
                if (n == 0) continue
                val samples = FloatArray(n) { frame[it] / 32768f }
                if (overVoice && !(VoiceHub.handsFree && VoiceHub.handsFreeState == "speaking" && listenId == null)) {
                    engine.bargeVad.reset()
                    overVoice = false
                }

                if (listenId != null) {
                    spotting = false
                    turn.add(samples)
                    engine.vad.acceptWaveform(samples)
                    val now = engine.vad.isSpeechDetected()
                    if (now && !speaking) VoiceHub.emit("speech-start", "id" to listenId)
                    val ended = speaking && !now
                    speaking = now
                    drainTurns()
                    // Words or not: a cough must not look like endless speech.
                    if (ended && listenId != null) VoiceHub.emit("speech-end", "id" to listenId)
                } else if (VoiceHub.handsFree && VoiceHub.handsFreeState == "speaking") {
                    spotting = false
                    engine.bargeVad.acceptWaveform(samples)
                    val now = engine.bargeVad.isSpeechDetected()
                    while (!engine.bargeVad.empty()) engine.bargeVad.pop()
                    val t = SystemClock.elapsedRealtime()
                    if (now && !overVoice && t >= bargeQuietUntil) {
                        // Once per stretch of speech, and not again for a
                        // moment: the page is checking this one.
                        VoiceHub.emit("barge")
                        bargeQuietUntil = t + 1500
                        Log.i(TAG, "talked over the reply")
                    }
                    overVoice = now
                } else if (VoiceHub.spotting()) {
                    if (!spotting) {
                        // Fresh stream: no half-heard phrase from before.
                        kwsStream.release()
                        kwsStream = engine.kws.createStream()
                        recent.clear()
                        spotting = true
                    }
                    recent.add(samples)
                    kwsStream.acceptWaveform(samples, rate)
                    while (engine.kws.isReady(kwsStream)) {
                        engine.kws.decode(kwsStream)
                        if (engine.kws.getResult(kwsStream).keyword.isNotEmpty()) {
                            engine.kws.reset(kwsStream)
                            val heard = engine.transcribe(recent.get())
                            val ok = isWakePhrase(heard)
                            Log.i(TAG, "wake phrase ${if (ok) "confirmed" else "rejected"}")
                            if (ok) VoiceHub.wakeHeard()
                        }
                    }
                } else {
                    spotting = false
                }
            }
        } catch (e: Throwable) {
            Log.e(TAG, "audio loop failed", e)
            VoiceHub.emit("notice", "text" to "Hands-free hit an error: ${e.message}", "error" to true)
        } finally {
            endListen()
            rec?.release()
            kwsStream.release()
        }
    }

    /** Tell an open recognizer it will never hear anything. */
    private fun failOpenListen() {
        val id = VoiceHub.openListen ?: return
        VoiceHub.emit("listen-error", "id" to id, "error" to "audio-capture")
        VoiceHub.emit("listen-end", "id" to id)
    }
}

/** The last few seconds of sound, for a second look. */
internal class RecentAudio(private val size: Int) {
    private val buf = FloatArray(size)
    /** Samples ever added since [clear]. */
    private var count = 0L

    fun add(samples: FloatArray) {
        for (s in samples) buf[(count++ % size).toInt()] = s
    }

    /** Samples [from, to) counted from the last [clear], as far as still kept. */
    fun slice(from: Long, to: Long): FloatArray {
        val a = maxOf(from, count - size, 0L)
        val b = minOf(to, count)
        return if (b <= a) FloatArray(0) else FloatArray((b - a).toInt()) { buf[((a + it) % size).toInt()] }
    }

    fun get(): FloatArray = slice(count - size, count)

    fun clear() { count = 0 }
}

/**
 * Listening all day, the small keyword model alone would sooner or later start
 * a conversation nobody asked for. Its hits are read back by the bigger
 * recognizer, which must see most of the phrase; loose on purpose, because it
 * mishears too.
 */
internal fun isWakePhrase(text: String): Boolean {
    val t = text.lowercase()
    if ("activ" in t && "hand" in t) return true // "activate hands remote", in noise
    return listOf("activ", "hand", "free", "mode").count { it in t } >= 3
}
