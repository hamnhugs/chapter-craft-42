package io.github.hamnhugs.twa

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps a voice going that is reading aloud, a reply or a book, when the
 * person leaves the app or turns the screen off.
 *
 * Without a service Android counts the app as idle the moment it is left: it
 * may freeze it mid-sentence, and from Android 17 it silences it
 * (developer.android.com/about/versions/17/changes/bg-audio). It must start
 * while the app is in front, so it starts with the voice and not on leaving.
 *
 * Hands-free has its own ([HandsFreeService]), which covers its speaking too.
 */
class SpeakingService : Service() {
    companion object {
        private const val TAG = "Speaking"
        private const val CHANNEL = "speaking"
        private const val NOTIFICATION_ID = 47
        private const val ACTION_STOP = "io.github.hamnhugs.twa.STOP_SPEAKING"
        private const val AWAKE_MS = 3 * 60 * 60 * 1000L

        private var instance: SpeakingService? = null

        /** Runs while the page reads aloud and hands-free is off. */
        fun sync(ctx: Context) {
            val want = VoiceHub.speaking && !VoiceHub.handsFree
            val up = instance
            if (!want) { up?.stopSelf(); return }
            if (up != null) return
            try {
                ContextCompat.startForegroundService(ctx, Intent(ctx, SpeakingService::class.java))
            } catch (e: Exception) { // ForegroundServiceStartNotAllowedException
                Log.w(TAG, "refused", e)
            }
        }
    }

    private var cpuLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        instance = this
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.speaking_channel_name), NotificationManager.IMPORTANCE_LOW).apply {
                description = getString(R.string.speaking_channel_description)
                setShowBadge(false)
            },
        )
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
        try {
            // Always, even when it is already over: Android ends an app that
            // starts a foreground service and never shows it.
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), type)
        } catch (e: Exception) {
            Log.w(TAG, "startForeground refused", e)
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action == ACTION_STOP) VoiceHub.stopSpeaking(this)
        if (!VoiceHub.speaking || VoiceHub.handsFree) {
            stopSelf()
        } else if (cpuLock == null) {
            cpuLock = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BookWorm:speaking")
                .apply { setReferenceCounted(false); acquire(AWAKE_MS) }
        }
        return START_NOT_STICKY // without the page there is nothing to read
    }

    override fun onDestroy() {
        cpuLock?.let { if (it.isHeld) it.release() }
        cpuLock = null
        if (instance === this) instance = null
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val open = PendingIntent.getActivity(
            this, 6,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val stop = PendingIntent.getService(
            this, 7,
            Intent(this, SpeakingService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification_icon)
            .setContentTitle("BookWorm")
            .setContentText("Reading aloud")
            .setContentIntent(open)
            .addAction(0, "Stop", stop)
            .setOngoing(true)
            .setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }
}
