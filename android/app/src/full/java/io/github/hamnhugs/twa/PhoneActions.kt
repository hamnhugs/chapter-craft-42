package io.github.hamnhugs.twa

import android.Manifest
import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.util.Log
import android.view.KeyEvent
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.Calendar
import kotlin.math.roundToInt

/**
 * What Chat may do with the phone: a FIXED list, one function each. The page
 * names an action and plain values; it can never hand over an intent, a
 * package name to send to, or a link of its own. So the worst a confused model
 * can do is what is written here:
 *
 *  - nothing here places a call or sends a message. Both open the phone's own
 *    screen, filled in, and a person presses the button.
 *  - a calendar event opens as a draft in the calendar app, unsaved.
 *  - what can be put back (volume, torch) reports what it was before.
 *
 * A picture of the screen goes to the gallery and nowhere else: the page is
 * told the file's name. Contact numbers stay on the phone: the page is told the name that matched,
 * never the number.
 *
 * SCREENS FROM THE BACKGROUND. Android stops apps opening a screen when they
 * have none showing. The phone's assistant app is exempt (its service is bound
 * by the system), so with BookWorm chosen for that it just works. Otherwise a
 * notification is left to tap. Main thread only.
 */
object PhoneActions {
    private const val TAG = "PhoneActions"
    private const val CHANNEL = "phone-actions"
    private const val NOTIFICATION_ID = 44

    /** The page asks for these by name; it learns them from "info". */
    val ACTIONS = listOf(
        "open_app", "directions", "alarm", "timer", "show_alarms", "event",
        "media", "play", "volume", "flashlight", "call", "text", "status",
        "screenshot", "youtube", "pin", "screen", "schedule",
    )

    class Refused(val code: String, message: String, val extra: Map<String, Any?> = emptyMap()) : Exception(message)

    /** Runs one action; the answer always goes back through [done], once. */
    fun run(ctx: Context, msg: JSONObject, done: (JSONObject) -> Unit) {
        val out = JSONObject()
        try {
            val fields = when (val action = msg.optString("action")) {
                "open_app" -> openApp(ctx, msg.optString("app"))
                "directions" -> directions(ctx, msg.optString("to"), msg.optString("mode"))
                "alarm" -> alarm(ctx, msg)
                "timer" -> timer(ctx, msg.optInt("seconds"), msg.optString("label"))
                "show_alarms" -> screen(ctx, Intent(AlarmClock.ACTION_SHOW_ALARMS), "your alarms")
                "event" -> event(ctx, msg)
                "media" -> media(ctx, msg.optString("do"))
                "play" -> play(ctx, msg.optString("query"))
                "volume" -> volume(ctx, msg)
                "flashlight" -> flashlight(ctx, msg.optBoolean("on"))
                "call", "text" -> { person(ctx, action, msg, done); return }
                "status" -> status(ctx)
                "screenshot" -> { screenshot(ctx, done); return }
                "youtube" -> youtube(ctx, msg.optString("query"), msg.optString("video"))
                "screen" -> { ScreenHands.run(ctx, msg, done); return }
                "schedule" -> Schedules.set(ctx, msg.optJSONArray("items"))
                "pin" -> ProgramIcon.pin(ctx, msg.optString("program"), msg.optString("name"), locked(ctx))
                else -> throw Refused("unknown_action", "This version of the app cannot do \"$action\".")
            }
            out.put("ok", true)
            for ((k, v) in fields) out.put(k, v)
        } catch (e: Refused) {
            refuse(out, e)
        } catch (e: Exception) {
            Log.w(TAG, "action failed", e)
            out.put("ok", false).put("code", "failed").put("error", "The phone refused that (${e.javaClass.simpleName}).")
        }
        done(out)
    }

    private fun refuse(out: JSONObject, e: Refused) {
        out.put("ok", false).put("code", e.code).put("error", e.message)
        for ((k, v) in e.extra) out.put(k, v)
    }

    // ── Opening screens ────────────────────────────────────────────────────

