package io.github.hamnhugs.twa

import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * When a scheduled task is due. What it IS lives in the page; here is only its
 * id and time, so that Android can wake Bookworm for it.
 *
 * Nothing runs on a locked phone and Bookworm never unlocks one: then a
 * notification says it is waiting, and it comes after the next unlock. These
 * are not the clock app's alarms and make no sound of their own.
 *
 * Main thread only.
 */
object Schedules {
    private const val CHANNEL = "schedule"
    private const val NOTIFICATION_ID = 46
    private const val CALL_MS = 60_000L

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("schedules", Context.MODE_PRIVATE)
    private fun items(ctx: Context): List<Pair<String, Long>> = try {
        val a = JSONArray(prefs(ctx).getString("items", "[]"))
        (0 until a.length()).map { a.getJSONObject(it) }.map { it.getString("id") to it.getLong("at") }
    } catch (_: Exception) { emptyList() }

    private fun keep(ctx: Context, list: List<Pair<String, Long>>) {
        val a = JSONArray()
        for ((id, at) in list) a.put(JSONObject().put("id", id).put("at", at))
        prefs(ctx).edit().putString("items", a.toString()).commit()
    }

    /** Told to the page, not answered yet. Told again to a page loaded since. */
    private val told = HashSet<String>()
    /** Something is due and the page is needed for it. */
    var calling = false
        private set

    fun set(ctx: Context, items: JSONArray?): Map<String, Any?> {
        val list = ArrayList<Pair<String, Long>>()
        for (i in 0 until minOf(items?.length() ?: 0, 100)) {
            val o = items!!.optJSONObject(i) ?: continue
            val id = o.optString("id"); val at = o.optLong("at")
            if (id.isNotEmpty() && at > 0) list += id to at
        }
        keep(ctx, list)
        told.retainAll(list.map { "${it.first}@${it.second}" }.toSet())
        look(ctx)
        return mapOf("exact" to exact(ctx))
    }

    /** The page has taken it over. */
    fun got(ctx: Context, id: String) {
        val now = System.currentTimeMillis()
        keep(ctx, items(ctx).filterNot { it.first == id && it.second <= now })
        look(ctx)
    }

    private fun exact(ctx: Context) = Build.VERSION.SDK_INT < 31 || ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    /** Anything due? And when is the next? Called on every occasion. */
    fun look(ctx: Context) {
        val app = ctx.applicationContext
        val now = System.currentTimeMillis()
        val all = items(app)
        val due = all.filter { it.second <= now }
        arm(app, all.filter { it.second > now }.minOfOrNull { it.second })
        val nm = app.getSystemService(NotificationManager::class.java)
        if (due.isEmpty()) { nm.cancel(NOTIFICATION_ID); quiet(); return }
        if (app.getSystemService(KeyguardManager::class.java).isKeyguardLocked) { quiet(); waiting(app, nm, due.size); return }
        nm.cancel(NOTIFICATION_ID)
        val power = app.getSystemService(PowerManager::class.java)
        if (!power.isInteractive) { // no lock screen, only dark
            @Suppress("DEPRECATION")
            power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP, "BookWorm:schedule").acquire(20_000L)
        }
        calling = true
        WebHost.needPage(app)
        // Out of sight for a minute, a page is frozen and would hear nothing:
        // the bar brings it back into sight (ScreenBar).
        ScreenHands.calling("A scheduled task is starting")
        main.removeCallbacks(giveUp); main.postDelayed(giveUp, CALL_MS)
        tell()
    }

    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    /** No page took it (no network?): it stays due, for the next occasion. */
    private val giveUp = Runnable { told.clear(); quiet() }

    /** The page has it, or nobody wants it now. */
    fun quiet() {
        main.removeCallbacks(giveUp)
        if (!calling) { WebHost.place(); return }
        calling = false
        ScreenHands.frontChanged()
        WebHost.place()
    }

    /** Also from the page's hello, when it was not there before. */
    fun tell(again: Boolean = false) {
        if (again) told.clear()
        val ctx = VoiceHub.appContext ?: return
        if (!calling || !WebHost.ready) return
        val now = System.currentTimeMillis()
        for ((id, at) in items(ctx)) if (at <= now && told.add("$id@$at")) VoiceHub.emit("schedule-due", "id" to id, "at" to at)
    }

    private fun fire(ctx: Context) = PendingIntent.getBroadcast(
        ctx, 5, Intent(ctx, ScheduleReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun arm(ctx: Context, at: Long?) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val p = fire(ctx)
        if (at == null) { am.cancel(p); return }
        if (exact(ctx)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p) else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p)
    }

    private fun waiting(ctx: Context, nm: NotificationManager, n: Int) {
        nm.createNotificationChannel(NotificationChannel(CHANNEL, ctx.getString(R.string.schedule_channel_name), NotificationManager.IMPORTANCE_HIGH))
        val open = PendingIntent.getActivity(
            ctx, 6, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        nm.notify(NOTIFICATION_ID, NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification_icon)
            .setContentTitle(if (n == 1) "A scheduled task is waiting" else "$n scheduled tasks are waiting")
            .setContentText("Unlock your phone and BookWorm will do it.")
            .setContentIntent(open).setPriority(NotificationCompat.PRIORITY_HIGH).setOnlyAlertOnce(true).build())
    }
}

class ScheduleReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) { VoiceHub.init(ctx); Schedules.look(ctx) }
}
