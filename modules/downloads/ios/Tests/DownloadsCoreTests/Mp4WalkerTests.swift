import XCTest

@testable import DownloadsCore

/// Android's fixtures (a made-up 10 s film; its Mp4WalkerTest says how they were made).
func fixture(_ name: String) throws -> Data {
  let android = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../../android/src/test/resources").standardizedFileURL
  return try Data(contentsOf: android.appendingPathComponent(name))
}

func temporaryFolder() throws -> URL {
  let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  return folder
}

final class Mp4WalkerTests: XCTestCase {
  private var folder: URL!

  override func setUpWithError() throws { folder = try temporaryFolder() }
  override func tearDown() { try? FileManager.default.removeItem(at: folder) }

  private func handle(_ name: String) throws -> FileHandle {
    let url = folder.appendingPathComponent(name)
    if !FileManager.default.fileExists(atPath: url.path) { try Data().write(to: url) }
    return try FileHandle(forUpdating: url)
  }

  private func read(_ name: String) throws -> Data { try Data(contentsOf: folder.appendingPathComponent(name)) }

  /// Feeds bytes in pieces of 1 to `most` (boxes split anywhere).
  private func feed(_ walker: Mp4Walker, _ bytes: Data, from: Int = 0, most: Int) throws {
    var at = from
    while at < bytes.count {
      let n = min(bytes.count - at, Int.random(in: 1...most))
      try walker.feed(bytes[at..<at + n])
      at += n
    }
  }

  func testWritesTheServersBytesAndCountsTheFilm() throws {
    let source = try fixture("fragmented.mp4")
    let walker = Mp4Walker(writing: try handle("a"))
    try feed(walker, source, most: 3000)
    XCTAssertEqual(walker.bytes, Int64(source.count))
    XCTAssertEqual(walker.seconds, 10, accuracy: 0.05)
    XCTAssertEqual(try read("a"), source)
  }

  func testMakesANormalMp4() throws {
    let source = [UInt8](try fixture("fragmented.mp4"))
    let walker = Mp4Walker(writing: try handle("a"))
    try feed(walker, Data(source), most: 70_000)
    try walker.finish()
    let b = [UInt8](try read("a"))
    let boxes = b.children(0, b.count)
    XCTAssertEqual(Set(boxes.map(\.0)), ["ftyp", "free", "mdat", "moov"])
    XCTAssertEqual(boxes.last?.0, "moov")
    XCTAssertEqual(boxes.last?.2, b.count)
    let media = boxes.filter { $0.0 == "mdat" }
    // The film itself did not move.
    for (_, s, e) in media { XCTAssertEqual(b[s..<e], source[s..<e]) }

    /// The box at a path of types, from a box's content.
    func find(_ path: [String], _ s: Int, _ e: Int) -> (Int, Int)? {
      guard let (_, s, e) = b.children(s, e).first(where: { $0.0 == path[0] }) else { return nil }
      return path.count == 1 ? (s, e) : find(Array(path.dropFirst()), s, e)
    }
    let (_, s, e) = boxes.last!
    XCTAssertNil(find(["mvex"], s, e))
    XCTAssertEqual(Double(b.u32(find(["mvhd"], s, e)!.0 + 16)) / 1000, 10, accuracy: 0.1)
    let traks = b.children(s, e).filter { $0.0 == "trak" }
    XCTAssertEqual(traks.count, 3)
    var ranges: [Range<Int>] = []
    for (i, (_, s, e)) in traks.enumerated() {
      let (ts, te) = find(["mdia", "minf", "stbl"], s, e)!
      let sizes = find(["stsz"], ts, te)!.0
      let count = Int(b.u32(sizes + 8))
      let times = find(["stts"], ts, te)!.0
      XCTAssertEqual((0..<Int(b.u32(times + 4))).reduce(0) { $0 + Int(b.u32(times + 8 + 8 * $1)) }, count)
      // Only the video has keyframes, one each second.
      XCTAssertEqual(find(["stss"], ts, te).map { b.u32($0.0 + 4) }, i == 0 ? 10 : nil)
      // Each chunk's samples, from its place on.
      let places = find(["co64"], ts, te)!.0
      let perChunk = find(["stsc"], ts, te)!.0
      let runs = (0..<Int(b.u32(perChunk + 4))).map { (Int(b.u32(perChunk + 8 + 12 * $0)), Int(b.u32(perChunk + 12 + 12 * $0))) }
      var sample = 0
      for chunk in 1...Int(b.u32(places + 4)) {
        let from = Int(b.i64(places + 8 * chunk))
        let n = runs.last { $0.0 <= chunk }!.1
        let length = (sample..<sample + n).reduce(0) { $0 + Int(b.u32(sizes + 12 + 4 * $1)) }
        ranges.append(from..<from + length)
        sample += n
      }
      XCTAssertEqual(sample, count)
    }
    // Together they are all of the media, once.
    ranges.sort { $0.lowerBound < $1.lowerBound }
    var joined: [Range<Int>] = []
    for range in ranges {
      if let last = joined.last, last.upperBound == range.lowerBound { joined[joined.count - 1] = last.lowerBound..<range.upperBound } else { joined.append(range) }
    }
    XCTAssertEqual(joined, media.map { $0.1..<$0.2 })
  }

  func testAFileLeftHalfwayIsNotReadBack() throws {
    let source = try fixture("fragmented.mp4")
    let moov = try XCTUnwrap([UInt8](source).children(0, source.count).first { $0.0 == "moov" }).1 - 8
    let file = try handle("a")
    try file.write(contentsOf: source)
    try file.seek(toOffset: UInt64(moov + 4))
    try file.write(contentsOf: Data("free".utf8))
    XCTAssertThrowsError(try Mp4Walker(replaying: file, length: Int64(source.count)))
  }

  func testCarriesOnFromWhatIsOnThePhone() throws {
    let source = try fixture("fragmented.mp4")
    let whole = Mp4Walker(writing: try handle("whole"))
    try whole.feed(source)
    try whole.finish()
    let expected = try read("whole")
    // Stopped at many places, mid-box, mid-header and right after the header among them; read back, then the rest.
    for cut in [5, 30, 600, 1803, 1810, 20_000, 51_234, source.count - 3] + (0..<20).map({ _ in Int.random(in: 1..<source.count) }) {
      let first = Mp4Walker(writing: try handle("\(cut)"))
      try first.feed(source[..<cut])
      let walker = try Mp4Walker(replaying: try handle("\(cut)"), length: first.bytes)
      XCTAssertEqual(walker.bytes, Int64(cut), "cut at \(cut)")
      try feed(walker, source, from: cut, most: 5000)
      try walker.finish()
      XCTAssertEqual(try read("\(cut)"), expected, "cut at \(cut)")
    }
  }
}
