package org.stroopwafelcast.downloads

import java.io.RandomAccessFile

/**
 * Follows a fragmented MP4 as its bytes arrive from the server (a download's conversion, the server's docs/downloads.md)
 * and writes them to the phone's file, with a gap after the header: once the file is complete, [writeIndex] writes the
 * segment index (`sidx`) into that gap, which Media3 needs to seek in a fragmented MP4. Box headers are read as they
 * come (a box may be split between two responses); `moov` and each `moof` are read whole (small), `mdat` is skipped.
 * From them: the video track, and how much of the film is on the phone ([seconds]).
 *
 * A walker for a file already partly on the phone is made with [replay], which reads it back (the gap included).
 */
class Mp4Walker private constructor(private val out: RandomAccessFile?) {
  /** One fragment: where its `moof` starts in the phone's file, and its video duration (timescale units). */
  data class Fragment(val offset: Long, val duration: Long)

  /** Bytes of the server's file taken so far. */
  var serverBytes = 0L
    private set

  /** Bytes in the phone's file: the server's and, after the header, the gap. */
  var localBytes = 0L
    private set

  /** Where the gap starts in the phone's file (right after `moov`), once it's written. */
  var gapOffset = -1L
    private set

  var videoTrack = 0L
    private set
  var timescale = 0L
    private set
  val fragments = mutableListOf<Fragment>()

  /** Where the last `mdat` after a `moof` ends: the end of the last fragment (an `mfra` may follow). */
  private var fragmentsEnd = 0L
  private var trexDuration = 0L

  // The box being read: its header so far, or (once known) its type, size and how much of it is still to come.
  private val header = ByteArray(16)
  private var headerHave = 0
  private var boxType = ""
  private var boxStart = 0L
  private var boxRemaining = 0L
  /** The whole box, for `moov` and `moof`. */
  private var boxBytes: ByteArray? = null
  private var boxHave = 0

  /** Seconds of the film on the phone: the video in complete fragments. */
  val seconds: Double
    get() = if (timescale > 0) fragments.sumOf { it.duration }.toDouble() / timescale else 0.0

  /** Takes [length] bytes of the server's file: writes them (and the gap after `moov`) and follows the boxes. */
  fun feed(bytes: ByteArray, offset: Int = 0, length: Int = bytes.size) {
    var at = offset
    val end = offset + length
    while (at < end) {
      if (boxRemaining == 0L) {
        // A box header: 8 bytes, or 16 for a 64-bit size.
        val need = (if (headerHave >= 8 && be32(header, 0) == 1L) 16 else 8) - headerHave
        val take = minOf(need, end - at)
        System.arraycopy(bytes, at, header, headerHave, take)
        write(bytes, at, take)
        headerHave += take
        at += take
        if (headerHave == 8 && be32(header, 0) == 1L) continue // a 64-bit size follows
        if (headerHave < 8) continue
        startBox()
        continue
      }
      val take = minOf(boxRemaining, (end - at).toLong()).toInt()
      boxBytes?.let { System.arraycopy(bytes, at, it, boxHave, take) }
      boxHave += take
      write(bytes, at, take)
      at += take
      boxRemaining -= take
      if (boxRemaining == 0L) endBox()
    }
  }

  private fun startBox() {
    val size32 = be32(header, 0)
    val headerSize = if (size32 == 1L) 16 else 8
    boxType = String(header, 4, 4, Charsets.ISO_8859_1)
    boxStart = localBytes - headerSize
    val size = when (size32) {
      1L -> be64(header, 8)
      0L -> Long.MAX_VALUE // to the end of the file (never in ffmpeg's fragmented output)
      else -> size32
    }
    if (size < headerSize) throw IllegalStateException("Bad box size $size for $boxType")
    headerHave = 0
    boxRemaining = size - headerSize
    boxBytes = if (boxType == "moov" || boxType == "moof") {
      if (size > 64L * 1024 * 1024) throw IllegalStateException("A $boxType box of $size bytes")
      ByteArray(size.toInt()).also { header.copyInto(it, 0, 0, headerSize) }
    } else null
    boxHave = if (boxBytes != null) headerSize else 0
    if (boxRemaining == 0L) endBox()
  }

  private fun endBox() {
    val box = boxBytes
    boxBytes = null
    when (boxType) {
      "moov" -> {
        readMoov(box!!)
        if (out != null) {
          // The gap for the index, right after the header: written now, filled in by writeIndex().
          gapOffset = localBytes
          val gap = ByteArray(GAP)
          putBe32(gap, 0, GAP.toLong())
          "free".toByteArray(Charsets.ISO_8859_1).copyInto(gap, 4)
          out.seek(localBytes)
          out.write(gap)
          localBytes += GAP
        } else {
          gapOffset = localBytes // replaying: the gap is the next box, in the file already
          replayGap = true
        }
      }
      "free" -> if (replayGap) {
        replayGap = false
        // The gap isn't the server's: what the phone has of the server's file is the rest.
        serverBytes -= GAP
      }
      "moof" -> {
        val (time, duration) = fragmentTimes(box!!)
        if (fragments.isEmpty()) firstTime = time
        fragments.add(Fragment(boxStart, duration))
      }
      "mdat" -> if (fragments.isNotEmpty()) fragmentsEnd = localBytes
    }
    if (boxType != "moov") replayGap = false
  }

