package io.github.hamnhugs.twa

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * Shared state between the page (via [WebHost]'s message port), the
 * microphone service, and the phone's TTS. All writes to the flags happen on
 * the main thread; the service's audio thread only reads them, and takes
 * listen start/stop through [commands] so the VAD is touched by one thread.
 */
@SuppressLint("StaticFieldLeak") // application context only
object VoiceHub {
    sealed class Command {
        data class Listen(val id: String, val continuous: Boolean) : Command()
        data class StopListen(val id: String, val flush: Boolean) : Command()
    }

    private const val TAG = "VoiceHub"
    /** A page that hasn't started the session by now isn't going to. */
    private const val WAKE_GIVE_UP_MS = 30_000L

    private val main = Handler(Looper.getMainLooper())

    @Volatile var appForeground = false
    /** The page's "Wake phrase" setting. */
    @Volatile var wakeEnabled = false
        private set
    /** Listen for it with the screen off and the app in the background too. */
    @Volatile var wakeBackground = false
        private set
    /** The phrase was heard; the page has not started its session yet. */
    @Volatile var wakePending = false
        private set
    /** A hands-free session is live in the page. */
    @Volatile var handsFree = false
    /** listening / thinking / speaking — for the notification line. */
    @Volatile var handsFreeState = "listening"
    /** The page is reading aloud: a reply, or a book. */
    @Volatile var speaking = false
        private set
    /** The page's open recognizer, if any (hands-free turn or dictation). */
    @Volatile var openListen: String? = null

    val commands = ConcurrentLinkedQueue<Command>()

    @Volatile var appContext: Context? = null
        private set

    /** Called by whatever part of the app Android starts first. */
    fun init(ctx: Context) {
        if (appContext != null) return
        val app = ctx.applicationContext
        appContext = app
        // The app remembers the setting: after a restart it is needed before
        // any page has loaded, and the page's own copy reaches the disk late.
        wakeEnabled = prefs(app).getBoolean("wake", false)
        wakeBackground = prefs(app).getBoolean("wakeBackground", false)
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("voice", Context.MODE_PRIVATE)

    fun setWake(ctx: Context, enabled: Boolean, background: Boolean) {
        wakeEnabled = enabled
        wakeBackground = background
        prefs(ctx).edit()
            .putBoolean("wake", enabled).putBoolean("wakeBackground", background).apply()
        sync(ctx)
    }

    /** Stop on the notification: the page may not be there to be told now. */
    fun wakeOffFromNotification(ctx: Context) {
        setWake(ctx, enabled = false, background = wakeBackground)
        emit("wake-disabled")
    }

    /** False until the page has ever sent the setting. */
    fun wakeKnown(ctx: Context) = prefs(ctx).contains("wake")

    fun emit(type: String, vararg fields: Pair<String, Any?>) {
        val msg = JSONObject().put("type", type)
        for ((k, v) in fields) msg.put(k, v)
        main.post {
            if (type == "listen-end" && msg.optString("id") == openListen) {
                openListen = null
                appContext?.let { sync(it) }
            }
            WebHost.post(msg)
        }
    }

    /** Should the phrase be listened for right now? */
    fun spotting() = wakeEnabled && (appForeground || wakeBackground) && !handsFree && !wakePending

    /** A conversation is on (or starting): the page must run at full speed. */
    fun live() = handsFree || wakePending || openListen != null

    /** The page must go on behind other apps and with the screen off. */
    fun pageBusy() = live() || speaking

    fun needsMic() = live() || (wakeEnabled && (appForeground || wakeBackground))

    fun hasMicPermission(ctx: Context) =
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /** Start, stop, or refresh the microphone service to match the flags. */
    fun sync(ctx: Context) {
        val running = HandsFreeService.instance
        if (needsMic()) {
            if (running != null) {
                running.refreshNotification()
            } else if (hasMicPermission(ctx) && (appForeground || AssistantService.active)) {
                // Android only lets a microphone service START while the app
                // is in front (or is the phone's assistant); once running, it
                // keeps the mic with the screen off and the app closed.
                startService(ctx)
            }
        } else if (running != null) {
            running.stopSelf()
        }
        SpeakingService.sync(ctx)
        WebHost.place()
    }

    fun startService(ctx: Context) {
        try {
            ContextCompat.startForegroundService(ctx, Intent(ctx, HandsFreeService::class.java))
        } catch (e: Exception) { // ForegroundServiceStartNotAllowedException
            Log.w(TAG, "microphone service refused", e)
            ListenAgain.show(ctx)
        }
    }

    private val giveUp = Runnable {
        if (!wakePending) return@Runnable
        wakePending = false
        WebHost.say("I heard you, but hands-free couldn't start. Open BookWorm to check your connection and sign-in.")
        appContext?.let { sync(it) }
    }

    /**
     * "Activate hands free mode" was heard (or the assistant button pressed),
     * whatever the screen shows. A short tone says so at once; the page, which
     * may have to be loaded first, then starts the session.
     */
    fun wakeHeard() = main.post {
        val ctx = appContext ?: return@post
        if (handsFree || wakePending) return@post
        wakePending = true
        chime()
        main.removeCallbacks(giveUp)
        main.postDelayed(giveUp, WAKE_GIVE_UP_MS)
        sync(ctx) // holds the CPU and brings the page out of hiding
        WebHost.deliverWake(ctx)
    }

    /** The page answered the wake (or a session started some other way). */
    fun sessionStarted(ctx: Context) {
        handsFree = true
        handsFreeState = "listening"
        wakePending = false
        main.removeCallbacks(giveUp)
        sync(ctx)
    }

    fun setSpeaking(ctx: Context, on: Boolean) {
        if (speaking == on) return
        speaking = on
        sync(ctx)
    }

    /** Stop on the "Reading aloud" notification. */
    fun stopSpeaking(ctx: Context) {
        emit("speaking-stop")
        WebHost.hush()
        setSpeaking(ctx, false)
    }

    private fun chime() {
        try {
            val tone = ToneGenerator(AudioManager.STREAM_MUSIC, 70)
            tone.startTone(ToneGenerator.TONE_PROP_ACK, 200)
            main.postDelayed({ tone.release() }, 600)
        } catch (e: RuntimeException) { Log.w(TAG, "no chime", e) }
    }

    /** The page reloaded or died: whatever it had open is gone. */
    fun pageReset() {
        handsFree = false
        speaking = false
        openListen?.let { commands.add(Command.StopListen(it, flush = false)) }
        openListen = null
        ScreenHands.pageGone()
        ProgramService.end()
    }
}
