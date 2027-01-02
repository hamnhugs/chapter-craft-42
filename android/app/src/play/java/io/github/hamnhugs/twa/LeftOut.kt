package io.github.hamnhugs.twa

import android.content.Context
import android.content.Intent
import android.view.View
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

/*
 * The Play Store version. Everything the full version does to the phone (taps
 * in other apps, contacts, alarms, programs, installing its own updates, being
 * the assistant app) lives in src/full and is not in this build at all. These
 * stand in for it, so the shared code in src/main needs no "which version?"
 * questions. The page is told the phone can do nothing, and offers nothing.
 */

object PhoneActions {
    val ACTIONS = emptyList<String>()
    fun run(ctx: Context, msg: JSONObject, done: (JSONObject) -> Unit) =
        done(JSONObject().put("ok", false).put("code", "unknown_action").put("error", "This version of the app cannot do that."))
}

interface PageHolder { fun hold(w: WebView) }

class ScreenHands private constructor() {
    fun pageHolder(): PageHolder? = null
    companion object {
        val instance: ScreenHands? = null
        const val working = false
        fun frontChanged() {}
        fun pageGone() {}
    }
}

object ProgramService {
    const val running = false
    fun start(ctx: Context) {}
    fun set(ctx: Context, on: Boolean, name: String) {}
    fun end() {}
}

object ProgramIcon { fun programIn(intent: Intent): String? = null }

object Schedules {
    const val calling = false
    fun look(ctx: Context) {}
    fun tell(again: Boolean = false) {}
    fun got(ctx: Context, id: String) {}
}

object Updater {
    const val ACTION_UPDATE = "none"
    fun appOpened(ctx: Context) {}
    fun appClosed(ctx: Context) {}
    fun update(ctx: Context) {}
    fun updated(ctx: Context) {}
    fun check(ctx: Context, tell: Boolean) {}
}

object AssistantService {
    const val active = false
    fun isChosen(ctx: Context) = false
}
