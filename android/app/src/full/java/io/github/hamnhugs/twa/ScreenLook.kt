package io.github.hamnhugs.twa

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.os.Build
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import org.json.JSONArray
import org.json.JSONObject

/**
 * One reading of the screen: what a person could see and press, as a short
 * numbered list. Reading asks the other app for every node, so this runs on
 * the hands' own thread, never on the main one.
 */
class ScreenLook(
    val stamp: Int, val pkg: String, val app: String, val w: Int, val h: Int,
    val keyboard: Boolean, val els: List<El>,
) {
    class El(
        val node: AccessibilityNodeInfo, val kind: String, val text: String, val desc: String,
        val id: String, val cls: String, val state: List<String>, val box: Rect,
    ) {
        val password get() = "password" in state
        /** Same thing, wherever it has moved to. */
        fun sameAs(o: El) = kind == o.kind && id == o.id && text == o.text && desc == o.desc
    }

    /** What is on the screen, for telling whether anything happened. */
    val print: String by lazy { pkg + keyboard + els.joinToString("|") { "${it.kind}${it.text}${it.desc}${it.state}${it.box.top / 8}" } }

    fun json(changed: Boolean): JSONObject {
        val list = JSONArray()
        els.forEachIndexed { i, e ->
            val o = JSONObject().put("i", i).put("k", e.kind)
            if (e.text.isNotEmpty()) o.put("t", e.text)
            if (e.desc.isNotEmpty() && e.desc != e.text) o.put("d", e.desc)
            if (e.id.isNotEmpty()) o.put("id", e.id)
            if (e.state.isNotEmpty()) o.put("s", JSONArray(e.state))
            o.put("b", JSONArray(listOf(e.box.left * 1000 / w, e.box.top * 1000 / h, e.box.width() * 1000 / w, e.box.height() * 1000 / h)))
            list.put(o)
        }
        return JSONObject().put("stamp", stamp).put("app", app).put("pkg", pkg).put("w", w).put("h", h)
            .put("keyboard", keyboard).put("changed", changed).put("els", list)
    }

    companion object {
        private const val MAX_ELS = 120
        private const val MAX_NODES = 2500
        private const val MAX_DEPTH = 60
        private const val MAX_WORDS = 160

        /** The windows a person is dealing with: the one in use and, unless it
         *  is a dialog standing in front of the rest, what lies around it. */
        fun windows(s: AccessibilityService, screen: Rect): List<AccessibilityWindowInfo> {
            val all = s.windows.filter {
                it.type == AccessibilityWindowInfo.TYPE_APPLICATION || (it.type == AccessibilityWindowInfo.TYPE_SYSTEM && it.isActive)
            }.filter { !it.isInPictureInPictureMode }.sortedByDescending { it.layer }
            val front = all.firstOrNull { it.isActive } ?: all.firstOrNull() ?: return emptyList()
            val r = Rect().also(front::getBoundsInScreen)
            val whole = r.width() >= screen.width() * 0.9 && r.height() >= screen.height() * 0.8
            return if (whole) all.filter { it === front || it.layer > front.layer } else listOf(front)
        }

        fun read(s: AccessibilityService, stamp: Int, screen: Rect, name: (String) -> String): ScreenLook? {
            val wins = windows(s, screen)
            val roots = wins.mapNotNull { it.root }.ifEmpty { listOfNotNull(s.rootInActiveWindow) }
            if (roots.isEmpty()) return null
            val pkg = (wins.firstOrNull { it.isActive }?.root ?: roots.last()).packageName?.toString() ?: ""
            val keyboard = s.windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }
                ?.let { Rect().also(it::getBoundsInScreen) }?.takeIf { it.height() > screen.height() / 8 }
            val view = Rect(screen).apply { if (keyboard != null) bottom = minOf(bottom, keyboard.top) }
            val out = ArrayList<El>()
            val seen = intArrayOf(0)
            for (r in roots) walk(r, view, out, seen, 0)
            // Where the eye reads: by rows, then left to right.
            // The same words in the same place twice are one thing to a person.
            val once = out.filter { it.text.isEmpty() && it.desc.isEmpty() } +
                out.filter { it.text.isNotEmpty() || it.desc.isNotEmpty() }.distinctBy { listOf(it.box, it.text, it.desc, it.kind) }
            val sorted = once.sortedWith(compareBy({ it.box.top / 24 }, { it.box.left })).let { l ->
                if (l.size <= MAX_ELS) l else {
                    val keep = l.filter { it.kind != "text" }.take(MAX_ELS).toHashSet()
                    l.filter { it in keep || (it.kind == "text" && keep.size < MAX_ELS && keep.add(it)) }
                }
            }
            return ScreenLook(stamp, pkg, name(pkg), screen.width(), screen.height(), keyboard != null, sorted)
        }

        private fun words(c: CharSequence?): String = c?.toString()?.replace(Regex("[\\s\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+"), " ")?.trim()?.take(MAX_WORDS) ?: ""

        private fun acts(n: AccessibilityNodeInfo) = n.isClickable || n.isLongClickable || n.isEditable || n.isCheckable

        private fun walk(n: AccessibilityNodeInfo, view: Rect, out: MutableList<El>, seen: IntArray, depth: Int) {
            if (depth > MAX_DEPTH || ++seen[0] > MAX_NODES || !n.isVisibleToUser) return
            val box = Rect().also(n::getBoundsInScreen)
            val shown = box.intersect(view) && box.width() > 3 && box.height() > 3
            val act = acts(n)
            if (shown && (act || n.isScrollable || words(n.text).isNotEmpty() || words(n.contentDescription).isNotEmpty())) {
                val inside = ArrayList<String>()
                if (act && !n.isEditable) for (i in 0 until n.childCount) n.getChild(i)?.let { gather(it, inside, depth + 1) }
                element(n, box, act, inside, view)?.let(out::add)
            }
            for (i in 0 until n.childCount) {
                val c = n.getChild(i) ?: continue
                walkInside(c, view, out, seen, depth + 1, act && !n.isEditable)
            }
        }

        /** Words inside something pressable belong to it; only things that can
         *  be pressed themselves are listed again. */
        private fun walkInside(n: AccessibilityNodeInfo, view: Rect, out: MutableList<El>, seen: IntArray, depth: Int, owned: Boolean) {
            if (!owned || acts(n) || n.isScrollable) { walk(n, view, out, seen, depth); return }
            if (depth > MAX_DEPTH || ++seen[0] > MAX_NODES || !n.isVisibleToUser) return
            for (i in 0 until n.childCount) n.getChild(i)?.let { walkInside(it, view, out, seen, depth + 1, true) }
        }

        private fun gather(n: AccessibilityNodeInfo, into: MutableList<String>, depth: Int) {
            if (depth > MAX_DEPTH || into.size >= 8 || !n.isVisibleToUser || acts(n) || n.isPassword) return
            val t = words(n.text).ifEmpty { words(n.contentDescription) }
            if (t.isNotEmpty() && t !in into) into += t
            for (i in 0 until n.childCount) n.getChild(i)?.let { gather(it, into, depth + 1) }
        }

        private fun element(n: AccessibilityNodeInfo, box: Rect, act: Boolean, inside: List<String>, view: Rect): El? {
            val cls = n.className?.toString()?.substringAfterLast('.') ?: ""
            val secret = n.isPassword
            val hint = if (Build.VERSION.SDK_INT >= 26 && n.isShowingHintText) "" else words(n.text)
            val own = if (secret) "" else hint
            val desc = words(n.contentDescription).ifEmpty { if (n.isEditable) words(n.hintText).ifEmpty { if (n.isShowingHintText) words(n.text) else "" } else "" }
            val state = ArrayList<String>()
            if (secret) state += "password"
            if (n.isCheckable) state += if (n.isChecked) "on" else "off"
            if (n.isSelected) state += "selected"
            if (n.isEditable && n.isFocused) state += "focused"
            if (act && !n.isEnabled) state += "disabled"
            if (n.isScrollable) state += "scroll"
            val more = if (Build.VERSION.SDK_INT >= 30 && !secret) words(n.stateDescription) else ""
            val text = (listOf(own).filter { it.isNotEmpty() } + inside.filter { it != own } + listOf(more).filter { it.isNotEmpty() && it != own })
                .joinToString(" · ").take(MAX_WORDS)
            val id = n.viewIdResourceName?.substringAfter(":id/") ?: ""
            val kind = when {
                n.isEditable || secret -> "field"
                cls.contains("Switch") || cls.contains("Toggle") -> "switch"
                n.isCheckable -> "check"
                act && cls.contains("Tab") -> "tab"
                act && (text.isNotEmpty() || desc.isNotEmpty()) -> if (inside.size >= 2) "item" else "button"
                act -> "image"
                n.isScrollable -> "list"
                cls.contains("Image") -> "image"
                else -> "text"
            }
            // A bare clickable the size of the screen is a backdrop, not a button.
            if (kind == "image" && act && text.isEmpty() && desc.isEmpty() && box.width() > view.width() * 0.9 && box.height() > view.height() * 0.6) return null
            return El(n, kind, text, desc, id, cls, state, box)
        }
    }
}
