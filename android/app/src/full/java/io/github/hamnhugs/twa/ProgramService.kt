package io.github.hamnhugs.twa

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * Keeps the page running while one of the person's programs does, with the
 * screen off or another app in front. It never opens the microphone, and
 * knows nothing of [HandsFreeService]: either can run without the other.
 *
 * WHY "specialUse". Android wants every such service to say what it is for,
 * and none of its kinds is "runs small programs the person made": "dataSync"
 * is for moving files (and is cut off after six hours), "mediaPlayback" is for
 * players, "shortService" ends after three minutes. "specialUse" is the one
 * meant for whatever the others do not cover.
 *
 * Main thread only.
 */
class ProgramService : Service() {
    companion object {
        private const val TAG = "ProgramService"
        private const val CHANNEL = "programs"
        private const val NOTIFICATION_ID = 45
        private const val ACTION_STOP = "io.github.hamnhugs.twa.STOP_PROGRAM"
        /** A forgotten program must not keep the phone awake for ever. A little
         *  over the longest one may run (MAX_WAIT_S in programs.ts, 6 hours). */
        private const val AWAKE_MS = 6 * 60 * 60_000L + 15 * 60_000L

        /** The page's own timers are held back while it is out of sight: on a
         *  Galaxy A16 with the screen off, a 25 second wait took over 40. A
         *  message from here is not, so this is the clock it waits by. */
        private const val TICK_MS = 500L

        /** Name of the running program, or null. */
        private var program: String? = null
        private var instance: ProgramService? = null

        val running get() = program != null

        /** The page says a program started (or goes on), or ended. */
        fun set(ctx: Context, on: Boolean, name: String) {
            if (!on) { end(); return }
            program = name.replace(Regex("\\s+"), " ").trim().take(60).ifEmpty { "A program" }
            start(ctx)
            WebHost.place()
        }

        /** Also when the page reloaded or is gone: its program went with it. */
        fun end() {
            if (program == null) return
            program = null
            // Only one that is already up may be stopped here: Android crashes an
            // app that stops a service before it has shown its notification.
            // One still starting sees that nothing is running, and stops itself.
            instance?.let { instance = null; it.stopSelf() }
            WebHost.place()
        }

        /** Android can refuse this from the background. The program then goes
         *  on for as long as the phone lets it; the next time the app is in
         *  front this is tried again. */
        fun start(ctx: Context) {
            if (program == null) return
            val up = instance
            if (up != null) { up.refresh(); return }
            try {
                ContextCompat.startForegroundService(ctx, Intent(ctx, ProgramService::class.java))
            } catch (e: Exception) { // ForegroundServiceStartNotAllowedException
                Log.w(TAG, "refused", e)
            }
        }
    }

    private var cpuLock: PowerManager.WakeLock? = null
    private val clock = Handler(Looper.getMainLooper())
    private val tick = object : Runnable {
        override fun run() {
            WebHost.post(JSONObject().put("type", "program-tick"))
            clock.postDelayed(this, TICK_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.programs_channel_name), NotificationManager.IMPORTANCE_LOW).apply {
                description = getString(R.string.programs_channel_description)
                setShowBadge(false)
            },
        )
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } catch (e: Exception) {
            Log.w(TAG, "startForeground refused", e)
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action == ACTION_STOP && program != null) {
            WebHost.post(JSONObject().put("type", "program-stop"))
            end()
        }
        if (program == null) {
            stopSelf()
        } else {
            instance = this
            holdCpu()
            clock.removeCallbacks(tick)
            clock.post(tick)
        }
        return START_NOT_STICKY // without the page there is nothing to come back to
    }

    override fun onDestroy() {
        clock.removeCallbacks(tick)
        cpuLock?.let { if (it.isHeld) it.release() }
        cpuLock = null
        if (instance === this) instance = null
        super.onDestroy()
    }

    private fun refresh() {
        holdCpu()
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification())
    }

    private fun holdCpu() {
        val lock = cpuLock ?: getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BookWorm:program").apply { setReferenceCounted(false) }.also { cpuLock = it }
        lock.acquire(AWAKE_MS) // starts the time again
    }

    private fun buildNotification(): Notification {
        val open = PendingIntent.getActivity(
            this, 4,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val stop = PendingIntent.getService(
            this, 5,
            Intent(this, ProgramService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification_icon)
            .setContentTitle("${program ?: "A program"} is running")
            .setContentIntent(open)
            .addAction(0, "Stop", stop)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }
}
