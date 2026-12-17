package com.idubw.maszynaw

import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/**
 * Saves text files (e.g. the command list) on the phone.
 *
 * The web version downloads files through `<a download>`, but the Android WebView ignores such
 * downloads, so the "Download" button looked like it did nothing in the app.
 *
 * Android 10+: the file goes to the public Downloads folder ("Pobrane"), no permission needed.
 * Android 8–9: the app's own Downloads folder (public Downloads would need a storage permission).
 *
 * JS API (see src/Shared/Native/NativeFileSaver.ts):
 *   saveText({ fileName, content, mimeType }) -> { path }
 */
@CapacitorPlugin(name = "FileSaver")
class FileSaverPlugin : Plugin() {

    @PluginMethod
    fun saveText(call: PluginCall) {
        val fileName = call.getString("fileName")?.takeIf { it.isNotBlank() } ?: "file.txt"
        val content = call.getString("content").orEmpty()
        val mimeType = call.getString("mimeType") ?: "text/plain"

        try {
            val path = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                saveToPublicDownloads(fileName, content, mimeType)
            } else {
                saveToAppDownloads(fileName, content)
            }
            val result = JSObject()
            result.put("path", path)
            call.resolve(result)
        } catch (error: Exception) {
            call.reject(error.message ?: "SAVE_FAILED", error)
        }
    }

    private fun saveToPublicDownloads(fileName: String, content: String, mimeType: String): String {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
            put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IllegalStateException("Cannot create the file in Downloads")

        resolver.openOutputStream(uri)?.use { stream ->
            stream.write(content.toByteArray(Charsets.UTF_8))
        } ?: throw IllegalStateException("Cannot write the file")

        // Android adds " (1)" etc. when a file with this name already exists, so report the real name.
        val savedName = resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        } ?: fileName

        return "${Environment.DIRECTORY_DOWNLOADS}/$savedName"
    }

    private fun saveToAppDownloads(fileName: String, content: String): String {
        val directory = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: File(context.filesDir, Environment.DIRECTORY_DOWNLOADS)
        directory.mkdirs()
        val file = File(directory, fileName)
        file.writeText(content, Charsets.UTF_8)
        return file.absolutePath
    }
}
