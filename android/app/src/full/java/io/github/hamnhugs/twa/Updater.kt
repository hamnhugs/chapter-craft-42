package io.github.hamnhugs.twa

import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.widget.ProgressBar
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Keeps the app up to date by itself. It is not in a store, so nothing else does.
 *
 * It asks GitHub for the newest release each time the app is opened and, if there
 * is one, a dialog offers it. It is Android's own dialog, not the page's, so a
 * page that won't load can still be updated away. Left alone, the update is
 * downloaded on Wi-Fi and installed once nothing is going on in the app: an
 * install ends the process, and with it a conversation, a program or the wake
 * phrase. A notification offers it when neither is possible. Android itself refuses a file that is not
 * signed with this app's key, or that is older than what is installed.
 *
 * State is touched on the main thread only; [io] does the slow work.
 */
object Updater {
    private const val TAG = "Updater"
    private const val CHANNEL = "updates"
    private const val NOTIFICATION_ID = 47
    private const val JOB_CHECK = 1
    private const val JOB_INSTALL = 2
    private const val HOUR = 3_600_000L
    const val ACTION_UPDATE = "io.github.hamnhugs.twa.UPDATE"

    class Release(val version: String, val url: String, val size: Long)

    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var busy = false
    /** The window in front, the dialog on it, and the version put off in it. */
    private var screen: Activity? = null
    private var dialog: AlertDialog? = null
    private var bar: ProgressBar? = null
    private var later: String? = null
    /** Tapped while a check was fetching it: goes on when that is done. */
    private var tapped = false

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private fun file(ctx: Context) = File(ctx.cacheDir, "update.apk")

    /** Is [a] newer than [b]? "apk-v4.10.0-native" is newer than "4.9.1-native". */
    fun newer(a: String, b: String): Boolean {
        val x = numbers(a); val y = numbers(b)
        for (i in 0 until maxOf(x.size, y.size)) {
            val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
            if (d != 0) return d > 0
        }
        return false
    }

    private fun numbers(v: String) =
        Regex("\\d+(\\.\\d+)*").find(v)?.value?.split(".")?.map { it.toIntOrNull() ?: 0 } ?: emptyList()

    // ── When ───────────────────────────────────────────────────────────────

