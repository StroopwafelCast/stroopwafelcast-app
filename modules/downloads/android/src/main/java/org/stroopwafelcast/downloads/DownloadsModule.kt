package org.stroopwafelcast.downloads

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.StatFs
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class StartOptions : Record {
  @Field val key: String = ""
  @Field val url: String = ""
  @Field val headers: Map<String, String> = emptyMap()
  /** The finished file's name in the downloads folder; it downloads as "<name>.part". */
  @Field val fileName: String = ""
  @Field val title: String = ""
  /** A server conversion fetched while it's written (indexed at the end), or a file as it is. */
  @Field val growing: Boolean = false
  /** Seconds of film, for the notification's percentage. */
  @Field val duration: Double = 0.0
  /** Whether it may use mobile data (otherwise it waits for Wi-Fi); none: as it was (a retry). */
  @Field val metered: Boolean? = null
}

/**
 * The phone's own downloader (src/lib/downloads.ts): [TransferRunner] in a user-initiated data transfer job, or a
 * WorkManager worker before Android 14 ([Background]). It goes on with the app closed, shows a notification, carries on
 * where it was after the connection drops or the phone restarts, waits for Wi-Fi for each one not allowed mobile data, and
 * fetches a server conversion while it's written. Files go into the app's own folder on the phone's storage.
 */
class DownloadsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("No context")

  private val store: TransferStore
    get() = TransferStore.of(context)

  private val folder: File
    get() = TransferStore.folder(context)

  private fun safeName(name: String): String {
    if (name.isEmpty() || name.contains('/') || name.contains("..")) throw CodedException("Bad file name: $name")
    return name
  }

  /** Why a transfer that should move doesn't: no connection, or only mobile data when it may not use that. */
  private fun networkWait(t: Transfer): String? {
    val manager = context.getSystemService(ConnectivityManager::class.java) ?: return null
    val caps = manager.getNetworkCapabilities(manager.activeNetwork ?: return "network") ?: return "network"
    if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "network"
    return if (Background.onMetered(context) && !t.metered) "wifi" else null
  }

  override fun definition() = ModuleDefinition {
    Name("Downloads")

    OnCreate {
      // Carry on with what was going when the app was closed (the app is in front now: the job can be scheduled).
      appContext.reactContext?.let { Background.schedule(it) }
    }

    /** The folder downloads finish in (a plain path). */
    Function("folder") { folder.absolutePath }

    /** Bytes free where downloads go. */
    Function("freeSpace") { StatFs(folder.absolutePath).availableBytes.toDouble() }

    /** Adds a transfer (or lets one go on again, keeping what it has: a retry) and makes sure they run. */
    Function("start") { options: StartOptions ->
      val fileName = safeName(options.fileName)
      store.put(
        Transfer(
          key = options.key, url = options.url, headers = options.headers, fileName = fileName, title = options.title,
          growing = options.growing, duration = options.duration,
        ),
        options.metered,
      )
      Background.schedule(context)
    }

    /**
     * Where each transfer is (keys it doesn't know are left out): status (waiting, running, done, failed), why it waits
     * (server, wifi, network), whether it may use mobile data, bytes and total (the server's file; -1 unknown), seconds of film on the phone, the
     * finished file's path, and for a failed one its code (gone, auth, space, failed) and error.
     */
    Function("query") { keys: List<String> ->
      val list = store.all().filter { it.key in keys }
      // Anything to do and nothing at work (it ended just as something was added): start it again.
      if (list.any { it.status == "waiting" } && !TransferRunner.running.get()) Background.schedule(context)
      list.map { t ->
        val map = t.toMap().toMutableMap()
        if (t.status == "waiting" || t.status == "running") map["waiting"] = networkWait(t) ?: t.waiting
        map
      }
    }

    /** Stops a transfer and deletes what it wrote. */
    Function("cancel") { key: String ->
      val t = store.remove(key) ?: return@Function false
      File(folder, safeName(t.fileName) + ".part").delete()
      true
    }

    /** Forgets a finished transfer (the app has its file). */
    Function("forget") { key: String -> store.remove(key) != null }

    /** Whether the phone is on mobile data (a metered network) now: the app asks before downloading on it. */
    Function("onMetered") { Background.onMetered(context) }

    /** Lets a transfer use mobile data, or makes it wait for Wi-Fi. */
    Function("setMetered") { key: String, on: Boolean ->
      if (store.update(key) { it.metered = on }) Background.schedule(context)
    }

    /**
     * Stops downloads an earlier version of the app gave Android's DownloadManager (by its ids), so they don't write
     * into files this downloader now writes.
     */
    Function("cancelLegacy") { ids: List<Double> ->
      if (ids.isEmpty()) return@Function 0
      val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
      manager.remove(*ids.map { it.toLong() }.toLongArray())
    }

    /** Deletes a finished download's file. */
    Function("delete") { fileName: String -> File(folder, safeName(fileName)).delete() }
  }
}
