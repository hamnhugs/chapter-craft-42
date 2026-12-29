package io.github.hamnhugs.twa

import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/**
 * A program's own icon on the home screen. The icon holds the program's id and
 * nothing else; what the program does stays with the page, which runs only
 * programs the person saved. That matters because [MainActivity] can be opened
 * by any app, with any id in hand.
 */
object ProgramIcon {
    private const val ACTION_RUN = "io.github.hamnhugs.twa.RUN_PROGRAM"
    private const val EXTRA_PROGRAM = "program"
    private val ID = Regex("[A-Za-z0-9_-]{1,64}")

    /** The id in [intent], if it is for a program and looks like an id. */
    fun programIn(intent: Intent): String? {
        if (intent.action != ACTION_RUN) return null
        // Opened again from the list of recent apps: that is not a tap on the icon.
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
        return try { intent.getStringExtra(EXTRA_PROGRAM) } catch (_: RuntimeException) { null }?.takeIf(ID::matches)
    }

    /** Android shows its own question; whether it was answered yes is not told. */
    fun pin(ctx: Context, program: String, name: String, locked: Boolean): Map<String, Any?> {
        val label = name.replace(Regex("\\s+"), " ").trim().take(40)
        if (!ID.matches(program) || label.isEmpty()) throw PhoneActions.Refused("missing", "Which program?")
        if (!ShortcutManagerCompat.isRequestPinShortcutSupported(ctx)) {
            throw PhoneActions.Refused("no_pin", "This phone's home screen does not let apps add icons.")
        }
        if (locked) throw PhoneActions.Refused("locked", "Unlock the phone first: Android asks you about the icon on the screen.")
        val icon = ShortcutInfoCompat.Builder(ctx, "program-$program")
            .setShortLabel(label)
            .setIcon(IconCompat.createWithResource(ctx, R.mipmap.ic_launcher))
            .setIntent(Intent(ctx, MainActivity::class.java).setAction(ACTION_RUN).putExtra(EXTRA_PROGRAM, program))
            .build()
        val asked = try { ShortcutManagerCompat.requestPinShortcut(ctx, icon, null) } catch (_: IllegalStateException) {
            throw PhoneActions.Refused("background", "Open BookWorm first: Android only asks about an icon while it is on the screen.")
        }
        if (!asked) throw PhoneActions.Refused("no_pin", "This phone's home screen does not let apps add icons.")
        return mapOf("shown" to "asked")
    }
}
