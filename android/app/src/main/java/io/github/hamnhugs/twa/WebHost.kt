package io.github.hamnhugs.twa

import android.annotation.SuppressLint
import android.content.Context
import android.content.MutableContextWrapper
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject

/**
 * The page, owned by the process instead of the window.
 *
 * The WebView used to live and die with MainActivity, so closing the app ended
 * any chance of answering "activate hands free mode". Here it outlives the
 * activity: the activity borrows it while it exists, and with no activity at
 * all the page can still be loaded and hold a whole conversation.
 *
 * WHERE THE VIEW IS PLACED DECIDES HOW THE PAGE RUNS ([place]). A WebView
 * attached to a window counts as hidden when that window is (screen off), and
 * Chromium then throttles its timers, up to once a minute. One attached to
 * NOTHING counts as visible, by design (visible = !paused && (!attached ||
 * window visible)). So during a conversation in the background the view is
 * taken out of its window; otherwise it is left hidden, or paused, and costs
 * next to nothing.
 *
 * That holds only for a view that was NEVER in a window. One that has been and
 * was taken out counts as hidden (Chromium, BrowserViewRenderer::IsClientVisible).
 * Its timers then run once a second at most, seen steady for eight minutes and
 * more, which is enough for a program ([ProgramService]) to keep its times.
 *
 * Main thread only.
 */
@SuppressLint("StaticFieldLeak") // the context is swapped back to the app's
object WebHost {
    private const val TAG = "WebHost"
    private const val BRIDGE = "BookwormNative"
    /** The version from GitHub, not the Play Store one (docs/play-store/README.md). */
    const val FULL = BuildConfig.FLAVOR == "full"
    private val site: Uri = Uri.parse(BuildConfig.START_URL)
    private val siteHosts = setOf(site.host!!, "www.${site.host}")
    private val siteOrigins = siteHosts.map { "${site.scheme}://$it${if (site.port > 0) ":${site.port}" else ""}" }.toSet()

    private var web: WebView? = null
    private var wrapper: MutableContextWrapper? = null
    private var proxy: JavaScriptReplyProxy? = null
    private var tts: PhoneTts? = null
    private var activity: MainActivity? = null
    private var loadFailed = false
    private var pendingSession: JSONObject? = null
    /** An icon was tapped and the page is not ready to be told yet. */
    private var pendingProgram: String? = null
    /** This page load has spoken. [proxy] alone can still be the last one's. */
    private var pageReady = false

    fun isSite(uri: Uri) = uri.scheme == site.scheme && uri.host in siteHosts

    // ── The activity borrows the view ──────────────────────────────────────

    fun attach(a: MainActivity, saved: Bundle?) {
        activity = a
        if (web == null) {
            val w = create(a)
            if (saved == null || w.restoreState(saved) == null) w.loadUrl(BuildConfig.START_URL)
        } else if (loadFailed) {
            web!!.loadUrl(BuildConfig.START_URL)
        }
        wrapper!!.baseContext = a // menus and dialogs need a window
        web!!.webChromeClient = a.chrome
        putInWindow(a)
    }

    fun detach(a: MainActivity) {
        if (activity !== a) return // a newer window already has the view
        activity = null
        val w = web ?: return
        (w.parent as? ViewGroup)?.removeView(w)
        w.webChromeClient = null
        wrapper!!.baseContext = a.applicationContext
        if (!VoiceHub.needsMic() && !ProgramService.running && !ScreenHands.working && !Schedules.calling) close() else place()
    }

    /** Nothing left to listen for and no window: let the page go. */
    private fun close() {
        VoiceHub.pageReset()
        web?.destroy()
        web = null
        proxy = null
        pendingProgram = null // closed before it could run: not next time either
    }

    fun save(out: Bundle) { web?.saveState(out) }
    fun canGoBack() = web?.canGoBack() == true
    fun goBack() { web?.goBack() }
    fun load(url: String) { web?.loadUrl(url) }

