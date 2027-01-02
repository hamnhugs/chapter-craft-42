package io.github.hamnhugs.twa

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.util.Log
import android.view.KeyEvent
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Bookworm's hands in other apps: reads what is on the screen, taps, types,
 * swipes. docs/screen-control/CONTRACT.md is what the page may ask.
 *
 * Off until the person turns it on in Android's accessibility settings, and
 * even then it looks at NOTHING unless a session is open: a task the person
 * started, with a bar on the screen and a Stop. What it will never do is
 * decided here, not by the page ([offLimits], password fields).
 *
 * Reading and touching happen on [hands], a thread of their own (they wait for
 * the other app); session state changes on the main thread.
 */
class ScreenHands : AccessibilityService() {
    companion object {
        private const val TAG = "ScreenHands"
        private const val FIND_MS = 8_000L
        private const val SETTLE_QUIET_MS = 350L
        private const val SETTLE_MAX_MS = 3_000L
        private const val HOLD_TO_STOP_MS = 1_500L
        private const val TICK_MS = 500L

        @Volatile var instance: ScreenHands? = null
            private set
        /** What the open session is called, or null. */
        @Volatile var session: String? = null
            private set
        val working get() = session != null

        /** Apps no task belongs in, whoever asks. Money, passwords, and
         *  Android's own settings, installs and permission questions. */
        private val OFF_PACKAGES = setOf(
            "com.android.settings", "com.android.permissioncontroller", "com.google.android.permissioncontroller",
            "com.android.packageinstaller", "com.google.android.packageinstaller", "com.samsung.android.packageinstaller",
            "com.samsung.accessibility", "com.google.android.apps.walletnfcrel", "com.samsung.android.spay",
            "com.samsung.android.samsungpass", "com.samsung.android.samsungpassautofill", "com.squareup.cash", "com.venmo",
            "com.zellepay.zelle", "com.agilebits.onepassword", "com.onepassword.android", "com.x8bit.bitwarden", "com.lastpass.lpandroid",
            "com.dashlane", "com.azure.authenticator", "com.robinhood.android", "com.coinbase.android",
        )
        private val OFF_PACKAGE_PARTS = listOf("bank", "wallet", "paypal", "chase", "wellsfargo", "capitalone", "creditunion", "keepass", "authenticator", "securefolder")
        private val OFF_NAMES = Regex("\\b(bank|banking|wallet|credit union|authenticator|password manager|passwords)\\b", RegexOption.IGNORE_CASE)

        fun offLimits(pkg: String, name: String) =
            pkg in OFF_PACKAGES || OFF_PACKAGE_PARTS.any { pkg.contains(it, true) } || OFF_NAMES.containsMatchIn(name)

        /** One request from the page. Answers once, on the main thread. */
        fun run(ctx: Context, msg: JSONObject, done: (JSONObject) -> Unit) {
            val op = msg.optString("op")
            val s = instance
            fun no(code: String, text: String) = done(JSONObject().put("ok", false).put("code", code).put("error", text))
            when (op) {
                "status" -> done(JSONObject().put("ok", true).put("on", s != null).put("session", working)
                    .put("locked", locked(ctx)).put("screenOff", !awake(ctx)))
                "settings" -> { openSettings(ctx); done(JSONObject().put("ok", true)) }
                "end" -> { s?.finish(null); done(JSONObject().put("ok", true)) }
                else -> when {
                    s == null -> no("off", "Screen control is off. Turn on BookWorm in Android's accessibility settings.")
                    !awake(ctx) -> no("screen_off", "The screen is off.")
                    locked(ctx) -> no("locked", "The phone is locked.")
                    op == "begin" -> { s.begin(msg.optString("name"), msg.optInt("minutes", 30)); done(JSONObject().put("ok", true)) }
                    !working -> no("no_session", "No screen task is open.")
                    op == "line" -> { s.bar.line(msg.optString("text").take(140)); done(JSONObject().put("ok", true)) }
                    else -> s.work(op, msg, done)
                }
            }
        }

        private fun locked(ctx: Context) = ctx.getSystemService(KeyguardManager::class.java).isKeyguardLocked
        private fun awake(ctx: Context) = ctx.getSystemService(PowerManager::class.java).isInteractive

        fun openSettings(ctx: Context) {
            val me = ComponentName(ctx, ScreenHands::class.java).flattenToString()
            // Undocumented, harmless where unknown: scrolls to our row.
            val args = Bundle().apply { putString(":settings:fragment_args_key", me) }
            ctx.startActivity(
                Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    .putExtra(":settings:fragment_args_key", me).putExtra(":settings:show_fragment_args", args),
            )
        }

        /** The page is gone, and the task with it. */
        fun pageGone() { instance?.finish(null) }

        fun frontChanged() { instance?.showBar() }
        /** The bar, before there is a session: a schedule needs the page awake. */
        fun calling(line: String) { instance?.run { if (!working) bar.line(line); showBar() } }

        /** Hides the bar while [Screenshot] takes its picture. */
        fun barUnseen(on: Boolean) { if (working) instance?.bar?.unseen(on) }
    }

