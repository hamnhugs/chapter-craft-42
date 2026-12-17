package io.github.hamnhugs.twa

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File

/**
 * BookWorm Studio in a WebView, plus the voice service the web can't have.
 *
 * Replaces the old Trusted Web Activity: a TWA *is* Chrome, and Chrome on a
 * phone aborts speech recognition and silences the mic once the screen turns
 * off. Here the page runs in the app's own WebView and talks to the app over
 * a message port (`window.BookwormNative`, see src/lib/nativeShell.ts) that is
 * injected ONLY into the site's own origins.
 *
 * Off-site links open in a Chrome Custom Tab, so the app never browses the
 * web with the bridge attached. Google sign-in goes there too (Google blocks
 * WebView sign-in) and comes back through bookworm://signin.
 */
class MainActivity : Activity() {
    companion object {
        private const val REQ_MIC = 10
        private const val REQ_CAPTURE = 11
        private const val REQ_FILES = 12
        private const val BRIDGE = "BookwormNative"
        private val SITE_ORIGINS = setOf("https://bookwormstudio.com", "https://www.bookwormstudio.com")
        private val SITE_HOSTS = setOf("bookwormstudio.com", "www.bookwormstudio.com")
    }

    private lateinit var web: WebView
    private var webGone = false
    private lateinit var tts: PhoneTts
    private var proxy: JavaScriptReplyProxy? = null
    private var pendingSession: JSONObject? = null
    private var micWaiters = mutableListOf<Pair<() -> Unit, () -> Unit>>()
    private var captureRequest: PermissionRequest? = null
    private var filesCallback: ValueCallback<Array<Uri>>? = null
    private var fullscreenView: View? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        VoiceHub.appContext = applicationContext
        tts = PhoneTts(this)

