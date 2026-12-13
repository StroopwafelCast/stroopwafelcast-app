package org.stroopwafelcast.downloads

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * One download the phone's downloader carries out (src/lib/downloads.ts asks for them).
 *
 * - `growing`: a server conversion, fetched while ffmpeg writes it (`?from=N`), indexed at the end ([Mp4Walker]).
 * - otherwise a file as it is (the original), with `Range` requests.
 *
 * [status]: waiting (for its turn, a connection or the server), running, done (the file is in place), failed ([error]).
 */
data class Transfer(
  val key: String,
  var url: String,
  var headers: Map<String, String>,
  val fileName: String,
  var title: String,
  val growing: Boolean,
  /** Seconds of film, for the notification's percentage. */
  var duration: Double,
  /** Whether it may use mobile data (asked when it was added); otherwise it waits for Wi-Fi. */
  var metered: Boolean = false,
  var status: String = "waiting",
  /** Why it isn't moving while waiting: server (its queue), network (none, or only mobile data when that isn't allowed). */
  var waiting: String? = null,
  /** Bytes of the server's file on the phone (for a growing one: without the gap). */
  var bytes: Long = 0,
  /** Bytes in the phone's file (a growing one's gap included) as of the last save: anything after them is dropped. */
  var localBytes: Long = 0,
  /** The server's file's size, once known. */
  var total: Long = -1,
  /** Seconds of the film on the phone (growing ones). */
  var seconds: Double = 0.0,
  /** The conversion's attempt the bytes belong to. */
  var attempt: String? = null,
  /** "gone" (the server has no such conversion: ask for it again), "auth", "space", "failed" (with [error]). */
  var code: String? = null,
  var error: String? = null,
  var path: String? = null,
) {
  fun toJson(): JSONObject = JSONObject().apply {
    put("key", key)
    put("url", url)
    put("headers", JSONObject(headers))
    put("fileName", fileName)
    put("title", title)
    put("growing", growing)
    put("duration", duration)
    put("metered", metered)
    put("status", status)
    put("waiting", waiting ?: JSONObject.NULL)
    put("bytes", bytes)
    put("localBytes", localBytes)
    put("total", total)
    put("seconds", seconds)
    put("attempt", attempt ?: JSONObject.NULL)
    put("code", code ?: JSONObject.NULL)
    put("error", error ?: JSONObject.NULL)
    put("path", path ?: JSONObject.NULL)
  }

  /** What JS sees (no URL or headers: the token stays here). */
  fun toMap(): Map<String, Any?> = mapOf(
    "key" to key,
    "status" to status,
    "waiting" to waiting,
    "metered" to metered,
    "bytes" to bytes.toDouble(),
    "total" to total.toDouble(),
    "seconds" to seconds,
    "code" to code,
    "error" to error,
    "path" to path,
  )

  companion object {
    /** [metered]: for one saved before each transfer had its own, the app's old setting. */
    fun fromJson(o: JSONObject, metered: Boolean): Transfer {
      val headers = o.getJSONObject("headers").let { h -> h.keys().asSequence().associateWith { h.getString(it) } }
      fun str(name: String) = if (o.isNull(name)) null else o.getString(name)
      return Transfer(
        key = o.getString("key"), url = o.getString("url"), headers = headers, fileName = o.getString("fileName"),
        title = o.getString("title"), growing = o.getBoolean("growing"), duration = o.optDouble("duration", 0.0),
        metered = o.optBoolean("metered", metered),
        status = o.getString("status"), waiting = str("waiting"), bytes = o.getLong("bytes"), localBytes = o.optLong("localBytes", 0), total = o.getLong("total"),
        seconds = o.optDouble("seconds", 0.0), attempt = str("attempt"), code = str("code"), error = str("error"), path = str("path"),
      )
    }
  }
}

/**
 * The transfers, in the order asked: in the app's files folder, so they outlive
 * the app being closed or killed and the phone restarting. Every method holds the lock; callers get copies.
 */
class TransferStore private constructor(private val file: File) {
  private val transfers = mutableListOf<Transfer>()

  init {
    try {
      if (file.exists()) {
        val root = JSONObject(file.readText())
        // Before each transfer had its own: one setting for all of them.
        val allowMetered = root.optBoolean("allowMetered", false)
        val list = root.getJSONArray("transfers")
        for (i in 0 until list.length()) transfers.add(Transfer.fromJson(list.getJSONObject(i), allowMetered))
      }
    } catch (e: Exception) {
      android.util.Log.w("Downloads", "Couldn't read the transfers: ${e.message}")
    }
  }

  @Synchronized
  fun all(): List<Transfer> = transfers.map { it.copy() }

  @Synchronized
  fun get(key: String): Transfer? = transfers.firstOrNull { it.key == key }?.copy()

  /** The next one to carry out: the first waiting or running one; on mobile data ([onMetered]), the first allowed it. */
  @Synchronized
  fun next(onMetered: Boolean): Transfer? =
    transfers.firstOrNull { (it.status == "waiting" || it.status == "running") && (it.metered || !onMetered) }?.copy()

  /** Whether any transfer to carry out may use mobile data (the job then runs on any network). */
  @Synchronized
  fun anyMetered(): Boolean = transfers.any { (it.status == "waiting" || it.status == "running") && it.metered }

  @Synchronized
  fun hasWork(): Boolean = transfers.any { it.status == "waiting" || it.status == "running" }

  /**
   * Adds [transfer], or, for a key already there, takes its URL, headers and title and lets it go on (a retry); its
   * mobile data choice when [metered] is given.
   */
  @Synchronized
  fun put(transfer: Transfer, metered: Boolean?) {
    val i = transfers.indexOfFirst { it.key == transfer.key }
    if (i < 0) {
      transfers.add(transfer.copy(metered = metered ?: false))
    } else {
      transfers[i].apply {
        url = transfer.url
        headers = transfer.headers
        title = transfer.title
        duration = transfer.duration
        if (metered != null) this.metered = metered
        if (status != "done") {
          status = "waiting"
          waiting = null
          code = null
          error = null
        }
      }
    }
    save()
  }

  /** Changes a transfer if it's still there (JS may have cancelled it meanwhile); false when it isn't. */
  @Synchronized
  fun update(key: String, change: (Transfer) -> Unit): Boolean {
    val t = transfers.firstOrNull { it.key == key } ?: return false
    change(t)
    save()
    return true
  }

  @Synchronized
  fun remove(key: String): Transfer? {
    val i = transfers.indexOfFirst { it.key == key }
    if (i < 0) return null
    val t = transfers.removeAt(i)
    save()
    return t
  }

  private fun save() {
    val root = JSONObject()
    root.put("transfers", JSONArray().apply { transfers.forEach { put(it.toJson()) } })
    val temp = File(file.parentFile, file.name + ".tmp")
    temp.writeText(root.toString())
    if (!temp.renameTo(file)) {
      file.delete()
      temp.renameTo(file)
    }
  }

  companion object {
    @Volatile private var instance: TransferStore? = null

    fun of(context: Context): TransferStore =
      instance ?: synchronized(this) {
        instance ?: TransferStore(File(context.applicationContext.filesDir, "transfers.json")).also { instance = it }
      }

    /** Where downloads are written: the app's own folder on the phone's storage (removed with the app). */
    fun folder(context: Context): File =
      File(context.getExternalFilesDir(null) ?: context.filesDir, "downloads").apply { mkdirs() }
  }
}