    private fun putInWindow(a: MainActivity) {
        val w = web ?: return
        if (w.parent === a.root) return
        (w.parent as? ViewGroup)?.removeView(w)
        a.root.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    /** Puts the view where the current state needs it (see the class note). */
    fun place() {
        val w = web ?: return
        val a = activity
        val live = VoiceHub.live() || ProgramService.running || ScreenHands.working || Schedules.calling
        val bar = ScreenHands.instance?.pageHolder()
        when {
            VoiceHub.appForeground && a != null -> { putInWindow(a); w.onResume() }
            bar != null -> { bar.hold(w); w.onResume() }
            live -> { (w.parent as? ViewGroup)?.removeView(w); w.onResume() }
            a != null -> { putInWindow(a); w.onResume() } // hidden with its window
            else -> w.onPause()
        }
        // Mid-conversation the renderer must survive; idle in the background
        // Android may reclaim it, and the next wake loads a fresh page.
        w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, !live && !VoiceHub.appForeground)
    }

    // ── The page ───────────────────────────────────────────────────────────

    @SuppressLint("SetJavaScriptEnabled")
    private fun create(ctx: Context): WebView {
        val app = ctx.applicationContext
        if (tts == null) tts = PhoneTts(app)
        val wrap = MutableContextWrapper(activity ?: app)
        val w = WebView(wrap)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // replies speak on their own
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(true) // window.open → captured by the activity
            javaScriptCanOpenWindowsAutomatically = true
        }
        w.webViewClient = SiteClient()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(w, BRIDGE, siteOrigins) { _, message, _, isMainFrame, replyProxy ->
                if (!isMainFrame) return@addWebMessageListener
                val data = message.data ?: return@addWebMessageListener
                val msg = try { JSONObject(data) } catch (_: Exception) { return@addWebMessageListener }
                proxy = replyProxy
                pageReady = true
                onPageMessage(app, msg)
                tellProgram()
                Schedules.tell()
            }
        }
        web = w
        wrapper = wrap
        loadFailed = false
        pageReady = false
        return w
    }

    /**
     * To the page. After about a minute out of sight Chromium freezes a page:
     * its timers and its messages both wait until it is seen again (Galaxy A16,
     * screen off). A script put in from here still runs, so while a program
     * runs out of sight its messages, and the answers to its steps, go that way.
     */
    fun post(msg: JSONObject) {
        val w = web
        if ((ProgramService.running || ScreenHands.working || Schedules.calling) && !VoiceHub.appForeground && pageReady && w != null) {
            w.evaluateJavascript("window.$BRIDGE?.onmessage?.({data: ${JSONObject.quote(msg.toString())}})", null)
        } else proxy?.postMessage(msg.toString())
    }

    private fun reply(type: String, vararg fields: Pair<String, Any?>) {
        val msg = JSONObject().put("type", type)
        for ((k, v) in fields) msg.put(k, v)
        post(msg)
    }

    fun notice(text: String, error: Boolean = false) = reply("notice", "text" to text, "error" to error)

    /** Said by the phone itself, for when there may be no page to say it. */
    fun say(text: String) {
        val t = tts ?: PhoneTts(VoiceHub.appContext ?: return).also { tts = it }
        t.speak("app", text, 1.0, 1.0)
    }

    /** The page has spoken and can be told things. */
    val ready get() = pageReady && proxy != null

    /** Loads the page if there is none: something is due. */
    fun needPage(ctx: Context) {
        val w = web
        if (w == null) createUnseen(ctx) else if (loadFailed) w.loadUrl(BuildConfig.START_URL)
        place()
    }

    /** Hand the wake to the page, loading it first if there isn't one. */
    fun deliverWake(ctx: Context) {
        val w = web
        when {
            w == null -> { createUnseen(ctx); place() }
            loadFailed -> w.loadUrl(BuildConfig.START_URL)
            proxy != null -> reply("wake")
            // else: still loading — its "hello" collects the wake.
        }
    }

    private fun createUnseen(ctx: Context) {
        // Never been in a window: give it a phone's size to lay out in.
        val dm = ctx.resources.displayMetrics
        create(ctx).apply {
            measure(
                View.MeasureSpec.makeMeasureSpec(dm.widthPixels, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(dm.heightPixels, View.MeasureSpec.EXACTLY),
            )
            layout(0, 0, dm.widthPixels, dm.heightPixels)
            loadUrl(BuildConfig.START_URL)
        }
    }

    fun signIn(session: JSONObject) { if (proxy != null) post(session) else pendingSession = session }

    /** A program's icon was tapped: told to the page once, when it can hear it. */
    fun runProgram(id: String) {
        pendingProgram = id
        if (loadFailed) web?.loadUrl(BuildConfig.START_URL) else tellProgram()
    }

    private fun tellProgram() {
        if (!pageReady || proxy == null) return // its first message collects it
        val id = pendingProgram ?: return
        pendingProgram = null
        reply("program-run", "program" to id)
    }

    private fun withMic(ctx: Context, granted: () -> Unit, denied: () -> Unit) {
        val a = activity
        when {
            VoiceHub.hasMicPermission(ctx) -> granted()
            a != null -> a.askForMic(granted, denied)
            else -> denied()
        }
    }

    /** Contacts are asked for the first time a person is named, never before. */
    fun askForContacts(granted: () -> Unit, denied: () -> Unit) {
        val a = activity
        if (a != null && VoiceHub.appForeground) a.askForContacts(granted, denied) else denied()
    }

    private fun onPageMessage(ctx: Context, msg: JSONObject) {
        when (msg.optString("type")) {
            "hello" -> {
                // A fresh page load: nothing it had open survives.
                VoiceHub.pageReset()
                MusicDuck.release(ctx) // a reloaded page is not speaking
                tts?.stop()
                VoiceHub.sync(ctx)
                val known = VoiceHub.wakeKnown(ctx) // null fields are left out
                reply(
                    "info", "version" to BuildConfig.VERSION_NAME, "wake" to true, "wakeBackground" to true,
                    "wakeOn" to VoiceHub.wakeEnabled.takeIf { known },
                    "wakeBackgroundOn" to VoiceHub.wakeBackground.takeIf { known },
                    "assistant" to AssistantService.active,
                    "phone" to JSONArray(PhoneActions.ACTIONS), "recognition" to "moonshine-tiny",
                    "programs" to FULL, "updates" to FULL, "store" to !FULL,
                    // This app says "barge" when someone talks over the reply.
                    "barge" to true,
                    // It can tell whose voice it heard, and hear an earbud tap.
                    "voices" to true, "voiceprint" to VoicePrint.on(ctx), "earbud" to true,
                    "screen" to JSONObject().put("on", ScreenHands.instance != null).takeIf { FULL },
                )
                Schedules.tell(again = true)
                pendingSession?.let { post(it) }
                pendingSession = null
                if (VoiceHub.wakePending) reply("wake")
            }
            "wake-enable" -> {
                val background = msg.optBoolean("background")
                if (!msg.optBoolean("enabled")) { VoiceHub.setWake(ctx, false, background); return }
                withMic(ctx, {
                    VoiceHub.setWake(ctx, true, background)
                    // Asked once, on the tap that turns it on — not on page loads.
                    if (background && msg.optBoolean("ask")) activity?.askToRunFreely()
                }, { notice("The wake phrase needs microphone access.", error = true) })
            }
            "assistant-settings" -> activity?.openAssistantSettings()
            "handsfree-start" -> withMic(ctx, { VoiceHub.sessionStarted(ctx) }, {})
            "handsfree-stop" -> { VoiceHub.handsFree = false; MusicDuck.release(ctx); VoiceHub.sync(ctx) }
            "handsfree-state" -> {
                VoiceHub.handsFreeState = msg.optString("state")
                // Other apps' music dips while the voice speaks (MusicDuck.kt).
                MusicDuck.follow(ctx, VoiceHub.handsFree, VoiceHub.handsFreeState)
                HandsFreeService.instance?.refreshNotification()
            }
            "listen" -> {
                val id = msg.optString("id")
                val continuous = msg.optBoolean("continuous")
                withMic(ctx, {
                    VoiceHub.openListen = id
                    VoiceHub.commands.add(VoiceHub.Command.Listen(id, continuous))
                    VoiceHub.sync(ctx)
                }, {
                    reply("listen-error", "id" to id, "error" to "not-allowed")
                    reply("listen-end", "id" to id)
                })
            }
            // "Only answer my voice" (VoicePrint.kt). Everything stays on the phone.
            "voice-learn" -> when (msg.optString("step")) {
                "start" -> VoicePrint.learn()
                "keep" -> {
                    val why = VoicePrint.keep(ctx)
                    reply("voiceprint", "on" to VoicePrint.on(ctx), "why" to (why ?: ""))
                }
                else -> VoicePrint.stopLearning()
            }
            "voice-me" -> VoicePrint.thatWasMe(ctx)
            "voice-forget" -> { VoicePrint.forget(ctx); reply("voiceprint", "on" to false, "why" to "") }
            "earbud" -> EarbudTap.want(ctx, msg.optBoolean("on"))
            "listen-stop" -> VoiceHub.commands.add(VoiceHub.Command.StopListen(msg.optString("id"), msg.optBoolean("flush")))
            "tts-speak" -> tts?.speak(msg.optString("id"), msg.optString("text"), msg.optDouble("rate", 1.0), msg.optDouble("pitch", 1.0))
            "tts-stop" -> tts?.stop()
            "signin-google" -> activity?.openInTab(Uri.parse(BuildConfig.START_URL + "native-signin.html?start=1" + if (FULL) "" else "&app=store"))
            "phone" -> PhoneActions.run(ctx, msg) { answer -> post(answer.put("type", "phone-result").put("id", msg.optString("id"))) }
            "program-state" -> ProgramService.set(ctx, msg.optBoolean("running"), msg.optString("name"))
            "schedule-got" -> Schedules.got(ctx, msg.optString("id"))
            "update-check" -> Updater.check(ctx, tell = true)
            "save-file" -> Downloads.save(ctx, msg.optString("name", "download"), msg.optString("mime"), msg.optString("data"))
        }
    }

    private class SiteClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (isSite(uri)) return false
            val a = activity ?: return true // nobody is looking: go nowhere
            if (uri.scheme == "http" || uri.scheme == "https") a.openInTab(uri) else a.openExternal(uri)
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            loadFailed = false
            pageReady = false
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            Log.w(TAG, "page failed to load: ${error.description}")
            loadFailed = true
            proxy = null
            ProgramService.end() // the page that ran it is gone
        }

        /**
         * Android killed the page's renderer to free memory, or it crashed.
         * Unhandled, that takes the whole app down, the wake phrase with it.
         * Instead: drop the dead view. A window gets a fresh page now (the
         * site brings back the open tab, src/lib/tabMemory.ts); with no window
         * the next wake loads one.
         */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
            if (view !== web) return true
            val ctx = VoiceHub.appContext!!
            val talking = VoiceHub.handsFree
            web = null
            proxy = null
            VoiceHub.pageReset()
            tts?.stop()
            val a = activity
            if (a != null) { a.dropFilePicker(); attach(a, null) }
            if (VoiceHub.wakePending && a == null) deliverWake(ctx)
            VoiceHub.sync(ctx)
            if (talking) say("Hands-free stopped because the phone ran low on memory. Say the phrase to start again.")
            return true
        }
    }
}