        // Android 15 draws apps edge to edge; pad the page clear of the system
        // bars and the keyboard (the site's own resize logic sees a normal
        // shrinking viewport, as in Chrome).
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#0F172A")) }
        WindowCompat.getInsetsController(window, root).isAppearanceLightStatusBars = false
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout(),
            )
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }

        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // replies speak on their own
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(true) // window.open → captured below, sent to a Custom Tab
            javaScriptCanOpenWindowsAutomatically = true
        }
        // Keep the page's renderer at full priority with the screen off — it
        // runs the conversation (model calls, reply audio) during hands-free.
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        web.webViewClient = SiteClient()
        web.webChromeClient = PageChrome()

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, BRIDGE, SITE_ORIGINS) { _, message, _, isMainFrame, replyProxy ->
                if (!isMainFrame) return@addWebMessageListener
                val data = message.data ?: return@addWebMessageListener
                val msg = try { JSONObject(data) } catch (_: Exception) { return@addWebMessageListener }
                proxy = replyProxy
                onPageMessage(msg)
            }
        }
        VoiceHub.sink = { msg -> proxy?.postMessage(msg.toString()) }

        handleIntent(intent)
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(BuildConfig.START_URL)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        // A view whose renderer is gone has nothing worth saving; the fresh
        // one loads the start page.
        if (!webGone) web.saveState(outState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        VoiceHub.appForeground = true
        VoiceHub.sync(this)
    }

    override fun onStop() {
        // Deliberately NOT web.onPause()/pauseTimers(): during hands-free the
        // page must keep running with the screen off. Without a session the
        // microphone service stops and Android parks the app as usual.
        VoiceHub.appForeground = false
        VoiceHub.sync(this)
        super.onStop()
    }

    override fun onDestroy() {
        if (isFinishing) {
            VoiceHub.sink = null
            VoiceHub.pageReset()
            VoiceHub.wakeEnabled = false
            HandsFreeService.instance?.stopSelf()
        }
        tts.shutdown()
        if (!webGone) web.destroy()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            fullscreenView != null -> (web.webChromeClient as PageChrome).onHideCustomView()
            web.canGoBack() -> web.goBack()
            // Finishing would tear down the page mid-conversation.
            VoiceHub.handsFree -> moveTaskToBack(true)
            else -> @Suppress("DEPRECATION") super.onBackPressed()
        }
    }

    // ── Page messages ──────────────────────────────────────────────────────

    private fun reply(type: String, vararg fields: Pair<String, Any?>) {
        val msg = JSONObject().put("type", type)
        for ((k, v) in fields) msg.put(k, v)
        proxy?.postMessage(msg.toString())
    }

    private fun onPageMessage(msg: JSONObject) {
        when (msg.optString("type")) {
            "hello" -> {
                // A fresh page load: nothing it had open survives.
                VoiceHub.pageReset()
                tts.stop()
                VoiceHub.sync(this)
                reply("info", "version" to BuildConfig.VERSION_NAME, "wake" to true, "recognition" to "moonshine-tiny")
                pendingSession?.let { proxy?.postMessage(it.toString()) }
                pendingSession = null
            }
            "wake-enable" -> {
                val on = msg.optBoolean("enabled")
                if (!on) { VoiceHub.wakeEnabled = false; VoiceHub.sync(this); return }
                withMic({ VoiceHub.wakeEnabled = true; VoiceHub.sync(this) }, {
                    reply("notice", "text" to "The wake phrase needs microphone access.", "error" to true)
                })
            }
            "handsfree-start" -> withMic({ VoiceHub.handsFree = true; VoiceHub.sync(this) }, {})
            "handsfree-stop" -> { VoiceHub.handsFree = false; VoiceHub.sync(this) }
            "handsfree-state" -> {
                VoiceHub.handsFreeState = msg.optString("state")
                HandsFreeService.instance?.refreshNotification()
            }
            "listen" -> {
                val id = msg.optString("id")
                val continuous = msg.optBoolean("continuous")
                withMic({
                    VoiceHub.openListen = id
                    VoiceHub.commands.add(VoiceHub.Command.Listen(id, continuous))
                    VoiceHub.sync(this)
                }, {
                    reply("listen-error", "id" to id, "error" to "not-allowed")
                    reply("listen-end", "id" to id)
                })
            }
            "listen-stop" -> VoiceHub.commands.add(VoiceHub.Command.StopListen(msg.optString("id"), msg.optBoolean("flush")))
            "tts-speak" -> tts.speak(msg.optString("id"), msg.optString("text"), msg.optDouble("rate", 1.0), msg.optDouble("pitch", 1.0))
            "tts-stop" -> tts.stop()
            "signin-google" -> openInTab(Uri.parse(BuildConfig.START_URL + "native-signin.html?start=1"))
            "save-file" -> saveDownload(msg.optString("name", "download"), msg.optString("mime"), msg.optString("data"))
        }
    }

    /** Google sign-in hand-off: bookworm://signin with the new session's tokens. */
    private fun handleIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "bookworm" || data.host != "signin") return
        val access = intent.getStringExtra("access_token")
        val refresh = intent.getStringExtra("refresh_token")
        intent.data = null
        if (access.isNullOrEmpty() || refresh.isNullOrEmpty()) return
        val msg = JSONObject().put("type", "session").put("access_token", access).put("refresh_token", refresh)
        if (proxy != null) proxy!!.postMessage(msg.toString()) else pendingSession = msg
    }

    // ── Permissions ────────────────────────────────────────────────────────

    private fun withMic(granted: () -> Unit, denied: () -> Unit) {
        if (VoiceHub.hasMicPermission(this)) { granted(); return }
        micWaiters.add(granted to denied)
        if (micWaiters.size > 1) return // a request is already showing
        val perms = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) perms.add(Manifest.permission.POST_NOTIFICATIONS)
        requestPermissions(perms.toTypedArray(), REQ_MIC)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        when (requestCode) {
            REQ_MIC -> {
                val ok = VoiceHub.hasMicPermission(this)
                val waiters = micWaiters
                micWaiters = mutableListOf()
                for ((g, d) in waiters) if (ok) g() else d()
            }
            REQ_CAPTURE -> {
                val req = captureRequest ?: return
                captureRequest = null
                grantCapture(req)
            }
        }
    }

    /** getUserMedia from the site (paper-book camera, barge-in off here). */
    private fun grantCapture(req: PermissionRequest) {
        val allowed = req.resources.filter {
            when (it) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> VoiceHub.hasMicPermission(this)
                PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                    ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                else -> false
            }
        }
        if (allowed.isEmpty()) req.deny() else req.grant(allowed.toTypedArray())
    }

    // ── Navigation ─────────────────────────────────────────────────────────

    private fun isSite(uri: Uri) = uri.scheme == "https" && uri.host in SITE_HOSTS

    private fun openInTab(uri: Uri) {
        try {
            CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, uri)
        } catch (_: ActivityNotFoundException) {
            openExternal(uri)
        }
    }

    private fun openExternal(uri: Uri) {
        try {
            val intent = if (uri.scheme == "intent") Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
                component = null
                selector = null
            } else Intent(Intent.ACTION_VIEW, uri)
            startActivity(intent)
        } catch (_: Exception) { /* nothing can open it */ }
    }

    private inner class SiteClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (isSite(uri)) return false
            if (uri.scheme == "http" || uri.scheme == "https") openInTab(uri) else openExternal(uri)
            return true
        }

        /**
         * Android killed the page's renderer to free memory (likeliest while
         * the file picker or camera is in front with a big book open), or it
         * crashed. Unhandled, that takes the whole app down. Instead: drop the
         * dead view, answer any open file picker so it is not left hanging,
         * and start the page fresh; the site brings back the tab the person
         * was on (src/lib/tabMemory.ts).
         */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view !== web) { (view.parent as? ViewGroup)?.removeView(view); view.destroy(); return true }
            webGone = true
            filesCallback?.onReceiveValue(null)
            filesCallback = null
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
            recreate()
            return true
        }
    }

    private inner class PageChrome : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) {
            if (!isSite(request.origin)) { request.deny(); return }
            val need = mutableListOf<String>()
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in request.resources && !VoiceHub.hasMicPermission(this@MainActivity)) {
                need.add(Manifest.permission.RECORD_AUDIO)
            }
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in request.resources &&
                ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
            ) {
                need.add(Manifest.permission.CAMERA)
            }
            if (need.isEmpty()) { grantCapture(request); return }
            captureRequest?.deny()
            captureRequest = request
            requestPermissions(need.toTypedArray(), REQ_CAPTURE)
        }

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            filesCallback?.onReceiveValue(null)
            filesCallback = callback
            val intent = params.createIntent().apply {
                if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
            return try {
                startActivityForResult(intent, REQ_FILES)
                true
            } catch (_: ActivityNotFoundException) {
                filesCallback = null
                false
            }
        }

        /** window.open / target=_blank: read the URL off a throwaway view. */
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            val probe = WebView(this@MainActivity)
            probe.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    if (isSite(uri)) web.loadUrl(uri.toString()) else if (uri.scheme == "http" || uri.scheme == "https") openInTab(uri) else openExternal(uri)
                    v.destroy()
                    return true
                }
            }
            (resultMsg.obj as WebView.WebViewTransport).webView = probe
            resultMsg.sendToTarget()
            return true
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            fullscreenView = view
            (window.decorView as FrameLayout).addView(view, FrameLayout.LayoutParams(-1, -1))
        }

        override fun onHideCustomView() {
            fullscreenView?.let { (window.decorView as FrameLayout).removeView(it) }
            fullscreenView = null
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_FILES) return
        val cb = filesCallback ?: return
        filesCallback = null
        if (resultCode != RESULT_OK || data == null) { cb.onReceiveValue(null); return }
        val clip = data.clipData
        val uris = if (clip != null) Array(clip.itemCount) { clip.getItemAt(it).uri } else data.data?.let { arrayOf(it) }
        cb.onReceiveValue(uris)
    }

    // ── Downloads (blob: links the page saves; see nativeShell.ts) ─────────

    private fun saveDownload(name: String, mime: String, base64: String) {
        val safeName = name.replace(Regex("[\\\\/:*?\"<>|]"), "_").ifBlank { "download" }
        try {
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            if (Build.VERSION.SDK_INT >= 29) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, mime.ifBlank { "application/octet-stream" })
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("no Downloads folder")
                contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
            } else {
                val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir
                File(dir, safeName).writeBytes(bytes)
            }
            reply("notice", "text" to "Saved to Downloads: $safeName")
        } catch (e: Exception) {
            reply("notice", "text" to "Couldn't save $safeName: ${e.message}", "error" to true)
        }
    }
}