    private fun locked(ctx: Context) = ctx.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    /**
     * Opens [intent] over whatever is showing. Says how it went, because the
     * difference matters out loud: "opened", "waiting" (behind the lock
     * screen), or "tap" (a notification to tap).
     */
    private fun screen(ctx: Context, intent: Intent, what: String): Map<String, Any?> {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (intent.resolveActivity(ctx.packageManager) == null) throw Refused("no_app", "No app on this phone can open $what.")
        val isLocked = locked(ctx)
        val front = VoiceHub.appForeground
        val hands = ScreenHands.instance?.takeIf { ScreenHands.working }
        if (!front && !AssistantService.active && hands == null) {
            leaveToTap(ctx, intent, what)
            return mapOf("shown" to "tap", "locked" to isLocked)
        }
        try {
            // The service itself is the exempt caller, so use its context.
            (if (front) ctx else hands ?: AssistantService.instance ?: ctx).startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            throw Refused("no_app", "No app on this phone can open $what.")
        }
        return mapOf("shown" to if (isLocked) "waiting" else "opened", "locked" to isLocked)
    }

    private fun leaveToTap(ctx: Context, intent: Intent, what: String) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (!nm.areNotificationsEnabled()) {
            throw Refused("background", "Android only lets BookWorm open $what while BookWorm is on the screen, or when it is the phone's assistant app.")
        }
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, ctx.getString(R.string.phone_channel_name), NotificationManager.IMPORTANCE_HIGH),
        )
        val tap = PendingIntent.getActivity(ctx, 3, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        nm.notify(
            NOTIFICATION_ID,
            NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle("Tap to open $what")
                .setContentIntent(tap).setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setTimeoutAfter(10 * 60_000L)
                .build(),
        )
    }

    // ── Apps ───────────────────────────────────────────────────────────────

    /** Lower case, no accents, no punctuation: "YouTube Music!" → "youtube music". */
    internal fun plain(s: String): String =
        Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
            .replace(Regex("[^\\p{L}\\p{N}]+"), " ").trim()

    /**
     * How well a spoken name fits a label, 0 = not at all. Whole match, then
     * without spaces ("you tube"), then a label that starts with it, then whole
     * words inside it.
     */
    internal fun fit(spoken: String, label: String): Int {
        val s = plain(spoken); val l = plain(label)
        if (s.isEmpty() || l.isEmpty()) return 0
        val sj = s.replace(" ", ""); val lj = l.replace(" ", "")
        val words = l.split(" ")
        return when {
            s == l -> 100
            sj == lj -> 95
            l.startsWith("$s ") -> 80
            s.split(" ").all { it in words } -> 70
            sj.length >= 4 && lj.startsWith(sj) -> 60
            // "google chrome" for "Chrome": the label's words are all in what was said.
            words.all { it in s.split(" ") } && lj.length >= 4 -> 50
            else -> 0
        }
    }

    private fun openApp(ctx: Context, name: String): Map<String, Any?> {
        if (plain(name).isEmpty()) throw Refused("missing", "Which app?")
        val pm = ctx.packageManager
        val all = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .filter { it.activityInfo.packageName != ctx.packageName }
            .map { it to it.loadLabel(pm).toString() }
        val ranked = all.map { Triple(it.first, it.second, fit(name, it.second)) }.filter { it.third > 0 }.sortedByDescending { it.third }
        val best = ranked.firstOrNull() ?: throw Refused("not_found", "No app called \"$name\" is on this phone.")
        val ties = ranked.filter { it.third == best.third }.map { it.second }.distinct()
        if (ties.size > 1) throw Refused("ambiguous", "More than one app fits \"$name\".", mapOf("choices" to JSONArray(ties.take(5))))
        val a = best.first.activityInfo
        val launch = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setClassName(a.packageName, a.name)
            .addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        return screen(ctx, launch, best.second) + ("name" to best.second)
    }

    private fun directions(ctx: Context, to: String, mode: String): Map<String, Any?> {
        if (to.isBlank()) throw Refused("missing", "Where to?")
        val travel = mapOf("driving" to "driving", "walking" to "walking", "cycling" to "bicycling", "transit" to "transit")[mode]
        // The route is shown, not started: starting it is the person's tap.
        val url = Uri.parse("https://www.google.com/maps/dir/").buildUpon()
            .appendQueryParameter("api", "1").appendQueryParameter("destination", to)
            .apply { if (travel != null) appendQueryParameter("travelmode", travel) }.build()
        val maps = Intent(Intent.ACTION_VIEW, url).setPackage("com.google.android.apps.maps")
        val intent = if (maps.resolveActivity(ctx.packageManager) != null) maps else Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(to)))
        return screen(ctx, intent, "directions") + ("name" to to)
    }

    /** One video by its id, which plays; or YouTube's search, where the person
     *  picks. "Play from search" (as in [play]) only searches there too (seen on
     *  a Galaxy A16, Android 16). */
    private fun youtube(ctx: Context, query: String, video: String): Map<String, Any?> {
        if (video.isNotEmpty()) {
            if (!Regex("[A-Za-z0-9_-]{11}").matches(video)) throw Refused("missing", "Which video?")
            val watch = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/watch?v=$video"))
            val inApp = Intent(watch).setPackage("com.google.android.youtube")
            val how = screen(ctx, if (inApp.resolveActivity(ctx.packageManager) != null) inApp else watch, "YouTube")
            if (how["shown"] == "opened") playIfQuiet(ctx)
            return how
        }
        val q = query.trim().take(200)
        if (q.isEmpty()) throw Refused("missing", "What should YouTube look for?")
        val url = Uri.parse("https://www.youtube.com/results").buildUpon().appendQueryParameter("search_query", q).build()
        val app = "com.google.android.youtube"
        val intent = listOf(
            Intent(Intent.ACTION_SEARCH).setPackage(app).putExtra(android.app.SearchManager.QUERY, q),
            Intent(Intent.ACTION_VIEW, url).setPackage(app),
        ).firstOrNull { it.resolveActivity(ctx.packageManager) != null } ?: Intent(Intent.ACTION_VIEW, url) // the browser
        return screen(ctx, intent, "YouTube") + ("name" to q)
    }

    /** A video that was already open and paused stays paused when it is opened
     *  again (seen on a Galaxy A16). Once it has had time to start, press play,
     *  unless something is already playing. */
    private fun playIfQuiet(ctx: Context) {
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
            val am = audio(ctx)
            if (!am.isMusicActive) for (press in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                am.dispatchMediaKeyEvent(KeyEvent(press, KeyEvent.KEYCODE_MEDIA_PLAY))
            }
        }, 4_000)
    }

    /** Answers later: the picture comes from the system. See [Screenshot]. */
    private fun screenshot(ctx: Context, done: (JSONObject) -> Unit) = Screenshot.take(ctx, locked(ctx)) { r ->
        val out = JSONObject()
        r.fold({ out.put("ok", true).put("saved", it) }, { refuse(out, it as? Refused ?: Refused("failed", "The screenshot did not work.")) })
        done(out)
    }

    // ── Clock and calendar ─────────────────────────────────────────────────

    private fun alarm(ctx: Context, msg: JSONObject): Map<String, Any?> {
        val hour = msg.optInt("hour", -1); val minute = msg.optInt("minute", -1)
        if (hour !in 0..23 || minute !in 0..59) throw Refused("missing", "What time should the alarm be?")
        val i = Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, hour).putExtra(AlarmClock.EXTRA_MINUTES, minute)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        msg.optString("label").takeIf { it.isNotBlank() }?.let { i.putExtra(AlarmClock.EXTRA_MESSAGE, it.take(80)) }
        msg.optJSONArray("days")?.let { d ->
            val days = ArrayList<Int>()
            for (k in 0 until d.length()) d.optInt(k).takeIf { it in Calendar.SUNDAY..Calendar.SATURDAY }?.let(days::add)
            if (days.isNotEmpty()) i.putIntegerArrayListExtra(AlarmClock.EXTRA_DAYS, days)
        }
        return screen(ctx, i, "the alarm")
    }

    private fun timer(ctx: Context, seconds: Int, label: String): Map<String, Any?> {
        if (seconds !in 1..86_400) throw Refused("missing", "How long should the timer be? Up to 24 hours.")
        val i = Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, seconds).putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        if (label.isNotBlank()) i.putExtra(AlarmClock.EXTRA_MESSAGE, label.take(80))
        return screen(ctx, i, "the timer")
    }

    private fun event(ctx: Context, msg: JSONObject): Map<String, Any?> {
        val title = msg.optString("title"); val start = msg.optLong("start"); val end = msg.optLong("end")
        if (title.isBlank() || start <= 0) throw Refused("missing", "What is it called, and when does it start?")
        val i = Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, title.take(200))
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, if (end > start) end else start + 3_600_000L)
        msg.optString("place").takeIf { it.isNotBlank() }?.let { i.putExtra(CalendarContract.Events.EVENT_LOCATION, it.take(200)) }
        msg.optString("notes").takeIf { it.isNotBlank() }?.let { i.putExtra(CalendarContract.Events.DESCRIPTION, it.take(2000)) }
        return screen(ctx, i, "the event")
    }

    // ── Sound and light: no screen, so these work with the phone locked ────

    private fun audio(ctx: Context) = ctx.getSystemService(AudioManager::class.java)

    private fun media(ctx: Context, what: String): Map<String, Any?> {
        val key = when (what) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            // Jump ahead or back. How far, or whether at all, is up to the player.
            "forward" -> KeyEvent.KEYCODE_MEDIA_FAST_FORWARD
            "rewind" -> KeyEvent.KEYCODE_MEDIA_REWIND
            else -> throw Refused("missing", "Play, pause, next, previous, forward or rewind?")
        }
        val am = audio(ctx)
        val before = am.isMusicActive
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
        am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
        return mapOf("wasPlaying" to before)
    }

    private fun play(ctx: Context, query: String): Map<String, Any?> {
        if (query.isBlank()) throw Refused("missing", "Play what?")
        val i = Intent(android.provider.MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH)
            .putExtra(android.provider.MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
            .putExtra(android.app.SearchManager.QUERY, query.take(200))
        return screen(ctx, i, "the music app") + ("name" to query)
    }

    private fun percent(am: AudioManager): Int {
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        return (am.getStreamVolume(AudioManager.STREAM_MUSIC) * 100f / max).roundToInt()
    }

    private fun volume(ctx: Context, msg: JSONObject): Map<String, Any?> {
        val am = audio(ctx)
        val before = percent(am)
        val want = when {
            msg.has("percent") -> msg.optInt("percent")
            msg.has("change") -> before + msg.optInt("change")
            else -> throw Refused("missing", "How loud?")
        }.coerceIn(0, 100)
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        if (am.isVolumeFixed) throw Refused("failed", "This phone does not let apps change its volume.")
        try {
            am.setStreamVolume(AudioManager.STREAM_MUSIC, (want * max / 100f).roundToInt(), 0)
        } catch (_: SecurityException) { // it would have switched Do Not Disturb
            throw Refused("failed", "Do Not Disturb is holding the volume.")
        }
        return mapOf("before" to before, "now" to percent(am))
    }

    private var torchOn = false
    private var torchWatched = false

    private fun torchCamera(cm: CameraManager): String? = cm.cameraIdList.firstOrNull {
        val c = cm.getCameraCharacteristics(it)
        c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true &&
            c.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
    }

    private fun flashlight(ctx: Context, on: Boolean): Map<String, Any?> {
        val cm = ctx.getSystemService(CameraManager::class.java)
        val id = torchCamera(cm) ?: throw Refused("no_app", "This phone has no flashlight.")
        watchTorch(cm, id)
        val before = torchOn
        try { cm.setTorchMode(id, on) } catch (e: android.hardware.camera2.CameraAccessException) {
            throw Refused("busy", "The camera is in use, so the flashlight can't be switched.")
        }
        return mapOf("before" to before, "now" to on)
    }

    /** The quick-settings tile switches it too, so listen rather than remember. */
    fun watchTorch(ctx: Context) {
        val cm = ctx.getSystemService(CameraManager::class.java) ?: return
        try { torchCamera(cm)?.let { watchTorch(cm, it) } } catch (e: Exception) { Log.w(TAG, "no torch", e) }
    }

    private fun watchTorch(cm: CameraManager, id: String) {
        if (torchWatched) return
        torchWatched = true
        cm.registerTorchCallback(object : CameraManager.TorchCallback() {
            override fun onTorchModeChanged(cameraId: String, enabled: Boolean) { if (cameraId == id) torchOn = enabled }
        }, null)
    }

    private fun status(ctx: Context): Map<String, Any?> {
        val am = audio(ctx)
        val bm = ctx.getSystemService(android.os.BatteryManager::class.java)
        return mapOf(
            "battery" to bm.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY),
            "charging" to bm.isCharging, "volume" to percent(am), "playing" to am.isMusicActive,
            "flashlight" to torchOn, "locked" to locked(ctx), "assistant" to AssistantService.active,
        )
    }

    // ── People ─────────────────────────────────────────────────────────────

    private fun hasContacts(ctx: Context) =
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED

    /** A number as said ("555 0100", "+1 (555) 0100"), or null for a name. */
    internal fun asNumber(who: String): String? =
        who.trim().takeIf { Regex("^\\+?[0-9 ().\\-*#]{2,24}$").matches(it) }?.filter { it.isDigit() || it == '+' }?.takeIf { it.length >= 2 }

    private fun person(ctx: Context, action: String, msg: JSONObject, done: (JSONObject) -> Unit) {
        val who = msg.optString("who").trim()
        val text = msg.optString("message").take(1000)
        fun finish(block: () -> Map<String, Any?>) {
            val out = JSONObject()
            try {
                val r = block(); out.put("ok", true); for ((k, v) in r) out.put(k, v)
            } catch (e: Refused) { refuse(out, e) } catch (e: Exception) {
                Log.w(TAG, "person", e); out.put("ok", false).put("code", "failed").put("error", "The phone refused that.")
            }
            done(out)
        }
        fun open(number: String): Map<String, Any?> =
            if (action == "call") screen(ctx, Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null)), "the dialer")
            else screen(ctx, Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", number, null)).putExtra("sms_body", text), "the message")

        val number = asNumber(who)
        when {
            number != null -> finish { open(number) }
            who.isEmpty() -> finish { throw Refused("missing", "Who?") }
            hasContacts(ctx) -> finish { byName(ctx, who, msg.optString("kind"), ::open) }
            else -> WebHost.askForContacts({ finish { byName(ctx, who, msg.optString("kind"), ::open) } }, {
                finish { throw Refused("permission", "BookWorm may not look at your contacts, so it can't find $who. Allow Contacts for BookWorm in Android settings, or say the number.") }
            })
        }
    }

    private fun byName(ctx: Context, who: String, kind: String, open: (String) -> Map<String, Any?>): Map<String, Any?> {
        data class Row(val id: Long, val name: String, val number: String, val type: String, val main: Boolean)
        val rows = mutableListOf<Row>()
        val p = ContactsContract.CommonDataKinds.Phone.CONTENT_URI
        val cols = arrayOf(
            ContactsContract.CommonDataKinds.Phone.CONTACT_ID, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY,
            ContactsContract.CommonDataKinds.Phone.NUMBER, ContactsContract.CommonDataKinds.Phone.TYPE,
            ContactsContract.CommonDataKinds.Phone.IS_SUPER_PRIMARY,
        )
        ctx.contentResolver.query(p, cols, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val type = when (c.getInt(3)) {
                    ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE -> "mobile"
                    ContactsContract.CommonDataKinds.Phone.TYPE_HOME -> "home"
                    ContactsContract.CommonDataKinds.Phone.TYPE_WORK -> "work"
                    else -> "other"
                }
                rows += Row(c.getLong(0), c.getString(1) ?: continue, c.getString(2) ?: continue, type, c.getInt(4) != 0)
            }
        }
        val scored = rows.map { it to fit(who, it.name) }.filter { it.second > 0 }
        val top = scored.maxOfOrNull { it.second } ?: throw Refused("not_found", "Nobody called \"$who\" is in your contacts.")
        val people = scored.filter { it.second == top }.map { it.first }
        val names = people.map { it.name }.distinct()
        if (people.map { it.id }.distinct().size > 1 && names.size > 1) {
            throw Refused("ambiguous", "More than one contact fits \"$who\".", mapOf("choices" to JSONArray(names.take(5))))
        }
        val pick = people.firstOrNull { kind.isNotBlank() && it.type == kind }
            ?: people.firstOrNull { it.main } ?: people.firstOrNull { it.type == "mobile" } ?: people.first()
        return open(pick.number) + mapOf("name" to pick.name, "kind" to pick.type)
    }
}
