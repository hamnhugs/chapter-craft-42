package io.github.hamnhugs.twa

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.service.voice.VoiceInteractionSession
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread

/**
 * A picture of the screen, kept in the phone's gallery (Pictures/Bookworm).
 *
 * Android gives the phone's assistant app such a picture when it opens an
 * assistant session and asks for one. So this opens a session with nothing to
 * see in it ([AssistantSessionService]), takes the picture, and closes it. No
 * storage permission is needed to add a picture of our own.
 *
 * The picture never goes to the page: the page is told a file name.
 * Main thread only, apart from the saving.
 */
object Screenshot {
    private const val TAG = "Screenshot"
    /** Marks a session as opened for a picture, not by the assistant button. */
    private const val FOR_PICTURE = "io.github.hamnhugs.twa.FOR_PICTURE"
    private const val GIVE_UP_MS = 6_000L
    /** Android gives the picture only together with the words on the screen
     *  (AssistDataRequester). The words are never read or kept. */
    const val NEEDS = VoiceInteractionSession.SHOW_WITH_SCREENSHOT or VoiceInteractionSession.SHOW_WITH_ASSIST

    private val main = Handler(Looper.getMainLooper())
    /** Who is waiting for the picture; taken by the first answer, so told once. */
    private var waiting: ((Result<String>) -> Unit)? = null
    private val giveUp = Runnable { fail("failed", "The phone did not hand over a picture of the screen.") }

    fun take(ctx: Context, locked: Boolean, done: (Result<String>) -> Unit) {
        fun refuse(code: String, text: String) = done(Result.failure(PhoneActions.Refused(code, text)))
        val assistant = AssistantService.instance
        when {
            // Older phones need a storage permission this app does not have.
            Build.VERSION.SDK_INT < 29 -> return refuse("failed", "Taking a screenshot needs Android 10 or newer.")
            locked -> return refuse("locked", "The phone is locked, so there is no screen to take a picture of.")
            !ctx.getSystemService(PowerManager::class.java).isInteractive ->
                return refuse("screen_off", "The screen is off, so there is nothing to take a picture of.")
            assistant == null ->
                return refuse("assistant", "Android only lets the phone's assistant app take a screenshot. Choose BookWorm as the digital assistant app in Android settings.")
            waiting != null -> return refuse("busy", "A screenshot is already being taken.")
        }
        waiting = done
        main.postDelayed(giveUp, GIVE_UP_MS)
        try {
            assistant!!.showSession(Bundle().apply { putBoolean(FOR_PICTURE, true) }, NEEDS)
        } catch (e: Exception) {
            Log.w(TAG, "no session", e)
            fail("failed", "The phone refused to take a screenshot.")
        }
    }

    fun isFor(args: Bundle?) = args?.getBoolean(FOR_PICTURE) == true

    /** From the session. [turnedOff]: the person switched this off in Android's settings. */
    fun arrived(ctx: Context, picture: Bitmap?, turnedOff: Boolean) {
        if (waiting == null) return // too late, or never asked for: not kept
        if (picture == null) {
            Log.i(TAG, "Android gave no picture")
            if (turnedOff) fail("setting", "Android is set not to give screenshots to the assistant app. Turn on \"Use text from screen\" and \"Use screenshot\" in Android settings, under Digital assistant app.")
            else fail("not_allowed", "This screen does not allow screenshots.")
            return
        }
        main.removeCallbacks(giveUp)
        val app = ctx.applicationContext
        thread(name = "screenshot") {
            val r = runCatching {
                // The graphics-memory kind of picture cannot be read directly.
                val readable = picture.copy(Bitmap.Config.ARGB_8888, false) ?: throw IllegalStateException("unreadable picture")
                if (blackedOut(readable)) {
                    Log.i(TAG, "the picture is blacked out")
                    throw PhoneActions.Refused("not_allowed", "This screen does not allow screenshots.")
                }
                save(app, readable)
            }.recoverCatching {
                if (it is PhoneActions.Refused) throw it
                Log.w(TAG, "not saved", it)
                throw PhoneActions.Refused("failed", "The screenshot could not be saved.")
            }
            main.post { finish(r) }
        }
    }

    private fun fail(code: String, text: String) = finish(Result.failure(PhoneActions.Refused(code, text)))

    private fun finish(r: Result<String>) {
        main.removeCallbacks(giveUp)
        val done = waiting ?: return
        waiting = null
        done(r)
    }

    /**
     * Banking and film apps forbid screenshots; Android then paints their part
     * pure black and still says all went well. The bars at the top and bottom
     * stay visible, so only what lies between them is looked at.
     */
    private fun blackedOut(b: Bitmap): Boolean {
        val row = IntArray(b.width)
        for (y in b.height / 8 until b.height * 7 / 8) {
            b.getPixels(row, 0, b.width, 0, y, b.width, 1)
            if (row.any { it and 0xFFFFFF != 0 }) return false
        }
        return true
    }

    private fun save(ctx: Context, b: Bitmap): String {
        val name = "Bookworm " + SimpleDateFormat("yyyy-MM-dd HH-mm-ss", Locale.US).format(Date()) + ".png"
        val files = ctx.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
            put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Bookworm")
            put(MediaStore.Images.Media.IS_PENDING, 1) // the gallery never shows half a picture
        }
        val uri = files.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
            ?: throw IllegalStateException("no Pictures folder")
        try {
            val written = files.openOutputStream(uri)?.use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
            if (written != true) throw IllegalStateException("not written")
            files.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            files.delete(uri, null, null)
            throw e
        }
        return name
    }
}
