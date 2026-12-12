package io.github.hamnhugs.twa

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * Shared state between the page (via MainActivity's message port), the
 * microphone service, and the phone's TTS. All writes to the flags happen on
 * the main thread; the service's audio thread only reads them, and takes
 * listen start/stop through [commands] so the VAD is touched by one thread.
 */
object VoiceHub {
    sealed class Command {
        data class Listen(val id: String, val continuous: Boolean) : Command()
        data class StopListen(val id: String, val flush: Boolean) : Command()
    }

    private val main = Handler(Looper.getMainLooper())

    @Volatile var appForeground = false
    /** The page's "Wake phrase" setting. */
    @Volatile var wakeEnabled = false
    /** A hands-free session is live in the page. */
    @Volatile var handsFree = false
    /** listening / thinking / speaking — for the notification line. */
    @Volatile var handsFreeState = "listening"
    /** The page's open recognizer, if any (hands-free turn or dictation). */
    @Volatile var openListen: String? = null

    val commands = ConcurrentLinkedQueue<Command>()

    /** Delivers a message to the page; set by MainActivity while it lives. */
    @Volatile var sink: ((JSONObject) -> Unit)? = null

    fun emit(type: String, vararg fields: Pair<String, Any?>) {
        val msg = JSONObject().put("type", type)
        for ((k, v) in fields) msg.put(k, v)
        main.post {
            if (type == "listen-end" && msg.optString("id") == openListen) {
                openListen = null
                appContext?.let { sync(it) }
            }
            sink?.invoke(msg)
        }
    }

    @Volatile var appContext: Context? = null

    /** The wake phrase listens only while the app is on screen: an open mic
     *  in a pocket for a phrase is battery for nothing. A live session or an
     *  open recognizer keeps the mic with the screen off. */
    fun needsMic(): Boolean = handsFree || openListen != null || (wakeEnabled && appForeground)

    fun hasMicPermission(ctx: Context) =
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /** Start, stop, or refresh the microphone service to match the flags. */
    fun sync(ctx: Context) {
        val running = HandsFreeService.instance
        if (needsMic()) {
            if (running != null) {
                running.refreshNotification()
            } else if (hasMicPermission(ctx) && appForeground) {
                // Android only lets a microphone service START while the app
                // is in front; once running, it keeps the mic with the screen off.
                ContextCompat.startForegroundService(ctx, Intent(ctx, HandsFreeService::class.java))
            }
        } else if (running != null) {
            running.stopSelf()
        }
    }

    /** The page reloaded: whatever it had open is gone. */
    fun pageReset() {
        handsFree = false
        openListen?.let { commands.add(Command.StopListen(it, flush = false)) }
        openListen = null
    }
}