    /** The app came to the front. */
    fun appOpened(a: Activity) {
        val fresh = screen !== a
        if (fresh) { closeDialog(); screen = a; later = null }
        val jobs = a.getSystemService(JobScheduler::class.java)
        if (jobs.getPendingJob(JOB_CHECK) == null) {
            jobs.schedule(
                JobInfo.Builder(JOB_CHECK, ComponentName(a, UpdateJob::class.java))
                    .setPeriodic(12 * HOUR).setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED).setPersisted(true).build(),
            )
        }
        // Tapped, then sent to Android's settings: goes on now the app is back.
        // Kept on disk, as Android may end the app when the switch is turned.
        val waiting = System.currentTimeMillis() - prefs(a).getLong("waiting", 0) < HOUR / 4
        prefs(a).edit().remove("waiting").apply()
        if (waiting && a.packageManager.canRequestPackageInstalls()) { update(a); return }
        if (fresh || System.currentTimeMillis() - prefs(a).getLong("checked", 0) > HOUR) check(a)
    }

    /** The window is gone, and a dialog on it must go first. */
    fun appClosed(a: Activity) {
        if (screen !== a) return
        closeDialog()
        screen = null
    }

    /** Looks for a newer version, and fetches it if that costs no mobile data. */
    fun check(ctx: Context, tell: Boolean = false, done: () -> Unit = {}) {
        val app = ctx.applicationContext
        if (busy) { if (tell) WebHost.notice("Already looking for an update."); done(); return }
        busy = true
        val metered = app.getSystemService(ConnectivityManager::class.java).isActiveNetworkMetered
        io.execute {
            val result = runCatching {
                val r = latest()
                // Asked at once: the download goes on behind the question.
                if (r != null) main.post { prompt(r, metered, tell) }
                if (r != null && !metered && !ready(app, r)) download(app, r)
                r
            }
            main.post {
                busy = false
                if (tapped) { tapped = false; fetchAndInstall(app); done(); return@post }
                result.onSuccess { r ->
                    prefs(app).edit().putLong("checked", System.currentTimeMillis()).apply()
                    if (r == null) {
                        file(app).delete()
                        cancelNotice(app)
                        if (tell) WebHost.notice("BookWorm is up to date (${BuildConfig.VERSION_NAME.substringBefore('-')}).")
                    } else found(app, r, tell)
                }.onFailure {
                    Log.w(TAG, "check failed", it)
                    if (tell) WebHost.notice("Couldn't check for an update. Is the phone online?", error = true)
                }
                done()
            }
        }
    }

    private fun found(ctx: Context, r: Release, tell: Boolean) {
        val here = ready(ctx, r)
        if (here && idle() && ctx.packageManager.canRequestPackageInstalls() && Build.VERSION.SDK_INT >= 31) {
            install(ctx)
            return
        }
        if (dialog == null) offer(ctx, if (here) "Tap to install version ${r.version}." else "Tap to get version ${r.version} (${r.size / 1_000_000} MB).")
        if (tell && dialog == null) WebHost.notice("Version ${r.version} is out. Tap the BookWorm notification to update.")
        if (here) ctx.getSystemService(JobScheduler::class.java).schedule(
            JobInfo.Builder(JOB_INSTALL, ComponentName(ctx, UpdateJob::class.java))
                .setMinimumLatency(HOUR / 2).setPersisted(true).build(),
        )
    }

    /** Would an install interrupt anything? */
    private fun idle() = !VoiceHub.appForeground && !VoiceHub.live() && !ProgramService.running &&
        !ScreenHands.working && !Schedules.calling &&
        // Only the assistant app may start listening again by itself afterwards.
        (HandsFreeService.instance == null || AssistantService.active)

    // ── The dialog ─────────────────────────────────────────────────────────

    /** Offers [r] once per opening of the app, but never into a conversation or a running program. */
    private fun prompt(r: Release, metered: Boolean, tell: Boolean) {
        val a = screen ?: return
        if (!VoiceHub.appForeground || a.isFinishing || dialog != null || tapped) return
        if (!tell && later == r.version) return
        if (VoiceHub.live() || ProgramService.running || ScreenHands.working) return
        val size = "${r.size / 1_000_000} MB" + if (metered) " of mobile data" else ""
        ask(a, "Update BookWorm?", "Version ${r.version} is out. You have ${BuildConfig.VERSION_NAME.substringBefore('-')}.\n\n" +
            "It takes about a minute ($size). BookWorm closes at the end: open it again and you have the new version.", r.version)
    }

    private fun ask(a: Activity, title: String, text: String, version: String?) {
        closeDialog()
        dialog = AlertDialog.Builder(a, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle(title)
            .setMessage(text)
            .setPositiveButton(if (version == null) "Try again" else "Update now") { _, _ -> dialog = null; update(a) }
            .setNegativeButton("Later") { _, _ -> dialog = null; later = version }
            .setOnCancelListener { dialog = null; later = version }
            .show()
            .apply { setCanceledOnTouchOutside(false) }
    }

    /** How far the update is, where the person is looking. [percent] -1: no telling. */
    private fun progress(text: String, percent: Int = -1) {
        val a = screen ?: return
        if (!VoiceHub.appForeground || a.isFinishing) return
        if (bar == null) {
            closeDialog()
            bar = ProgressBar(a, null, android.R.attr.progressBarStyleHorizontal).apply {
                val side = (24 * resources.displayMetrics.density).toInt()
                setPadding(side, side / 2, side, side / 2)
            }
            dialog = AlertDialog.Builder(a, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Updating BookWorm")
                .setMessage(text)
                .setView(bar)
                .setNegativeButton("Hide", null) // it goes on, and the notification says how far
                .setCancelable(false)
                .setOnDismissListener { if (dialog === it) { dialog = null; bar = null } }
                .show()
        }
        dialog?.setMessage(text)
        bar?.isIndeterminate = percent < 0
        if (percent >= 0) bar?.progress = percent
    }

    private fun closeDialog() {
        val d = dialog
        dialog = null
        bar = null
        runCatching { d?.dismiss() }
    }

    /** It went wrong: said in the dialog if that is still up, else in the notification. */
    private fun failed(ctx: Context, text: String) {
        val a = screen
        if (bar != null && a != null && VoiceHub.appForeground) {
            cancelNotice(ctx)
            ask(a, "Update didn't finish", text, null)
        } else offer(ctx, "$text Tap to try again.")
    }

    // ── The tap ────────────────────────────────────────────────────────────

    /** The person asked for it: mobile data and closing the app are fine. */
    fun update(a: Activity) {
        if (!a.packageManager.canRequestPackageInstalls()) {
            prefs(a).edit().putLong("waiting", System.currentTimeMillis()).commit()
            offer(a, "Allow BookWorm to install its updates, then come back.")
            Toast.makeText(a, "Turn this on for BookWorm, then go back.", Toast.LENGTH_LONG).show()
            try {
                a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}")))
            } catch (_: android.content.ActivityNotFoundException) { prefs(a).edit().remove("waiting").apply() }
            return
        }
        fetchAndInstall(a.applicationContext)
    }

    private fun fetchAndInstall(app: Context) {
        progress("Getting the update…")
        if (busy) { tapped = true; return }
        busy = true
        show(app, "Getting the update…", null, ongoing = true)
        io.execute {
            val result = runCatching {
                val r = latest()
                if (r != null && !ready(app, r)) download(app, r)
                r
            }
            main.post {
                busy = false
                tapped = false
                val r = result.getOrNull()
                when {
                    result.isFailure -> { Log.w(TAG, "update failed", result.exceptionOrNull()); failed(app, "The download didn't finish.") }
                    r == null -> { closeDialog(); cancelNotice(app) }
                    else -> install(app, asked = true)
                }
            }
        }
    }

    // ── The work (on [io]) ─────────────────────────────────────────────────

    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 30_000
        setRequestProperty("User-Agent", "BookWorm-Android")
    }

    /** The newest release, or null when this is it. */
    private fun latest(): Release? {
        val c = open(BuildConfig.UPDATE_FEED)
        val json = try {
            if (c.responseCode != 200) throw IOException("feed answered ${c.responseCode}")
            JSONObject(c.inputStream.bufferedReader().readText())
        } finally { c.disconnect() }
        val tag = json.getString("tag_name")
        if (!newer(tag, BuildConfig.VERSION_NAME)) return null
        val assets = json.getJSONArray("assets")
        val apk = (0 until assets.length()).map { assets.getJSONObject(it) }.firstOrNull { it.getString("name").endsWith(".apk") }
            ?: return null // its build is still running
        return Release(numbers(tag).joinToString("."), apk.getString("browser_download_url"), apk.getLong("size"))
    }

    /** Is the whole of [r] already downloaded? */
    private fun ready(ctx: Context, r: Release) =
        file(ctx).length() == r.size && prefs(ctx).getString("file", null) == r.version

    private fun download(ctx: Context, r: Release) {
        val out = file(ctx)
        prefs(ctx).edit().remove("file").commit()
        val c = open(r.url)
        try {
            if (c.responseCode != 200) throw IOException("download answered ${c.responseCode}")
            c.inputStream.use { from -> out.outputStream().use { to ->
                val buf = ByteArray(1 shl 16)
                var done = 0L
                var shown = -1
                while (true) {
                    val n = from.read(buf)
                    if (n < 0) break
                    to.write(buf, 0, n)
                    done += n
                    val percent = (done * 100 / r.size.coerceAtLeast(1)).toInt()
                    if (percent != shown) {
                        shown = percent
                        main.post { if (bar != null) progress("Getting the update… $percent%", percent) }
                    }
                }
            } }
        } finally { c.disconnect() }
        val pm = ctx.packageManager
        val got = pm.getPackageArchiveInfo(out.path, 0)
        val mine = pm.getPackageInfo(ctx.packageName, 0)
        if (out.length() != r.size || got == null || got.packageName != ctx.packageName ||
            PackageInfoCompat.getLongVersionCode(got) <= PackageInfoCompat.getLongVersionCode(mine)
        ) {
            out.delete()
            throw IOException("not an update for this app")
        }
        prefs(ctx).edit().putString("file", r.version).commit()
    }

    // ── Installing ─────────────────────────────────────────────────────────

    private fun install(ctx: Context, asked: Boolean = false) {
        busy = true
        if (asked) {
            show(ctx, "Installing the update…", null, ongoing = true)
            if (bar != null) progress("Installing… BookWorm closes now. Open it again in a moment.")
        }
        io.execute {
            val failed = runCatching {
                val installer = ctx.packageManager.packageInstaller
                installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
                val apk = file(ctx)
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(ctx.packageName)
                params.setSize(apk.length())
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                val id = installer.createSession(params)
                installer.openSession(id).use { s ->
                    s.openWrite("bookworm", 0, apk.length()).use { to ->
                        apk.inputStream().use { it.copyTo(to, 1 shl 16) }
                        s.fsync(to)
                    }
                    prefs(ctx).edit().putBoolean("asked", asked).commit()
                    // Android fills in the result, so this one has to be mutable.
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    s.commit(PendingIntent.getBroadcast(ctx, 7, Intent(ctx, UpdateResult::class.java), flags).intentSender)
                }
            }.exceptionOrNull()
            main.post {
                busy = false
                tapped = false
                if (failed != null) { Log.w(TAG, "install failed", failed); failed(ctx, "The update didn't install.") }
            }
        }
    }

    /** Android's answer. On success this process is already gone. */
    fun result(ctx: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            // Heard by the new version, after updated() has said so: nothing to add.
            PackageInstaller.STATUS_SUCCESS -> {}
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                closeDialog()
                if (VoiceHub.appForeground) ctx.startActivity(confirm)
                show(ctx, "Tap to install the update.", PendingIntent.getActivity(
                    ctx, 8, confirm, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> offer(ctx, "Tap to install the update.")
            else -> {
                Log.w(TAG, "install refused: $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                prefs(ctx).edit().remove("file").apply()
                failed(ctx, "The update didn't install.")
            }
        }
    }

    /** The new version's first start (RestartReceiver). */
    fun updated(ctx: Context) {
        file(ctx).delete()
        ctx.getSystemService(JobScheduler::class.java).cancel(JOB_INSTALL)
        val asked = prefs(ctx).getBoolean("asked", false)
        prefs(ctx).edit().remove("file").remove("asked").apply()
        // It closed under the person's hands: say it is done. Android won't let it open itself.
        if (asked) show(ctx, "Updated to ${BuildConfig.VERSION_NAME.substringBefore('-')}. Tap to open.", openApp(ctx, null)) else cancelNotice(ctx)
    }

    // ── Notification ───────────────────────────────────────────────────────

    private fun openApp(ctx: Context, action: String?) = PendingIntent.getActivity(
        ctx, if (action == null) 9 else 10,
        Intent(ctx, MainActivity::class.java).setAction(action ?: Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun offer(ctx: Context, text: String) = show(ctx, text, openApp(ctx, ACTION_UPDATE))

    private fun show(ctx: Context, text: String, tap: PendingIntent?, ongoing: Boolean = false) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, ctx.getString(R.string.updates_channel_name), NotificationManager.IMPORTANCE_DEFAULT))
        nm.notify(
            NOTIFICATION_ID,
            NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle("BookWorm update")
                .setContentText(text)
                .setContentIntent(tap)
                .setOngoing(ongoing)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .build(),
        )
    }

    private fun cancelNotice(ctx: Context) = ctx.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
}

/** Twice a day on Wi-Fi, and once more later when the app was in use. */
class UpdateJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        VoiceHub.init(this)
        Updater.check(this) { jobFinished(params, false) }
        return true
    }

    override fun onStopJob(params: JobParameters) = false // the next one starts over
}

class UpdateResult : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) { VoiceHub.init(ctx); Updater.result(ctx, intent) }
}
