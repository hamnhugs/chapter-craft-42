package io.github.hamnhugs.twa

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.webkit.PermissionRequest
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
import org.json.JSONObject

/**
 * The window onto the page. The page itself (the WebView, its bridge to the
 * app, and the phone's voice) belongs to [WebHost] and outlives this activity,
 * so hands-free and the wake phrase work with the app closed.
 *
 * What stays here needs a window: permissions, the file picker, full-screen
 * video, and links. Off-site links open in a Chrome Custom Tab, so the app
 * never browses the web with the bridge attached. Google sign-in goes there
 * too (Google blocks WebView sign-in) and comes back via bookworm://signin.
 */
class MainActivity : Activity() {
    companion object {
        private const val REQ_MIC = 10
        private const val REQ_CAPTURE = 11
        private const val REQ_FILES = 12
        private const val REQ_CONTACTS = 13
    }

    lateinit var root: FrameLayout
        private set
    val chrome: WebChromeClient = PageChrome()
    private var micWaiters = mutableListOf<Pair<() -> Unit, () -> Unit>>()
    private var captureRequest: PermissionRequest? = null
    private var filesCallback: ValueCallback<Array<Uri>>? = null
    private var fullscreenView: View? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        VoiceHub.init(this)

        // Android 15 draws apps edge to edge; pad the page clear of the system
        // bars and the keyboard (the site's own resize logic sees a normal
        // shrinking viewport, as in Chrome).
        WindowCompat.setDecorFitsSystemWindows(window, false)
        root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#0F172A")) }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout(),
            )
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }

        setContentView(root)
        // Only after setContentView: before it the window has no decor view, and
        // asking for its insets controller crashes the launch (seen on Android 16).
        WindowCompat.getInsetsController(window, root).isAppearanceLightStatusBars = false
        // A window Android rebuilds still carries its old intent: a program
        // tapped long ago must not run again.
        if (savedInstanceState == null) { runTappedProgram(intent); updateTapped(intent) }
        handleIntent(intent)
        WebHost.attach(this, savedInstanceState)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        WebHost.save(outState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        runTappedProgram(intent)
        updateTapped(intent)
        handleIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        VoiceHub.appForeground = true
        VoiceHub.sync(this)
        WebHost.tellFront()
        ScreenHands.frontChanged()
        Schedules.look(this)
        ProgramService.start(this) // if Android refused it from the background
        Updater.appOpened(this)
    }

    override fun onStop() {
        // The page is not paused here: with a conversation on it keeps running
        // with the screen off (WebHost.place decides).
        VoiceHub.appForeground = false
        WebHost.tellFront()
        VoiceHub.sync(this)
        ScreenHands.frontChanged()
        super.onStop()
    }

    override fun onDestroy() {
        Updater.appClosed(this)
        WebHost.detach(this)
        VoiceHub.sync(this)
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            fullscreenView != null -> chrome.onHideCustomView()
            WebHost.canGoBack() -> WebHost.goBack()
            // Finishing would tear down the page mid-conversation, or mid-program.
            VoiceHub.handsFree || ProgramService.running || ScreenHands.working -> moveTaskToBack(true)
            else -> @Suppress("DEPRECATION") super.onBackPressed()
        }
    }

    /** A program's icon on the home screen was tapped. */
    private fun runTappedProgram(intent: Intent?) {
        WebHost.runProgram(ProgramIcon.programIn(intent ?: return) ?: return)
    }

    /** The "BookWorm update" notification was tapped. */
    private fun updateTapped(intent: Intent?) {
        if (intent?.action == Updater.ACTION_UPDATE) Updater.update(this)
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
        WebHost.signIn(msg)
    }

    // ── Permissions ────────────────────────────────────────────────────────

    fun askForMic(granted: () -> Unit, denied: () -> Unit) {
        micWaiters.add(granted to denied)
        if (micWaiters.size > 1) return // a request is already showing
        val perms = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) perms.add(Manifest.permission.POST_NOTIFICATIONS)
        requestPermissions(perms.toTypedArray(), REQ_MIC)
    }

    private var contactWaiters = mutableListOf<Pair<() -> Unit, () -> Unit>>()

    fun askForContacts(granted: () -> Unit, denied: () -> Unit) {
        contactWaiters.add(granted to denied)
        if (contactWaiters.size > 1) return
        requestPermissions(arrayOf(Manifest.permission.READ_CONTACTS), REQ_CONTACTS)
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
            REQ_CONTACTS -> {
                val ok = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
                val waiters = contactWaiters
                contactWaiters = mutableListOf()
                for ((g, d) in waiters) if (ok) g() else d()
            }
            REQ_CAPTURE -> {
                val req = captureRequest ?: return
                captureRequest = null
                grantCapture(req)
            }
        }
    }

    /**
     * Some phones stop apps that run for hours in the background, foreground
     * service or not. Android's own dialog asks to leave this one alone.
     */
    fun askToRunFreely() {
        if (!WebHost.FULL) return // the Play Store version may not ask
        if (getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)) return
        try {
            @SuppressLint("BatteryLife") // an all-day wake phrase is what the exemption is for
            val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
            startActivity(ask)
        } catch (_: ActivityNotFoundException) { /* no such screen on this phone */ }
    }

    /** Android has no dialog for "be my assistant": only its settings screen. */
    fun openAssistantSettings() {
        for (action in listOf(Settings.ACTION_VOICE_INPUT_SETTINGS, Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) {
            try { startActivity(Intent(action)); return } catch (_: ActivityNotFoundException) { /* next */ }
        }
        WebHost.notice("Open Android Settings → Apps → Default apps → Digital assistant app.")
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

    fun openInTab(uri: Uri) {
        try {
            CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, uri)
        } catch (_: ActivityNotFoundException) {
            openExternal(uri)
        }
    }

    fun openExternal(uri: Uri) {
        try {
            val intent = if (uri.scheme == "intent") Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
                component = null
                selector = null
            } else Intent(Intent.ACTION_VIEW, uri)
            startActivity(intent)
        } catch (_: Exception) { /* nothing can open it */ }
    }

    /** The page behind an open file picker died: don't leave it hanging. */
    fun dropFilePicker() {
        filesCallback?.onReceiveValue(null)
        filesCallback = null
    }

    private inner class PageChrome : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) {
            if (!WebHost.isSite(request.origin)) { request.deny(); return }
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
                    if (WebHost.isSite(uri)) WebHost.load(uri.toString()) else if (uri.scheme == "http" || uri.scheme == "https") openInTab(uri) else openExternal(uri)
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
}
