package org.stroopwafelcast.downloads

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.StatFs
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class EnqueueOptions : Record {
  @Field val url: String = ""
  @Field val headers: Map<String, String> = emptyMap()
  /** The finished file's name in the downloads folder; it downloads as "<name>.part" until finish(). */
  @Field val fileName: String = ""
  @Field val title: String = ""
  @Field val allowMetered: Boolean = false
}

/**
 * Downloads through Android's DownloadManager (src/lib/downloads.ts): it goes on with the app closed, shows the system's
 * notification, carries on after the connection drops (the server sends an ETag), and waits for Wi-Fi when mobile data
 * isn't allowed. Files go into the app's own folder on the phone's storage (removed with the app, no permission needed).
 */
class DownloadsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("No context")

  private val manager: DownloadManager
    get() = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager

  private val folder: File
    get() = File(context.getExternalFilesDir(null) ?: context.filesDir, "downloads").apply { mkdirs() }

  private fun safeName(name: String): String {
    if (name.isEmpty() || name.contains('/') || name.contains("..")) throw CodedException("Bad file name: $name")
    return name
  }

  override fun definition() = ModuleDefinition {
    Name("Downloads")

    /** The folder downloads finish in (a plain path). */
    Function("folder") { folder.absolutePath }

    /** Bytes free where downloads go. */
    Function("freeSpace") { StatFs(folder.absolutePath).availableBytes.toDouble() }

    /** Starts a download; its id for query/cancel/finish. */
    Function("enqueue") { options: EnqueueOptions ->
      val part = File(folder, safeName(options.fileName) + ".part")
      if (part.exists()) part.delete()
      val request = DownloadManager.Request(Uri.parse(options.url))
        .setTitle(options.title)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
        .setDestinationUri(Uri.fromFile(part))
        .setAllowedOverMetered(options.allowMetered)
        .setAllowedOverRoaming(options.allowMetered)
      for ((name, value) in options.headers) request.addRequestHeader(name, value)
      manager.enqueue(request).toDouble()
    }

    /**
     * Where each download is: status (pending, running, paused, done, failed), bytes so far, total (-1 when unknown)
     * and the reason DownloadManager gives (an HTTP status, ERROR_* or PAUSED_*). Ids it doesn't know are left out.
     */
    Function("query") { ids: List<Double> ->
      if (ids.isEmpty()) return@Function emptyList<Map<String, Any>>()
      val query = DownloadManager.Query().setFilterById(*ids.map { it.toLong() }.toLongArray())
      val rows = mutableListOf<Map<String, Any>>()
      manager.query(query)?.use { cursor ->
        val id = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)
        val status = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)
        val bytes = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
        val total = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
        val reason = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)
        while (cursor.moveToNext()) {
          rows.add(
            mapOf(
              "id" to cursor.getLong(id).toDouble(),
              "status" to when (cursor.getInt(status)) {
                DownloadManager.STATUS_PENDING -> "pending"
                DownloadManager.STATUS_RUNNING -> "running"
                DownloadManager.STATUS_PAUSED -> "paused"
                DownloadManager.STATUS_SUCCESSFUL -> "done"
                else -> "failed"
              },
              "bytes" to cursor.getLong(bytes).toDouble(),
              "total" to cursor.getLong(total).toDouble(),
              "reason" to cursor.getInt(reason),
            ),
          )
        }
      }
      rows
    }

    /** Stops a download and deletes what it wrote. */
    Function("cancel") { id: Double -> manager.remove(id.toLong()) > 0 }

    /**
     * A finished download becomes "<fileName>" and leaves DownloadManager's list (removing it there would delete the
     * file, so it's moved first). Returns the file's path.
     */
    Function("finish") { id: Double, fileName: String ->
      val part = File(folder, safeName(fileName) + ".part")
      val done = File(folder, fileName)
      if (!part.renameTo(done)) throw CodedException("Could not move the download into place")
      manager.remove(id.toLong())
      done.absolutePath
    }

    /** Deletes a finished download's file. */
    Function("delete") { fileName: String -> File(folder, safeName(fileName)).delete() }
  }
}
