import Foundation

/**
 * Follows a fragmented MP4 as its bytes arrive from the server (a download's conversion, the server's
 * docs/downloads.md) and writes them to the phone's file. Box headers are read as they come (a box may be split between
 * two answers); `moov` and each `moof` are read whole (small), `mdat` is skipped. From them: how much of the film is on
 * the phone (`seconds`), and where every sample is.
 *
 * Once the file is complete, `finish` makes a normal MP4 of it, in place: a `moov` with every sample at the end, and the
 * fragments' headers renamed to `free`. Android's Mp4Walker.kt writes a segment index instead, which its player needs.
 * AVPlayer reads that index too, but does not open every fragmented HEVC film, with or without it.
 */
final class Mp4Walker {
  struct Broken: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
  }

  private struct Sample {
    var duration: UInt32
    var size: UInt32
    /// From its decode time to when it is shown.
    var offset: Int32
    var sync: Bool
  }

  private struct Track {
    /// Its whole `trak`.
    var box: [UInt8]
    var timescale: UInt32
    var video: Bool
    /// From `trex`: duration, size, flags.
    var defaults: (UInt32, UInt32, UInt32) = (0, 0, 0)
    var samples: [Sample] = []
    /// Where each run of samples starts in the file, and how many it has.
    var chunks: [(Int64, Int)] = []
    /// The first sample's decode time, and the end of the last one.
    var start: Int64 = 0
    var end: Int64 = 0
  }

  private let file: FileHandle
  /// Reading back what is on the phone: nothing is written.
  private var replaying = false

  /// Bytes of the server's file taken so far, which is what the phone's file has.
  private(set) var bytes: Int64 = 0
  private var moov: [UInt8] = []
  private var tracks: [UInt32: Track] = [:]
  private var videoTrack: UInt32 = 0
  /// The boxes to rename at the end: `moov` first, then each `moof` (and an `mfra`).
  private var headers: [Int64] = []

  // The box being read: its header so far, or (once known) its type, start and how much of it is still to come.
  private var header: [UInt8] = []
  private var type = ""
  private var start: Int64 = 0
  private var remaining: Int64 = 0
  /// The whole box, for `moov` and `moof`.
  private var box: [UInt8]?

  /// Writes the server's bytes into `file` from its start.
  init(writing file: FileHandle) {
    self.file = file
  }

  /**
   * Reads back the first `length` bytes of the phone's file, to carry on writing after them: only the headers. The film
   * itself is gigabytes, and reading that kept all of it in memory until iOS ended the app.
   */
  init(replaying file: FileHandle, length: Int64) throws {
    self.file = file
    replaying = true
    guard try file.seekToEnd() >= UInt64(length) else { throw Broken("The file is too short") }
    while bytes < length {
      if remaining > 0, box == nil {
        let skipped = min(remaining, length - bytes)
        bytes += skipped
        remaining -= skipped
        if remaining == 0 { try endBox() }
        continue
      }
      // The rest of a box that is read whole, or of a box's header (8 bytes, or 16 for a 64-bit size).
      let wanted = remaining > 0 ? remaining : Int64((header.count < 8 ? 8 : 16) - header.count)
      try autoreleasepool {
        try file.seek(toOffset: UInt64(bytes))
        guard let data = try file.read(upToCount: Int(min(wanted, length - bytes))), !data.isEmpty else { throw Broken("The file is too short") }
        try feed(data)
      }
    }
    replaying = false
  }

  /// Seconds of the film on the phone: the video in the fragments so far.
  var seconds: Double {
    guard let video = tracks[videoTrack] else { return 0 }
    return Double(video.end - video.start) / Double(video.timescale)
  }

  /// Takes the next bytes of the server's file: writes them and follows the boxes.
  func feed(_ data: Data) throws {
    if data.isEmpty { return }
    if !replaying {
      try file.seek(toOffset: UInt64(bytes))
      try file.write(contentsOf: data)
    }
    var at = data.startIndex
    while at < data.endIndex {
      if remaining == 0 {
        // A box header: 8 bytes, or 16 for a 64-bit size.
        let need = (header.count >= 8 && header.u32(0) == 1 ? 16 : 8) - header.count
        let take = min(need, data.endIndex - at)
        header += data[at..<at + take]
        at += take
        if header.count < 8 || (header.count == 8 && header.u32(0) == 1) { continue }
        start = bytes + Int64(at - data.startIndex - header.count)
        try startBox()
      } else {
        let take = Int(min(remaining, Int64(data.endIndex - at)))
        box?.append(contentsOf: data[at..<at + take])
        at += take
        remaining -= Int64(take)
      }
      if remaining == 0 { try endBox() }
    }
    bytes += Int64(data.count)
  }

  private func startBox() throws {
    type = header.name(4)
    let size: Int64
    switch header.u32(0) {
    case 0: size = .max // to the end of the file (never in ffmpeg's fragmented output)
    case 1: size = header.i64(8)
    case let small: size = Int64(small)
    }
    guard size >= header.count else { throw Broken("Bad box size \(size) for \(type)") }
    remaining = size - Int64(header.count)
    if type == "moov" || type == "moof" {
      guard size <= 64 << 20 else { throw Broken("A \(type) box of \(size) bytes") }
      box = header
    } else {
      box = nil
    }
    header = []
  }

  private func endBox() throws {
    switch type {
    case "moov":
      moov = box!
      try readMoov(moov)
      headers.append(start)
    case "moof":
      if moov.isEmpty { throw Broken("The file has no header") }
      readMoof(box!)
      headers.append(start)
    case "mfra": headers.append(start)
    default: break
    }
    box = nil
  }

  // MARK: Reading the header and the fragments

  private func readMoov(_ b: [UInt8]) throws {
    for (type, s, e) in b.children(8, b.count) where type == "trak" {
      var track = Track(box: Array(b[(s - 8)..<e]), timescale: 0, video: false)
      var id: UInt32 = 0
      for (type, s, e) in b.children(s, e) {
        if type == "tkhd" { id = b.u32(s + (b[s] == 1 ? 20 : 12)) }
        guard type == "mdia" else { continue }
        for (type, s, _) in b.children(s, e) {
          if type == "mdhd" { track.timescale = b.u32(s + (b[s] == 1 ? 20 : 12)) }
          if type == "hdlr" { track.video = b.name(s + 8) == "vide" }
        }
      }
      if track.timescale == 0 { throw Broken("A track without a timescale") }
      if track.video, videoTrack == 0 { videoTrack = id }
      tracks[id] = track
    }
    if videoTrack == 0 { throw Broken("No video track in the header") }
    for (type, s, e) in b.children(8, b.count) where type == "mvex" {
      for (type, s, _) in b.children(s, e) where type == "trex" {
        tracks[b.u32(s + 4)]?.defaults = (b.u32(s + 12), b.u32(s + 16), b.u32(s + 20))
      }
    }
  }

  private func readMoof(_ b: [UInt8]) {
    for (type, s, e) in b.children(8, b.count) where type == "traf" {
      let parts = b.children(s, e)
      guard let tfhd = parts.first(where: { $0.0 == "tfhd" })?.1, let tfdt = parts.first(where: { $0.0 == "tfdt" })?.1 else { continue }
      let id = b.u32(tfhd + 4)
      guard var track = tracks.removeValue(forKey: id) else { continue } // taken out, so its samples are not copied
      defer { tracks[id] = track }

      let has = b.u32(tfhd)
      var (duration, size, flags) = track.defaults
      var at = tfhd + 8 + (has & 0x1 != 0 ? 8 : 0) + (has & 0x2 != 0 ? 4 : 0)
      func next() -> UInt32 { at += 4; return b.u32(at - 4) }
      if has & 0x8 != 0 { duration = next() }
      if has & 0x10 != 0 { size = next() }
      if has & 0x20 != 0 { flags = next() }

      let time = b[tfdt] == 1 ? b.i64(tfdt + 4) : Int64(b.u32(tfdt + 4))
      if let last = track.samples.indices.last {
        // A hole between two fragments: the last picture stays that long.
        track.samples[last].duration = UInt32(clamping: Int64(track.samples[last].duration) + time - track.end)
      } else {
        track.start = time
      }
      track.end = time

      for (type, s, _) in parts where type == "trun" {
        let has = b.u32(s)
        let count = Int(b.u32(s + 4))
        at = s + 8
        // The data's place is told from the moof's start (default-base-is-moof).
        track.chunks.append((start + (has & 0x1 != 0 ? Int64(Int32(bitPattern: next())) : Int64(b.count + 8)), count))
        let first = has & 0x4 != 0 ? next() : flags
        for i in 0..<count {
          let d = has & 0x100 != 0 ? next() : duration
          let z = has & 0x200 != 0 ? next() : size
          let f = has & 0x400 != 0 ? next() : i == 0 ? first : flags
          let o = has & 0x800 != 0 ? Int32(bitPattern: next()) : 0
          track.samples.append(Sample(duration: d, size: z, offset: o, sync: f & 0x10000 == 0))
          track.end += Int64(d)
        }
      }
    }
  }

  // MARK: The normal MP4

  /**
   * Makes the complete file a normal MP4. The old `moov` is renamed before the fragments: a file left halfway then has
   * no header when it is read back, and is fetched again rather than taken for a shorter film.
   */
  func finish() throws {
    if moov.isEmpty { throw Broken("The file has no header") }
    guard let film = tracks[videoTrack], !film.samples.isEmpty else { throw Broken("The file has no fragments") }
    try file.seek(toOffset: UInt64(bytes))
    try file.write(contentsOf: Data(plainMoov()))
    try file.synchronize()
    for at in headers {
      try autoreleasepool {
        try file.seek(toOffset: UInt64(at + 4))
        try file.write(contentsOf: Data("free".utf8))
      }
    }
  }

  private func plainMoov() -> [UInt8] {
    var scale: Int64 = 1000
    for (type, s, _) in moov.children(8, moov.count) where type == "mvhd" { scale = Int64(moov.u32(s + (moov[s] == 1 ? 20 : 12))) }
    var longest: Int64 = 0
    var traks: [UInt8] = []
    for (_, track) in tracks.sorted(by: { $0.key < $1.key }) where !track.samples.isEmpty {
      let (trak, length) = plainTrak(track, scale)
      traks += trak
      longest = max(longest, length)
    }
    var content: [UInt8] = []
    for (type, s, e) in moov.children(8, moov.count) {
      switch type {
      case "mvhd": content += withDuration(moov[(s - 8)..<e], longest, at: 16)
      case "trak":
        content += traks // all of them in the first one's place
        traks = []
      case "mvex": break
      default: content += moov[(s - 8)..<e]
      }
    }
    return Self.box("moov", content)
  }

  /// A track's `trak` with its durations, edit list and sample tables, and its length in the film's timescale.
  private func plainTrak(_ track: Track, _ scale: Int64) -> ([UInt8], Int64) {
    let b = track.box
    let media = track.samples.reduce(0) { $0 + Int64($1.duration) }
    let (edits, length) = edits(track, media, scale)

    func rebuilt(_ start: Int, _ end: Int) -> [UInt8] {
      var out: [UInt8] = []
      for (type, s, e) in b.children(start, end) {
        switch type {
        case "tkhd": out += withDuration(b[(s - 8)..<e], length, at: 20) + edits
        case "edts": break
        case "mdhd": out += withDuration(b[(s - 8)..<e], media, at: 16)
        case "mdia", "minf": out += Self.box(type, rebuilt(s, e))
        case "stbl":
          let description = b.children(s, e).first { $0.0 == "stsd" }.map { Array(b[($0.1 - 8)..<$0.2]) } ?? []
          out += Self.box("stbl", description + tables(track))
        default: out += b[(s - 8)..<e]
        }
      }
      return out
    }
    return (Self.box("trak", rebuilt(8, b.count)), length)
  }

  /**
   * The edit list: where the track starts in the film, and what of it is shown. The fragmented file's last edit has no
   * length (it was not known), and a first fragment that does not start at 0 is an empty edit here.
   */
  private func edits(_ track: Track, _ media: Int64, _ scale: Int64) -> ([UInt8], Int64) {
    let b = track.box
    let timescale = Int64(track.timescale)
    var list: [(length: Int64, from: Int64)] = []
    for (type, s, e) in b.children(8, b.count) where type == "edts" {
      for (type, s, _) in b.children(s, e) where type == "elst" {
        for i in 0..<Int(b.u32(s + 4)) {
          if b[s] == 1 { list.append((b.i64(s + 8 + 20 * i), b.i64(s + 16 + 20 * i))) } else {
            list.append((Int64(b.u32(s + 8 + 12 * i)), Int64(Int32(bitPattern: b.u32(s + 12 + 12 * i)))))
          }
        }
      }
    }
    if list.last.map({ $0.from < 0 }) ?? true { list.append((0, 0)) }
    // To when the last picture ends: later than the last one decoded, with B-frames.
    var (time, shown): (Int64, Int64) = (0, media)
    for sample in track.samples {
      shown = max(shown, time + Int64(sample.offset) + Int64(sample.duration))
      time += Int64(sample.duration)
    }
    list[list.count - 1].length = max(0, shown - list[list.count - 1].from) * scale / timescale
    if track.start > 0 { list.insert((track.start * scale / timescale, -1), at: 0) }

    var elst: [UInt8] = []
    elst.add(1 << 24) // version 1
    elst.add(UInt32(list.count))
    for edit in list {
      elst.add64(edit.length)
      elst.add64(edit.from)
      elst.add(1 << 16) // plays at its own speed
    }
    return (Self.box("edts", Self.box("elst", elst)), list.reduce(0) { $0 + $1.length })
  }

  private func tables(_ track: Track) -> [UInt8] {
    /// A table of (how many in a row, value).
    func runs(_ type: String, _ version: UInt32, _ value: (Sample) -> UInt32) -> [UInt8] {
      var body: [UInt8] = []
      var (entries, count, last): (UInt32, UInt32, UInt32) = (0, 0, 0)
      func end() { if count > 0 { body.add(count); body.add(last); entries += 1 } }
      for sample in track.samples {
        let now = value(sample)
        if count > 0, now == last { count += 1; continue }
        end()
        (count, last) = (1, now)
      }
      end()
      return table(type, version, entries, body)
    }
    func table(_ type: String, _ version: UInt32, _ entries: UInt32, _ body: [UInt8]) -> [UInt8] {
      var head: [UInt8] = []
      head.add(version << 24)
      head.add(entries)
      return Self.box(type, head + body)
    }

    var out = runs("stts", 0) { $0.duration }
    if track.samples.contains(where: { $0.offset != 0 }) {
      out += runs("ctts", track.samples.contains { $0.offset < 0 } ? 1 : 0) { UInt32(bitPattern: $0.offset) }
    }
    if track.samples.contains(where: { !$0.sync }) {
      var (entries, body): (UInt32, [UInt8]) = (0, [])
      for (i, sample) in track.samples.enumerated() where sample.sync { body.add(UInt32(i + 1)); entries += 1 }
      out += table("stss", 0, entries, body)
    }
    var (entries, last, chunks): (UInt32, Int, [UInt8]) = (0, -1, [])
    for (i, chunk) in track.chunks.enumerated() where chunk.1 != last {
      chunks.add(UInt32(i + 1)) // from this chunk on: samples in each, described by the first stsd entry
      chunks.add(UInt32(chunk.1))
      chunks.add(1)
      entries += 1
      last = chunk.1
    }
    out += table("stsc", 0, entries, chunks)
    var sizes: [UInt8] = []
    sizes.reserveCapacity(4 * track.samples.count + 8)
    sizes.add(UInt32(track.samples.count))
    for sample in track.samples { sizes.add(sample.size) }
    out += table("stsz", 0, 0, sizes) // 0: each has its own size
    var places: [UInt8] = []
    for chunk in track.chunks { places.add64(chunk.0) }
    return out + table("co64", 0, UInt32(track.chunks.count), places)
  }

  /// A header box with its duration, which comes `at` bytes into its content (8 more in version 1, where it is 64-bit).
  private func withDuration(_ slice: ArraySlice<UInt8>, _ duration: Int64, at: Int) -> [UInt8] {
    var b = Array(slice)
    if b[8] == 1 {
      b.put(UInt32(truncatingIfNeeded: duration >> 32), 8 + at + 8)
      b.put(UInt32(truncatingIfNeeded: duration), 8 + at + 12)
    } else {
      b.put(UInt32(clamping: duration), 8 + at)
    }
    return b
  }

  private static func box(_ type: String, _ content: [UInt8]) -> [UInt8] {
    var b: [UInt8] = []
    b.reserveCapacity(content.count + 8)
    b.add(UInt32(content.count + 8))
    return b + Array(type.utf8) + content
  }
}