  private var replayGap = false

  private fun write(bytes: ByteArray, at: Int, length: Int) {
    if (length <= 0) return
    if (out != null) {
      out.seek(localBytes)
      out.write(bytes, at, length)
    }
    localBytes += length
    serverBytes += length
  }

  // ---- moov: the video track, its timescale, and trex's default duration -----------------------------------------

  private fun readMoov(box: ByteArray) {
    for ((type, start, end) in children(box, 8, box.size)) {
      when (type) {
        "trak" -> readTrak(box, start, end)
        // version and flags, track_ID, default_sample_description_index, default_sample_duration
        "mvex" -> for ((t, s, _) in children(box, start, end)) if (t == "trex") defaults[be32(box, s + 4)] = be32(box, s + 12)
      }
    }
    if (videoTrack == 0L || timescale == 0L) throw IllegalStateException("No video track in the header")
    trexDuration = defaults[videoTrack] ?: 0L
  }

  private val defaults = mutableMapOf<Long, Long>()

  private fun readTrak(box: ByteArray, start: Int, end: Int) {
    var id = 0L
    var scale = 0L
    var video = false
    for ((type, s, e) in children(box, start, end)) {
      when (type) {
        "tkhd" -> {
          val version = box[s].toInt()
          id = be32(box, s + 4 + if (version == 1) 16 else 8)
        }
        "mdia" -> for ((t, ms, me) in children(box, s, e)) {
          when (t) {
            "mdhd" -> {
              val version = box[ms].toInt()
              scale = be32(box, ms + 4 + if (version == 1) 16 else 8)
            }
            "hdlr" -> video = String(box, ms + 8, 4, Charsets.ISO_8859_1) == "vide"
          }
        }
      }
    }
    if (video && videoTrack == 0L) {
      videoTrack = id
      timescale = scale
    }
  }

  // ---- moof: the video's decode time and duration in this fragment ------------------------------------------------

  private fun fragmentTimes(box: ByteArray): Pair<Long, Long> {
    for ((type, start, end) in children(box, 8, box.size)) {
      if (type != "traf") continue
      var defaultDuration = trexDuration
      var mine = false
      var time = 0L
      var duration = 0L
      for ((t, s, _) in children(box, start, end)) {
        when (t) {
          "tfhd" -> {
            val flags = be32(box, s) and 0xFFFFFF
            mine = be32(box, s + 4) == videoTrack
            var at = s + 8
            if (flags and 0x1 != 0L) at += 8 // base_data_offset
            if (flags and 0x2 != 0L) at += 4 // sample_description_index
            if (flags and 0x8 != 0L) defaultDuration = be32(box, at)
          }
          "tfdt" -> time = if (box[s].toInt() == 1) be64(box, s + 4) else be32(box, s + 4)
          "trun" -> {
            val flags = be32(box, s) and 0xFFFFFF
            val count = be32(box, s + 4)
            var at = s + 8
            if (flags and 0x1 != 0L) at += 4 // data_offset
            if (flags and 0x4 != 0L) at += 4 // first_sample_flags
            val per = 4 * java.lang.Long.bitCount(flags and 0xF00)
            if (flags and 0x100 != 0L) {
              for (i in 0 until count) duration += be32(box, at + (i * per).toInt())
            } else {
              duration += count * defaultDuration
            }
          }
        }
      }
      if (mine) return Pair(time, duration)
    }
    return Pair(0L, 0L)
  }

  // ---- the index -------------------------------------------------------------------------------------------------

  /** The first fragment's video decode time, for the index's earliest presentation time. */
  private var firstTime = 0L

  /**
   * Writes the segment index into the gap (the file is complete): a version 1 `sidx` for the video track with one entry
   * per fragment, each starting with a keyframe (the server cuts fragments only there), then the rest of the gap as a
   * `free` box. Media3 finds it right after the header and seeks with it.
   */
  fun writeIndex(file: RandomAccessFile) {
    if (gapOffset < 0) throw IllegalStateException("The file has no header")
    if (fragments.isEmpty()) throw IllegalStateException("The file has no fragments")
    val sidx = index(firstTime)
    val padding = GAP - sidx.size
    if (padding < 8) throw IllegalStateException("The index (${sidx.size} bytes) doesn't fit")
    val free = ByteArray(8)
    putBe32(free, 0, padding.toLong())
    "free".toByteArray(Charsets.ISO_8859_1).copyInto(free, 4)
    file.seek(gapOffset)
    file.write(sidx)
    file.write(free)
  }