    private class No(val code: String, message: String, val look: ScreenLook? = null) : Exception(message)

    private val main = Handler(Looper.getMainLooper())
    private lateinit var thread: HandlerThread
    private lateinit var hands: Handler
    private lateinit var bar: ScreenBar
    private var busy = false
    @Volatile private var lastChange = 0L
    /** Goes up when a session ends: work begun before that stops. */
    @Volatile private var turn = 0
    private var stamp = 0
    private var last: ScreenLook? = null

    override fun onServiceConnected() {
        VoiceHub.init(this)
        thread = HandlerThread("hands").apply { start() }
        hands = Handler(thread.looper)
        bar = ScreenBar(this) { if (working) finish("button") else Schedules.quiet() }
        instance = this
        registerReceiver(lockWatch, IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_USER_PRESENT) })
        VoiceHub.emit("screen-state", "on" to true)
        Schedules.look(this)
    }

    override fun onUnbind(intent: Intent?): Boolean {
        finish("service")
        if (instance === this) {
            instance = null
            try { unregisterReceiver(lockWatch) } catch (_: IllegalArgumentException) {}
            thread.quitSafely()
            VoiceHub.emit("screen-state", "on" to false)
        }
        return super.onUnbind(intent)
    }

    override fun onInterrupt() {}

    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        if (working && e.packageName != packageName) lastChange = SystemClock.uptimeMillis()
    }

    private val lockWatch = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            if (i.action == Intent.ACTION_SCREEN_OFF) finish("locked") else Schedules.look(this@ScreenHands)
        }
    }

    // ── The session ────────────────────────────────────────────────────────

    private val timeUp = Runnable { finish("time") }
    private val tick = object : Runnable {
        override fun run() { if (working) { VoiceHub.emit("program-tick"); main.postDelayed(this, TICK_MS) } }
    }

    private fun begin(name: String, minutes: Int) {
        val fresh = !working
        session = name.replace(Regex("\\s+"), " ").trim().take(80).ifEmpty { "Bookworm is working" }
        bar.line(session!!)
        main.removeCallbacks(timeUp)
        main.postDelayed(timeUp, minutes.coerceIn(1, 240) * 60_000L)
        if (fresh) { last = null; main.post(tick) }
        showBar()
    }

    /** [by] null: the page ended it and need not be told. */
    private fun finish(by: String?) {
        if (!working) return
        session = null
        turn++
        main.removeCallbacks(timeUp); main.removeCallbacks(holdStop)
        if (by != null) VoiceHub.emit("screen-stop", "by" to by)
        last = null
        // After the message above: it needs the page still in reach.
        main.post { if (!working && !Schedules.calling) { bar.hide(); WebHost.place() } }
    }

    fun showBar() {
        if ((working || Schedules.calling) && !VoiceHub.appForeground) bar.show() else if (bar.shown) {
            WebHost.place() // takes the page back before its window goes
            if ((!working && !Schedules.calling) || VoiceHub.appForeground) bar.hide()
        }
        WebHost.place()
    }

    /** Where the page is drawn while another app is in front, or null. */
    fun pageHolder(): ScreenBar? = bar.takeIf { (working || Schedules.calling) && it.shown }

    // Volume down held: works with gloves, wet hands, or a bar out of reach.
    private val holdStop = Runnable { held = true; finish("keys") }
    private var held = false

    override fun onKeyEvent(e: KeyEvent): Boolean {
        if (e.keyCode != KeyEvent.KEYCODE_VOLUME_DOWN) return false
        if (!working && !held) return false
        when (e.action) {
            KeyEvent.ACTION_DOWN -> if (e.repeatCount == 0) { held = false; main.postDelayed(holdStop, HOLD_TO_STOP_MS) }
            KeyEvent.ACTION_UP -> {
                main.removeCallbacks(holdStop)
                // A short press still does what it always does.
                if (!held) getSystemService(AudioManager::class.java).adjustSuggestedStreamVolume(
                    AudioManager.ADJUST_LOWER, AudioManager.USE_DEFAULT_STREAM_TYPE, AudioManager.FLAG_SHOW_UI)
                held = false
            }
        }
        return true
    }

    // ── Doing one thing ────────────────────────────────────────────────────

    private fun work(op: String, msg: JSONObject, done: (JSONObject) -> Unit) {
        if (busy) { done(JSONObject().put("ok", false).put("code", "busy").put("error", "Still doing the last thing.")); return }
        busy = true
        val mine = turn
        hands.post {
            val out = JSONObject()
            fun put(look: ScreenLook?, changed: Boolean) { look?.json(changed)?.let { j -> for (k in j.keys()) out.put(k, j.get(k)) } }
            try {
                val before = last
                val did = when (op) {
                    "look" -> null
                    "tap" -> tap(msg, mine)
                    "type" -> type(msg, mine)
                    "swipe" -> swipe(msg, mine)
                    "key" -> key(msg.optString("key"))
                    else -> throw No("failed", "This version of the app cannot do \"$op\".")
                }
                settle(if (did == null) 0L else 250L, mine)
                // Leaving a screen that is off limits, it is still there for a moment.
                var look = try { look() } catch (e: No) {
                    if (did == null || (e.code != "private" && e.code != "own")) throw e
                    Thread.sleep(900); still(mine); look()
                }
                // Read too soon, a press looks as if it did nothing, and doing it
                // again is how a thing gets posted twice.
                // Looked at again every 150 ms, up to the old 1.2 s: most screens
                // that do change are back well before it.
                if (did != null && before != null && before.print == look.print) {
                    for (t in 0 until 8) {
                        Thread.sleep(150); still(mine)
                        look = look()
                        if (look.print != before.print) break
                    }
                }
                put(look, before == null || before.print != look.print)
                if (did != null) out.put("did", did)
                if (msg.optBoolean("shot")) picture()?.let { out.put("shot", it) } ?: out.put("noShot", "This screen does not allow pictures.")
                out.put("ok", true)
            } catch (e: No) {
                put(e.look, false)
                out.put("ok", false).put("code", e.code).put("error", e.message)
            } catch (e: Exception) {
                Log.w(TAG, "$op failed", e)
                out.put("ok", false).put("code", "failed").put("error", "The phone did not manage that.")
            }
            main.post { busy = false; done(out) }
        }
    }

    private fun still(mine: Int) { if (turn != mine || !working) throw No("stopped", "Stopped.") }

    /** Until the screen has been quiet a moment. A playing video never is. */
    private fun settle(atLeast: Long, mine: Int) {
        val from = SystemClock.uptimeMillis()
        while (true) {
            still(mine)
            val now = SystemClock.uptimeMillis()
            if (now - from >= SETTLE_MAX_MS) return
            if (now - from >= atLeast && now - maxOf(lastChange, 0L) >= SETTLE_QUIET_MS) return
            Thread.sleep(40)
        }
    }

    private fun size(): Rect =
        if (Build.VERSION.SDK_INT >= 30) Rect(getSystemService(WindowManager::class.java).currentWindowMetrics.bounds)
        else resources.displayMetrics.let { Rect(0, 0, it.widthPixels, it.heightPixels) }

    private fun nameOf(pkg: String): String = try {
        packageManager.run { getApplicationLabel(getApplicationInfo(pkg, 0)).toString() }
    } catch (_: Exception) { pkg.substringAfterLast('.') }

    /** Reads the screen, unless it is one nobody but the person should. */
    private fun look(): ScreenLook {
        var l: ScreenLook? = null
        for (go in 0 until 8) { // between two screens there is a moment with none
            l = ScreenLook.read(this, ++stamp, size(), ::nameOf)
            if (l != null && l.pkg.isNotEmpty()) break
            Thread.sleep(150)
        }
        val look = l ?: throw No("failed", "The screen could not be read.")
        if (look.pkg == packageName) throw No("own", "BookWorm itself is on the screen. Open the app the task is about first.")
        if (offLimits(look.pkg, look.app)) throw No("private", "${look.app} is on the screen. BookWorm keeps out of money, passwords and Android's own settings.")
        last = look
        return look
    }

    // ── Finding what is meant ──────────────────────────────────────────────

    private class Spot(val x: Int, val y: Int, val el: ScreenLook.El?)

    private fun target(msg: JSONObject, mine: Int): Spot? {
        val find = msg.optJSONObject("find")
        return when {
            find != null -> find(find, mine).let(::spot)
            msg.has("i") -> {
                val now = last
                val el = now?.els?.getOrNull(msg.optInt("i"))
                if (now == null || el == null || now.stamp != msg.optInt("stamp")) throw No("stale", "The screen has changed since then.", look())
                // Still what it was? Lists recycle their rows under a new name.
                val fresh = look()
                val again = fresh.els.filter { it.sameAs(el) }
                fun far(e: ScreenLook.El) = kotlin.math.abs(e.box.centerY() - el.box.centerY()) + kotlin.math.abs(e.box.centerX() - el.box.centerX())
                val near = again.minByOrNull(::far) ?: throw No("stale", "That is no longer on the screen.", fresh)
                // Many "Like" buttons in a feed that moved: which one was meant?
                if (again.size > 1 && far(near) > fresh.h / 25) throw No("stale", "The screen moved, and there is more than one of those.", fresh)
                spot(near)
            }
            msg.has("x") && msg.has("y") -> {
                val now = look()
                val x = (msg.optInt("x").coerceIn(0, 1000) * (now.w - 1)) / 1000
                val y = (msg.optInt("y").coerceIn(0, 1000) * (now.h - 1)) / 1000
                // The smallest thing under it, so a password field stays one.
                Spot(x, y, now.els.filter { it.box.contains(x, y) }.minByOrNull { it.box.width() * it.box.height() })
            }
            else -> null
        }
    }

    private fun spot(e: ScreenLook.El) = Spot(e.box.centerX(), e.box.centerY(), e)

    private fun plain(s: String) = PhoneActions.plain(s)

    private fun fits(e: ScreenLook.El, f: JSONObject, loose: Boolean): Boolean {
        fun same(want: String, have: String) = if (loose) plain(want).let { it.isNotEmpty() && it == plain(have) } else want == have
        val t = f.optString("text"); val d = f.optString("desc"); val id = f.optString("id"); val c = f.optString("cls")
        if (t.isEmpty() && d.isEmpty() && id.isEmpty()) return false
        // Words a person would call it by may be its text or its hidden label.
        if (t.isNotEmpty() && !same(t, e.text) && !same(t, e.desc)) return false
        if (d.isNotEmpty() && !same(d, e.desc) && !same(d, e.text)) return false
        if (id.isNotEmpty() && id != e.id) return false
        return c.isEmpty() || c == e.cls
    }

    private fun find(f: JSONObject, mine: Int): ScreenLook.El {
        val until = SystemClock.uptimeMillis() + FIND_MS
        while (true) {
            still(mine)
            val now = look()
            val all = now.els.filter { fits(it, f, false) }.ifEmpty { now.els.filter { fits(it, f, true) } }
            // The words, and the button around them: the button is meant.
            val hits = all.filter { it.kind != "text" && it.kind != "list" }.ifEmpty { all }
            if (f.has("nth")) hits.getOrNull(f.optInt("nth"))?.let { return it }
            else if (hits.size == 1) return hits[0]
            else if (hits.size > 1) throw No("ambiguous", "More than one thing on the screen fits.", now)
            if (SystemClock.uptimeMillis() > until) throw No("not_found", "That is not on the screen.", now)
            Thread.sleep(300)
        }
    }

    // ── Touching ───────────────────────────────────────────────────────────

    private fun refuseSecret(e: ScreenLook.El?) {
        if (e?.password == true) throw No("private", "That is a password. BookWorm leaves those to you.")
    }

    private fun tap(msg: JSONObject, mine: Int): String {
        val at = target(msg, mine) ?: throw No("failed", "Tap what?")
        refuseSecret(at.el)
        if (at.el?.state?.contains("disabled") == true) throw No("failed", "That is greyed out, so it cannot be pressed.", last)
        still(mine)
        val long = msg.optBoolean("long")
        val node = at.el?.node
        // Asking the button itself cannot miss, even if it is moving. By place
        // only when it has no such thing, or when a place is what was asked.
        if (node != null && !msg.has("x")) {
            val ok = if (long) node.isLongClickable && node.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)
            else node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            if (ok) return "pressed"
        }
        touch(Path().apply { moveTo(at.x.toFloat(), at.y.toFloat()) }, if (long) 700L else 60L, listOf(at.x to at.y))
        return "touched"
    }

    private fun touch(path: Path, ms: Long, points: List<Pair<Int, Int>>, still: Path? = null) {
        val under = CountDownLatch(1)
        var through = false
        main.post { through = points.any { bar.covers(it.first, it.second) }; if (through) bar.letThrough(true); under.countDown() }
        under.await(1, TimeUnit.SECONDS)
        if (through) Thread.sleep(80)
        val over = CountDownLatch(1)
        var ok = false
        fun one(s: GestureDescription.StrokeDescription) = GestureDescription.Builder().addStroke(s).build()
        val first = GestureDescription.StrokeDescription(path, 0, ms, still != null)
        val sent = dispatchGesture(
            one(first),
            object : GestureResultCallback() {
                override fun onCompleted(g: GestureDescription?) {
                    ok = true
                    // The finger rests before it lifts, so the list does not fly on.
                    if (still == null || !dispatchGesture(one(first.continueStroke(still, 0, 120, false)), object : GestureResultCallback() {
                            override fun onCompleted(g: GestureDescription?) { over.countDown() }
                            override fun onCancelled(g: GestureDescription?) { over.countDown() }
                        }, main)) over.countDown()
                }
                override fun onCancelled(g: GestureDescription?) { over.countDown() }
            }, main,
        )
        if (sent) over.await(ms + 3_000, TimeUnit.MILLISECONDS)
        if (through) main.post { bar.letThrough(false) }
        if (!sent || !ok) throw No("failed", "Another touch got in the way.", last)
    }

    private fun swipe(msg: JSONObject, mine: Int): String {
        val at = target(msg, mine)
        val all = size()
        val box = at?.el?.box ?: Rect(all).apply { inset(0, all.height() / 6) } // clear of the system bars
        val cx = box.exactCenterX(); val cy = box.exactCenterY()
        val dx = box.width() * 0.36f; val dy = box.height() * 0.36f
        val (a, b) = when (msg.optString("dir")) {
            "up" -> (cx to cy + dy) to (cx to cy - dy)
            "down" -> (cx to cy - dy) to (cx to cy + dy)
            "left" -> (cx + dx to cy) to (cx - dx to cy)
            "right" -> (cx - dx to cy) to (cx + dx to cy)
            else -> throw No("failed", "Swipe up, down, left or right?")
        }
        still(mine)
        touch(Path().apply { moveTo(a.first, a.second); lineTo(b.first, b.second) }, 450L, listOf(a.first.toInt() to a.second.toInt()),
            still = Path().apply { moveTo(b.first, b.second); lineTo(b.first, b.second + 1) })
        return "swiped"
    }

    private fun key(name: String): String {
        if (name == "enter") { enter(findFocus(AccessibilityNodeInfo.FOCUS_INPUT)); return "pressed enter" }
        val what = when (name) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            else -> throw No("failed", "Back, home, recents, enter or notifications?")
        }
        if (!performGlobalAction(what)) throw No("failed", "The phone refused that.")
        return "pressed $name"
    }

    // ── Writing ────────────────────────────────────────────────────────────

    private fun type(msg: JSONObject, mine: Int): String {
        val at = target(msg, mine)
        refuseSecret(at?.el)
        if (at == null) look() // still refuses a private app
        var field = at?.el?.node
        if (field == null || !field.isEditable) {
            if (at != null) { // a "What's new?" that turns into a field when pressed
                if (field?.isClickable != true || !field.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    touch(Path().apply { moveTo(at.x.toFloat(), at.y.toFloat()) }, 60L, listOf(at.x to at.y))
                }
                settle(400L, mine)
            }
            field = findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: throw No("not_found", "There is no field to write in.", look())
        } else if (!field.isFocused) {
            field.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            field.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            settle(250L, mine)
            field.refresh()
        }
        if (field.isPassword) throw No("private", "That is a password. BookWorm leaves those to you.")
        still(mine)
        val text = msg.optString("text").take(5_000)
        val had = if (field.isShowingHintText) "" else field.text?.toString() ?: ""
        val want = if (msg.optBoolean("add")) had + text else text
        val set = field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, want)
        })
        Thread.sleep(150)
        field.refresh()
        // Some fields say yes and stay empty: write as a keyboard would.
        val now = if (field.isShowingHintText) "" else field.text?.toString() ?: ""
        if (text.isNotEmpty() && (!set || !same(now, want)) && !writeAsKeyboard(want, now)) {
            throw No("failed", "The words did not go into that field.", look())
        }
        if (msg.optBoolean("enter")) enter(field)
        return "typed"
    }

    /** Fields tidy what they are given (links, line ends), so not letter by letter. */
    private fun same(now: String, want: String) = plain(now).startsWith(plain(want).take(40)) && (plain(want).isNotEmpty() || now == want)

    private fun writeAsKeyboard(want: String, now: String): Boolean {
        if (Build.VERSION.SDK_INT < 33) return false
        val c = inputMethod?.currentInputConnection ?: return false
        if (now.isNotEmpty()) c.setSelection(0, now.length)
        c.commitText(want, 1, null)
        Thread.sleep(200)
        return true
    }

    private fun enter(field: AccessibilityNodeInfo?) {
        if (Build.VERSION.SDK_INT >= 30 && field?.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id) == true) return
        if (Build.VERSION.SDK_INT >= 33) inputMethod?.currentInputConnection?.let {
            it.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER)); it.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER)); return
        }
        throw No("failed", "Enter cannot be pressed here.", last)
    }

    // ── A picture, only for the page and only when asked ───────────────────

    private fun picture(): String? {
        if (Build.VERSION.SDK_INT < 30) return null
        main.post { bar.unseen(true) }
        Thread.sleep(90)
        val over = CountDownLatch(1)
        var pic: String? = null
        takeScreenshot(android.view.Display.DEFAULT_DISPLAY, { it.run() }, object : TakeScreenshotCallback {
            override fun onSuccess(r: ScreenshotResult) {
                try {
                    val hard = Bitmap.wrapHardwareBuffer(r.hardwareBuffer, r.colorSpace)
                    val soft = hard?.copy(Bitmap.Config.ARGB_8888, false)
                    r.hardwareBuffer.close()
                    if (soft != null) {
                        val w = 720; val h = soft.height * w / soft.width
                        val bytes = ByteArrayOutputStream()
                        Bitmap.createScaledBitmap(soft, w, h, true).compress(Bitmap.CompressFormat.JPEG, 70, bytes)
                        pic = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
                    }
                } finally { over.countDown() }
            }
            override fun onFailure(code: Int) { Log.i(TAG, "no picture: $code"); over.countDown() }
        })
        over.await(3, TimeUnit.SECONDS)
        main.post { bar.unseen(false) }
        return pic
    }
}
