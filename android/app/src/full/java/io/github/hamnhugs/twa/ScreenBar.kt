package io.github.hamnhugs.twa

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * What a person sees while Bookworm works in another app: one line saying what
 * it is doing, and a Stop big enough for a glove.
 *
 * It also keeps the page awake. Chromium freezes a page that is out of sight
 * for a minute, and nothing the page is waiting for (a model's answer) would
 * come. So the page is drawn here too, whole, in a corner a few pixels wide:
 * its window is visible, so it is.
 *
 * Main thread only.
 */
@SuppressLint("ClickableViewAccessibility", "ViewConstructor")
class ScreenBar(private val s: AccessibilityService, private val onStop: () -> Unit) {
    private val wm = s.getSystemService(WindowManager::class.java)
    private val dm = s.resources.displayMetrics
    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), dm).toInt()

    private val says = TextView(s).apply {
        setTextColor(Color.WHITE); textSize = 15f; maxLines = 2; ellipsize = TextUtils.TruncateAt.END
        setPadding(dp(10), 0, dp(12), 0)
    }
    private val page = FrameLayout(s).apply { clipChildren = true }
    private val row = LinearLayout(s).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(8), dp(6), dp(6), dp(6))
        background = GradientDrawable().apply { setColor(Color.parseColor("#F01B1430")); cornerRadius = dp(30).toFloat(); setStroke(dp(1), Color.parseColor("#66FFFFFF")) }
        addView(page, LinearLayout.LayoutParams(dp(3), dp(3)))
        addView(says, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        addView(TextView(s).apply {
            text = "STOP"; contentDescription = "Stop Bookworm"; gravity = Gravity.CENTER
            setTextColor(Color.WHITE); textSize = 18f; typeface = android.graphics.Typeface.DEFAULT_BOLD
            background = GradientDrawable().apply { setColor(Color.parseColor("#D32F2F")); cornerRadius = dp(26).toFloat() }
            setOnClickListener { onStop() }
        }, LinearLayout.LayoutParams(dp(104), dp(56)))
    }
    private val lp = WindowManager.LayoutParams(
        dm.widthPixels - dp(24), ViewGroup.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        // Not focusable: the keyboard and the cursor stay with the app beneath.
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
        PixelFormat.TRANSLUCENT,
    ).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = dp(34); title = "Bookworm" }

    var shown = false
        private set

    fun show() {
        if (shown) return
        try { wm.addView(row, lp); shown = true } catch (e: Exception) { android.util.Log.w("ScreenBar", "no bar", e) }
    }

    fun hide() {
        if (!shown) return
        shown = false
        page.removeAllViews()
        try { wm.removeViewImmediate(row) } catch (_: Exception) {}
    }

    fun line(text: String) { says.text = text }

    /** The page at its real size, so nothing in it is laid out again; only the
     *  corner that fits is drawn. */
    fun hold(w: WebView) {
        if (w.parent === page) return
        (w.parent as? ViewGroup)?.removeView(w)
        page.addView(w, FrameLayout.LayoutParams(dm.widthPixels, dm.heightPixels - dp(60)))
    }

    /** A touch meant for the app beneath must not press the bar. */
    fun letThrough(on: Boolean) {
        if (!shown) return
        val flag = WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        lp.flags = if (on) lp.flags or flag else lp.flags and flag.inv()
        try { wm.updateViewLayout(row, lp) } catch (_: Exception) {}
    }

    fun covers(x: Int, y: Int): Boolean {
        if (!shown) return false
        val at = IntArray(2).also(row::getLocationOnScreen)
        return Rect(at[0], at[1], at[0] + row.width, at[1] + row.height).contains(x, y)
    }

    /** Out of a picture of the screen. The window stays, so the page does too. */
    fun unseen(on: Boolean) { row.alpha = if (on) 0f else 1f }
}