  /** The `sidx` box: its size, then version 1, the track, timescale, earliest time, the offset past the gap's rest. */
  fun index(earliest: Long): ByteArray {
    val end = if (fragmentsEnd > 0) fragmentsEnd else localBytes
    val size = 12 + 24 + 4 + 12 * fragments.size
    val padding = GAP - size
    val box = ByteArray(size)
    putBe32(box, 0, size.toLong())
    "sidx".toByteArray(Charsets.ISO_8859_1).copyInto(box, 4)
    putBe32(box, 8, 1L shl 24) // version 1, flags 0
    putBe32(box, 12, videoTrack) // reference_ID
    putBe32(box, 16, timescale)
    putBe64(box, 20, earliest)
    putBe64(box, 28, padding.toLong()) // first_offset: from the end of this box to the first moof (past the free box)
    // reserved (2 bytes) and reference_count
    box[36] = 0
    box[37] = 0
    box[38] = (fragments.size shr 8).toByte()
    box[39] = fragments.size.toByte()
    for ((i, fragment) in fragments.withIndex()) {
      val next = if (i + 1 < fragments.size) fragments[i + 1].offset else end
      val at = 40 + 12 * i
      putBe32(box, at, (next - fragment.offset) and 0x7FFFFFFF) // reference_type 0 (media), referenced_size
      putBe32(box, at + 4, fragment.duration)
      putBe32(box, at + 8, 0x80000000L) // starts_with_SAP, SAP type unknown (as ffmpeg's own index)
    }
    return box
  }

  companion object {
    /** The gap after the header: room for an index of about 21,000 fragments (a 12-hour film at 2 s each). */
    const val GAP = 256 * 1024

    /** A walker writing the server's bytes into [file] from its start. */
    fun writing(file: RandomAccessFile) = Mp4Walker(file)

    /**
     * A walker for the first [length] bytes of the phone's file (what it had of the server's, and the gap), read back,
     * to carry on writing into [file] after them.
     */
    fun replay(file: RandomAccessFile, length: Long): Mp4Walker {
      val reader = Mp4Walker(null)
      val buffer = ByteArray(1024 * 1024)
      file.seek(0)
      var left = length
      while (left > 0) {
        val read = file.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
        if (read <= 0) break
        reader.feed(buffer, 0, read)
        left -= read
      }
      // From here on it writes.
      return Mp4Walker(file).also { it.takeOver(reader) }
    }

    /** The children of a box between [start] and [end]: (type, content start, content end). */
    private fun children(box: ByteArray, start: Int, end: Int): List<Triple<String, Int, Int>> {
      val list = mutableListOf<Triple<String, Int, Int>>()
      var at = start
      while (at + 8 <= end) {
        var size = be32(box, at)
        var headerSize = 8
        if (size == 1L) {
          size = be64(box, at + 8)
          headerSize = 16
        } else if (size == 0L) {
          size = (end - at).toLong()
        }
        if (size < headerSize || at + size > end) break
        list.add(Triple(String(box, at + 4, 4, Charsets.ISO_8859_1), at + headerSize, (at + size).toInt()))
        at += size.toInt()
      }
      return list
    }

    fun be32(b: ByteArray, at: Int): Long =
      ((b[at].toLong() and 0xFF) shl 24) or ((b[at + 1].toLong() and 0xFF) shl 16) or
        ((b[at + 2].toLong() and 0xFF) shl 8) or (b[at + 3].toLong() and 0xFF)

    fun be64(b: ByteArray, at: Int): Long = (be32(b, at) shl 32) or be32(b, at + 4)

    fun putBe32(b: ByteArray, at: Int, v: Long) {
      b[at] = (v shr 24).toByte()
      b[at + 1] = (v shr 16).toByte()
      b[at + 2] = (v shr 8).toByte()
      b[at + 3] = v.toByte()
    }

    fun putBe64(b: ByteArray, at: Int, v: Long) {
      putBe32(b, at, v shr 32)
      putBe32(b, at + 4, v)
    }
  }

  /** Carries on from what [other] read back. */
  private fun takeOver(other: Mp4Walker) {
    serverBytes = other.serverBytes
    localBytes = other.localBytes
    gapOffset = other.gapOffset
    videoTrack = other.videoTrack
    timescale = other.timescale
    fragments.addAll(other.fragments)
    fragmentsEnd = other.fragmentsEnd
    trexDuration = other.trexDuration
    other.header.copyInto(header)
    headerHave = other.headerHave
    boxType = other.boxType
    boxStart = other.boxStart
    boxRemaining = other.boxRemaining
    boxBytes = other.boxBytes
    boxHave = other.boxHave
    replayGap = other.replayGap
    firstTime = other.firstTime
    defaults.putAll(other.defaults)
  }
}
