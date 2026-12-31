package io.github.hamnhugs.twa

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat

/**
 * After a restart or an app update nothing is listening, and Android will not
 * let an ordinary app open the microphone by itself. A tap on a notification
 * is one of the few things it accepts, so that is what this offers: one tap,
 * no app to open. (As the phone's assistant app none of this is needed:
 * [AssistantService] starts listening on its own.)
 */
object ListenAgain {
    private const val CHANNEL = "listen-again"
    private const val ID = 43

    fun show(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, ctx.getString(R.string.channel_again_name), NotificationManager.IMPORTANCE_DEFAULT),
        )
        val start = PendingIntent.getForegroundService(
            ctx, 2, Intent(ctx, HandsFreeService::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        nm.notify(
            ID,
            NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle("Tap so BookWorm can hear you")
                .setContentText("Then say “activate hands free mode” any time.")
                .setContentIntent(start)
                .setAutoCancel(true)
                .build(),
        )
    }

    fun clear(ctx: Context) = ctx.getSystemService(NotificationManager::class.java).cancel(ID)
}

class RestartReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        VoiceHub.init(ctx)
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Updater.updated(ctx)
        Schedules.look(ctx) // Android forgets its timers when it restarts
        if (!VoiceHub.wakeEnabled || !VoiceHub.wakeBackground || !VoiceHub.hasMicPermission(ctx)) return
        if (HandsFreeService.instance != null || AssistantService.isChosen(ctx)) return
        ListenAgain.show(ctx)
    }
}
