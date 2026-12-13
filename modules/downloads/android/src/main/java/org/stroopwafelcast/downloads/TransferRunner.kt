package org.stroopwafelcast.downloads

import android.content.Context
import android.util.Log
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL

/**
 * Carries out the transfers one at a time, in order, until none is left or it's stopped (the system took the network
 * away, or the job's time is up: it carries on from where it got to next time).
 *
 * - **Growing** (a conversion, the server's docs/downloads.md): `?from=N` again and again. Each answer sends what
 *   ffmpeg has written and what it writes next, then ends; the state and attempt come in headers. Another attempt means
 *   other bytes: it starts over. Ready and every byte here: the index goes into the gap ([Mp4Walker]) and the file into
 *   place.
 * - **Whole** (the original as it is): `Range: bytes=N-` until the size the server says.
 *
 * A dropped connection is tried again after 2, 4… up to 60 s; 404 (no such conversion: the app asks for it again), 401
 * and 403 (signed out), 409 (the conversion failed) and a full phone end the transfer as failed.
 */
class TransferRunner(
  private val context: Context,
  /** Called about once a second while it works: the transfer, its place and how many there are. */
  private val onProgress: (Transfer, Int, Int) -> Unit,
) {
  private val store = TransferStore.of(context)

  @Volatile var stopped = false
    private set

  @Volatile private var connection: HttpURLConnection? = null

  private class Stop : Exception()

  private class Gone(val code: String, message: String?) : Exception(message)

  /** On mobile data with a transfer that may not use it: it waits for Wi-Fi, the others go on. */
  private class WaitWifi : Exception()

  /** Stops soon (the current read is broken off); what's on the phone stays for next time. */
  fun stop() {
    stopped = true
    connection?.disconnect()
  }

  /** True when every transfer is done or failed; false when it was stopped first. */
  fun run(): Boolean {
    running.set(true)
    try {
      while (!stopped) {
        val t = store.next(Background.onMetered(context))
        if (t == null) {
          if (!store.hasWork()) return true
          // Only ones waiting for Wi-Fi, on mobile data: wait here (Android takes a new job only with the app in front).
          sleepWatching(5_000)
          continue
        }
        store.update(t.key) { it.status = "running"; it.waiting = null }
        try {
          if (t.growing) growing(t) else whole(t)
        } catch (e: Stop) {
          store.update(t.key) { if (it.status == "running") it.status = "waiting" }
          return false
        } catch (e: WaitWifi) {
          // "wifi" comes from the network as it is (DownloadsModule.query), not saved here.
          store.update(t.key) { if (it.status == "running") { it.status = "waiting"; it.waiting = null } }
        } catch (e: Gone) {
          store.update(t.key) { it.status = "failed"; it.code = e.code; it.error = e.message; it.waiting = null }
        } catch (e: Exception) {
          Log.w(TAG, "Transfer ${t.key} failed", e)
          val space = (e.message ?: "").contains("ENOSPC") || (e.message ?: "").contains("No space left")
          store.update(t.key) {
            it.status = "failed"
            it.code = if (space) "space" else "failed"
            it.error = if (space) null else e.message
            it.waiting = null
          }
        }
      }
      return false
    } finally {
      running.set(false)
    }
  }

  // ---- growing: a conversion fetched while it's written ------------------------------------------------------------

  private fun growing(start: Transfer) {
    val part = File(TransferStore.folder(context), start.fileName + ".part")
    RandomAccessFile(part, "rw").use { file ->
      var t = start
      var walker = resume(file, t)
      var failures = 0
      while (true) {
        checkStopped(t.key)
        val from = walker.serverBytes
        val conn = open(t.url + (if ('?' in t.url) "&" else "?") + "from=$from", t.headers)
        try {
          val code = conn.responseCode
          val state = conn.getHeaderField("X-StroopwafelCast-Download-State")
          val attempt = conn.getHeaderField("X-StroopwafelCast-Download-Attempt")
          val length = conn.getHeaderField("X-StroopwafelCast-Download-Length")?.toLongOrNull()
          when (code) {
            200, 204 -> {
              if (attempt != null && attempt != t.attempt) {
                // Another run of the conversion (the server restarted): its bytes don't go with what's here.
                if (t.attempt != null) Log.i(TAG, "${t.key}: attempt ${t.attempt} became $attempt, starting over")
                store.update(t.key) { it.attempt = attempt; it.bytes = 0; it.localBytes = 0; it.seconds = 0.0 }
                t = store.get(t.key) ?: throw Stop()
                if (from > 0) {
                  file.setLength(0)
                  walker = Mp4Walker.writing(file)
                  continue // asked from the wrong place
                }
              }
              if (code == 204) {
                store.update(t.key) { it.waiting = "server" }
                failures = 0
                continue // nothing yet: the server waited already, ask again
              }
              store.update(t.key) { it.waiting = if (state == "Queued") "server" else null; if (length != null) it.total = length }
              read(conn.inputStream, t) { buffer, n -> walker.feed(buffer, 0, n); save(t.key, walker, length) }
              save(t.key, walker, length, force = true)
              failures = 0
              if (state == "Ready" && length != null && walker.serverBytes >= length) {
                finish(t, file, walker, part)
                return
              }
            }
            404 -> throw Gone("gone", null)
            401, 403 -> throw Gone("auth", null)
            409 -> throw Gone("failed", conn.errorStream?.use { it.readBytes().decodeToString() }?.take(300))
            416 -> {
              file.setLength(0)
              walker = Mp4Walker.writing(file)
            }
            else -> throw IOException("HTTP $code")
          }
        } catch (e: IOException) {
          if (stopped) throw Stop()
          if (isFull(e)) throw e
          failures++
          Log.i(TAG, "${t.key}: ${e.message}; trying again")
          store.update(t.key) { it.waiting = "network" }
          pause(t.key, failures)
        } finally {
          conn.disconnect()
          connection = null
        }
      }
    }
  }

  /** A walker for what's on the phone already (as far as the last save), or a new one. */
  private fun resume(file: RandomAccessFile, t: Transfer): Mp4Walker {
    if (t.localBytes > 0 && file.length() >= t.localBytes) {
      file.setLength(t.localBytes) // anything written after the last save goes
      try {
        return Mp4Walker.replay(file, t.localBytes)
      } catch (e: Exception) {
        Log.w(TAG, "${t.key}: couldn't read back what's here (${e.message}); starting over")
      }
    }
    file.setLength(0)
    store.update(t.key) { it.bytes = 0; it.localBytes = 0; it.seconds = 0.0 }
    return Mp4Walker.writing(file)
  }

  private var lastSave = 0L

  private fun save(key: String, walker: Mp4Walker, length: Long?, force: Boolean = false) {
    val now = System.currentTimeMillis()
    if (!force && now - lastSave < 1000) return
    lastSave = now
    val alive = store.update(key) {
      it.bytes = walker.serverBytes
      it.localBytes = walker.localBytes
      it.seconds = walker.seconds
      if (length != null) it.total = length
      it.waiting = null
    }
    if (!alive) throw Stop()
    progress(key)
  }

  private fun finish(t: Transfer, file: RandomAccessFile, walker: Mp4Walker, part: File) {
    walker.writeIndex(file)
    file.fd.sync()
    place(t, part)
  }

  // ---- whole: a file as it is ---------------------------------------------------------------------------------------

  private fun whole(start: Transfer) {
    val part = File(TransferStore.folder(context), start.fileName + ".part")
    var failures = 0
    while (true) {
      checkStopped(start.key)
      val t = store.get(start.key) ?: throw Stop()
      val have = if (part.exists()) part.length() else 0L
      if (t.total in 1..have) {
        place(t, part)
        return
      }
      val conn = open(t.url, t.headers)
      if (have > 0) conn.setRequestProperty("Range", "bytes=$have-")
      try {
        val code = conn.responseCode
        when (code) {
          200, 206 -> {
            val total = if (code == 206) {
              conn.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull() ?: -1L
            } else conn.contentLengthLong
            val append = code == 206 && have > 0
            store.update(t.key) { it.total = total; it.waiting = null }
            RandomAccessFile(part, "rw").use { file ->
              if (!append) file.setLength(0)
              file.seek(file.length())
              read(conn.inputStream, t) { buffer, n ->
                file.write(buffer, 0, n)
                val now = System.currentTimeMillis()
                if (now - lastSave >= 1000) {
                  lastSave = now
                  if (!store.update(t.key) { it.bytes = file.length() }) throw Stop()
                  progress(t.key)
                }
              }
              store.update(t.key) { it.bytes = file.length() }
            }
            failures = 0
            if (total < 0) {
              place(t, part) // no size given: what came is the file
              return
            }
          }
          416 -> part.delete()
          404 -> throw Gone("gone", null)
          401, 403 -> throw Gone("auth", null)
          else -> throw IOException("HTTP $code")
        }
      } catch (e: IOException) {
        if (stopped) throw Stop()
        if (isFull(e)) throw e
        failures++
        store.update(t.key) { it.waiting = "network" }
        pause(t.key, failures)
      } finally {
        conn.disconnect()
        connection = null
      }
    }
  }

  // ---- shared ------------------------------------------------------------------------------------------------------

  private fun place(t: Transfer, part: File) {
    val done = File(part.parentFile, t.fileName)
    if (done.exists()) done.delete()
    if (!part.renameTo(done)) throw IOException("Couldn't move the download into place")
    store.update(t.key) {
      it.status = "done"
      it.path = done.absolutePath
      it.waiting = null
      if (it.growing) it.bytes = it.total
    }
    progress(t.key)
  }

  private fun open(url: String, headers: Map<String, String>): HttpURLConnection {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 20_000
    conn.readTimeout = 60_000 // the server ends an answer after 20 s without new bytes
    conn.instanceFollowRedirects = true
    for ((name, value) in headers) conn.setRequestProperty(name, value)
    connection = conn
    if (stopped) conn.disconnect()
    return conn
  }

  private inline fun read(input: InputStream, t: Transfer, take: (ByteArray, Int) -> Unit) {
    val buffer = ByteArray(256 * 1024)
    input.use {
      while (true) {
        if (stopped) throw Stop()
        if (!t.metered) checkNetwork(t.key)
        val n = it.read(buffer)
        if (n < 0) break
        if (n > 0) take(buffer, n)
      }
    }
    checkStopped(t.key)
  }

  private fun checkStopped(key: String) {
    val t = store.get(key)
    if (stopped || t == null) throw Stop()
    if (!t.metered) checkNetwork(key)
  }

  private var networkCheckedAt = 0L

  /** Every few seconds: a transfer that may not use mobile data stops when the phone is on it (unless allowed since). */
  private fun checkNetwork(key: String) {
    val now = System.currentTimeMillis()
    if (now - networkCheckedAt < 3_000) return
    networkCheckedAt = now
    if (Background.onMetered(context) && store.get(key)?.metered == false) throw WaitWifi()
  }

  private fun sleepWatching(ms: Long) {
    val until = System.currentTimeMillis() + ms
    while (!stopped && System.currentTimeMillis() < until) Thread.sleep(500)
  }

  /** Waits 2, 4, 8… up to 60 s before trying again, looking every half second whether it should stop. */
  private fun pause(key: String, failures: Int) {
    val until = System.currentTimeMillis() + minOf(60_000L, 1000L shl minOf(failures, 6))
    while (System.currentTimeMillis() < until) {
      checkStopped(key)
      Thread.sleep(500)
    }
  }

  private fun isFull(e: IOException) = (e.message ?: "").let { it.contains("ENOSPC") || it.contains("No space left") }

  private fun progress(key: String) {
    val all = store.all()
    val active = all.filter { it.status == "waiting" || it.status == "running" || it.key == key }
    val t = all.firstOrNull { it.key == key } ?: return
    onProgress(t, active.indexOfFirst { it.key == key } + 1, active.size)
  }

  companion object {
    private const val TAG = "Downloads"

    /** Whether a runner is at work in this process (the job or the worker): another isn't started beside it. */
    val running = java.util.concurrent.atomic.AtomicBoolean(false)
  }
}
