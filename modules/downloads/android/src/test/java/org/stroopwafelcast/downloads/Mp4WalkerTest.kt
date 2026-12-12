package org.stroopwafelcast.downloads

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.RandomAccessFile
import kotlin.random.Random

/**
 * The fixtures are a made-up 10 s film (test pattern, 160×90, a keyframe every second, two mono AAC tracks):
 * `fragmented.mp4` as the server writes a download (fragments on keyframes, no index), `ffmpeg-index.mp4` the same with
 * ffmpeg's own index in front (`global_sidx`), which the index written here has to match.
 */
class Mp4WalkerTest {
  private fun fixture(name: String): ByteArray = javaClass.classLoader!!.getResourceAsStream(name)!!.use { it.readBytes() }

  private fun temp(): File = File.createTempFile("walker", ".mp4").apply { deleteOnExit() }

  /** Feeds [bytes] to a walker writing [file] in pieces of 1 to [most] bytes (boxes split anywhere). */
  private fun feed(walker: Mp4Walker, bytes: ByteArray, from: Int, to: Int, most: Int, random: Random) {
    var at = from
    while (at < to) {
      val n = minOf(to - at, 1 + random.nextInt(most))
      walker.feed(bytes, at, n)
      at += n
    }
  }

  private data class Box(val type: String, val offset: Long, val size: Long)

  private fun boxes(bytes: ByteArray): List<Box> {
    val list = mutableListOf<Box>()
    var at = 0L
    while (at < bytes.size) {
      val size = Mp4Walker.be32(bytes, at.toInt())
      list.add(Box(String(bytes, at.toInt() + 4, 4, Charsets.ISO_8859_1), at, size))
      at += size
    }
    return list
  }

  /** The first `sidx`'s entries: (referenced size, duration, SAP word), and its timescale. */
  private fun sidx(bytes: ByteArray): Pair<Long, List<Triple<Long, Long, Long>>> {
    val box = boxes(bytes).first { it.type == "sidx" }
    val at = box.offset.toInt()
    val version = bytes[at + 8].toInt()
    val timescale = Mp4Walker.be32(bytes, at + 16)
    val countAt = at + 20 + if (version == 1) 16 else 8
    val count = ((bytes[countAt + 2].toInt() and 0xFF) shl 8) or (bytes[countAt + 3].toInt() and 0xFF)
    val entries = (0 until count).map { i ->
      val e = countAt + 4 + 12 * i
      Triple(Mp4Walker.be32(bytes, e) and 0x7FFFFFFF, Mp4Walker.be32(bytes, e + 4), Mp4Walker.be32(bytes, e + 8))
    }
    return Pair(timescale, entries)
  }

  @Test
  fun writes_the_file_with_a_gap_after_the_header_and_counts_the_film_on_the_phone() {
    val source = fixture("fragmented.mp4")
    val file = temp()
    RandomAccessFile(file, "rw").use { raf ->
      val walker = Mp4Walker.writing(raf)
      feed(walker, source, 0, source.size, 3000, Random(1))
      assertEquals(source.size.toLong(), walker.serverBytes)
      assertEquals(source.size.toLong() + Mp4Walker.GAP, walker.localBytes)
      assertEquals(10, walker.fragments.size)
      assertEquals(10.0, walker.seconds, 0.05)
    }
    val written = file.readBytes()
    val types = boxes(written).map { it.type }
    assertEquals(listOf("ftyp", "moov", "free", "moof", "mdat"), types.take(5))
    val moovEnd = boxes(source).first { it.type == "moov" }.let { it.offset + it.size }.toInt()
    // The server's bytes, the gap between them.
    assertArrayEquals(source.copyOfRange(0, moovEnd), written.copyOfRange(0, moovEnd))
    assertArrayEquals(source.copyOfRange(moovEnd, source.size), written.copyOfRange(moovEnd + Mp4Walker.GAP, written.size))
  }

  @Test
  fun the_index_in_the_gap_matches_ffmpegs_own() {
    val source = fixture("fragmented.mp4")
    val file = temp()
    RandomAccessFile(file, "rw").use { raf ->
      val walker = Mp4Walker.writing(raf)
      feed(walker, source, 0, source.size, 70_000, Random(2))
      walker.writeIndex(raf)
    }
    val written = file.readBytes()
    val list = boxes(written)
    assertEquals(listOf("ftyp", "moov", "sidx", "free", "moof"), list.take(5).map { it.type })
    assertEquals(Mp4Walker.GAP.toLong(), list[2].size + list[3].size) // the gap, now the index and the rest
    val (scale, mine) = sidx(written)
    val (ffmpegScale, ffmpegs) = sidx(fixture("ffmpeg-index.mp4"))
    assertEquals(ffmpegScale, scale)
    assertEquals(ffmpegs.map { it.second }, mine.map { it.second }) // durations
    assertEquals(ffmpegs.map { it.first }, mine.map { it.first }) // sizes: each moof to the next (the last to its mdat's end)
    assertTrue(mine.all { it.third == 0x80000000L }) // each starts on a keyframe
    // first_offset: from the end of the index past the rest of the gap, to the first fragment.
    val sidx = list[2]
    val firstOffset = Mp4Walker.be64(written, sidx.offset.toInt() + 28)
    assertEquals(list[4].offset, sidx.offset + sidx.size + firstOffset)
  }

  @Test
  fun carries_on_from_what_is_on_the_phone_after_a_restart() {
    val source = fixture("fragmented.mp4")
    val whole = temp()
    RandomAccessFile(whole, "rw").use { raf ->
      val walker = Mp4Walker.writing(raf)
      walker.feed(source)
      walker.writeIndex(raf)
    }
    // Stopped at many places, mid-box, mid-header and right after the header among them; read back, then the rest.
    val random = Random(3)
    val cuts = listOf(5, 30, 600, 1803, 1810, 20_000, 51_234, source.size - 3) + List(20) { 1 + random.nextInt(source.size - 1) }
    for (cut in cuts) {
      val file = temp()
      val saved: Long
      RandomAccessFile(file, "rw").use { raf ->
        val walker = Mp4Walker.writing(raf)
        walker.feed(source, 0, cut)
        saved = walker.localBytes
      }
      RandomAccessFile(file, "rw").use { raf ->
        val walker = Mp4Walker.replay(raf, saved)
        assertEquals("cut at $cut", cut.toLong(), walker.serverBytes)
        feed(walker, source, cut, source.size, 5000, random)
        walker.writeIndex(raf)
      }
      assertArrayEquals("cut at $cut", whole.readBytes(), file.readBytes())
    }
  }
}