#if !canImport(ObjectiveC)
/// Only Apple's systems keep objects until a pool ends; the tests also run on Linux.
func autoreleasepool<T>(invoking body: () throws -> T) rethrows -> T { try body() }
#endif

/// Big-endian numbers and the boxes in a box.
extension [UInt8] {
  func u32(_ at: Int) -> UInt32 {
    UInt32(self[at]) << 24 | UInt32(self[at + 1]) << 16 | UInt32(self[at + 2]) << 8 | UInt32(self[at + 3])
  }

  func i64(_ at: Int) -> Int64 { Int64(bitPattern: UInt64(u32(at)) << 32 | UInt64(u32(at + 4))) }

  func name(_ at: Int) -> String { String(decoding: self[at..<at + 4], as: UTF8.self) }

  mutating func put(_ value: UInt32, _ at: Int) {
    for i in 0..<4 { self[at + i] = UInt8(truncatingIfNeeded: value >> (24 - 8 * i)) }
  }

  mutating func add(_ value: UInt32) {
    append(UInt8(truncatingIfNeeded: value >> 24))
    append(UInt8(truncatingIfNeeded: value >> 16))
    append(UInt8(truncatingIfNeeded: value >> 8))
    append(UInt8(truncatingIfNeeded: value))
  }

  mutating func add64(_ value: Int64) {
    add(UInt32(truncatingIfNeeded: value >> 32))
    add(UInt32(truncatingIfNeeded: value))
  }

  /// The boxes between two places: (type, content start, content end).
  func children(_ start: Int, _ end: Int) -> [(String, Int, Int)] {
    var list: [(String, Int, Int)] = []
    var at = start
    while at + 8 <= end {
      let size = Int(u32(at)) // none of the boxes in a moov or moof is larger than 4 GB
      if size < 8 || size > end - at { break }
      list.append((name(at + 4), at + 8, at + size))
      at += size
    }
    return list
  }
}
