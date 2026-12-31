package io.github.hamnhugs.twa

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import java.io.File

/** blob: links the page saves (see installDownloadBridge in nativeShell.ts). */
object Downloads {
    fun save(ctx: Context, name: String, mime: String, base64: String) {
        val safeName = name.replace(Regex("[\\\\/:*?\"<>|]"), "_").ifBlank { "download" }
        try {
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            if (Build.VERSION.SDK_INT >= 29) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, mime.ifBlank { "application/octet-stream" })
                }
                val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("no Downloads folder")
                ctx.contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
            } else {
                val dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: ctx.filesDir
                File(dir, safeName).writeBytes(bytes)
            }
            WebHost.notice("Saved to Downloads: $safeName")
        } catch (e: Exception) {
            WebHost.notice("Couldn't save $safeName: ${e.message}", error = true)
        }
    }
}
