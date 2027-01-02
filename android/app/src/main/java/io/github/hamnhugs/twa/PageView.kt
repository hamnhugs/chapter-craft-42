package io.github.hamnhugs.twa

import android.annotation.SuppressLint
import android.content.Context
import android.view.View
import android.webkit.WebView

/**
 * The page's view, able to stay "seen" while its window is hidden.
 *
 * Chromium freezes a page (timers, network answers, messages) after one minute
 * out of sight without sound: blink's kStopInBackground, on for Android phones.
 * A conversation has such minutes: the model thinks, or the person does.
 * Whether the page is seen is decided by one call from Android, the window's
 * visibility (Chromium, BrowserViewRenderer::IsClientVisible), so while
 * [keepSeen] is on that call says "visible". Nothing is drawn meanwhile.
 *
 * The page itself is told the truth in a "front" message (src/lib/nativeShell.ts).
 */
@SuppressLint("ViewConstructor")
class PageView(context: Context) : WebView(context) {
    var keepSeen = false
        set(on) {
            if (field == on) return
            field = on
            if (isAttachedToWindow) onWindowVisibilityChanged(windowVisibility)
        }

    override fun onWindowVisibilityChanged(visibility: Int) =
        super.onWindowVisibilityChanged(if (keepSeen) View.VISIBLE else visibility)
}
