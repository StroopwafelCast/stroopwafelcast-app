import XCTest

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import DownloadsCore

/// Stands in for the server: each request gets the next answer (the last one again when there are no more).
final class FakeServer: URLProtocol {
  struct Answer {
    var status = 200
    var headers: [String: String] = [:]
    var body = Data()
    /// The connection drops after the body.
    var drops = false
    /// The answer never ends (until it is cancelled).
    var hangs = false
  }

  nonisolated(unsafe) static var answer: (URLRequest, Int) -> Answer = { _, _ in Answer() }
  nonisolated(unsafe) static var requests: [URLRequest] = []
  private static let lock = NSLock()

  static func start(_ answer: @escaping (URLRequest, Int) -> Answer) -> URLSessionConfiguration {
    self.answer = answer
    requests = []
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [FakeServer.self]
    return configuration
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}

  override func startLoading() {
    Self.lock.lock()
    Self.requests.append(request)
    let answer = Self.answer(request, Self.requests.count)
    Self.lock.unlock()
    let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: "HTTP/1.1", headerFields: answer.headers)!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    var at = 0
    while at < answer.body.count {
      let n = min(7000, answer.body.count - at)
      client?.urlProtocol(self, didLoad: answer.body.subdata(in: at..<at + n))
      at += n
    }
    if answer.hangs { return }
    if answer.drops {
      // A moment later, as on a network: a Mac throws away what it has not handed over when the connection fails.
      Thread.sleep(forTimeInterval: 0.2)
      client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
    } else {
      client?.urlProtocolDidFinishLoading(self)
    }
  }
}

final class TransferRunnerTests: XCTestCase {
  private var folder: URL!
  private var store: TransferStore!
  private let film = try! fixture("fragmented.mp4")

  override func setUpWithError() throws {
    folder = try temporaryFolder()
    store = TransferStore(file: folder.appendingPathComponent("transfers.json"))
  }

  override func tearDown() { try? FileManager.default.removeItem(at: folder) }

  private func add(_ key: String = "film", growing: Bool = true, metered: Bool = false) {
    store.put(
      Transfer(key: key, url: "http://server.test/\(key)", headers: ["Authorization": "Bearer made-up"], fileName: "\(key).mp4", title: key, growing: growing, duration: 10),
      metered: metered)
  }

  private func runner(_ configuration: URLSessionConfiguration, onMetered: Bool = false) -> TransferRunner {
    TransferRunner(store: store, folder: folder, retryAfter: 0.01, configuration: configuration, onMetered: { onMetered }, onProgress: {})
  }

  /// Runs to the end, at most 10 s.
  private func run(_ runner: TransferRunner) async {
    let late = Task { try await Task.sleep(nanoseconds: 10_000_000_000); runner.stop(); XCTFail("Took too long") }
    await runner.run()
    late.cancel()
  }

  private func from(_ request: URLRequest) -> Int {
    Int(URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!.queryItems!.first { $0.name == "from" }!.value!)!
  }

  private func headers(_ state: String, _ attempt: String = "a1", length: Int? = nil) -> [String: String] {
    var headers = ["X-StroopwafelCast-Download-State": state, "X-StroopwafelCast-Download-Attempt": attempt]
    if let length { headers["X-StroopwafelCast-Download-Length"] = "\(length)" }
    return headers
  }

  private func growing(_ request: URLRequest, upTo: Int, drops: Bool = false) -> FakeServer.Answer {
    let from = from(request)
    let ready = upTo == film.count
    return .init(headers: headers(ready ? "Ready" : "Converting", length: ready ? film.count : nil), body: film.subdata(in: from..<max(from, upTo)), drops: drops)
  }

  private func expectFilm(_ key: String = "film", file: StaticString = #filePath, line: UInt = #line) throws {
    XCTAssertEqual(store.get(key)?.status, .done, "\(String(describing: store.get(key)))", file: file, line: line)
    XCTAssertEqual(store.get(key)?.seconds ?? 0, 10, accuracy: 0.05, file: file, line: line)
    let walked = folder.appendingPathComponent("expected")
    try Data().write(to: walked)
    let walker = Mp4Walker(writing: try FileHandle(forUpdating: walked))
    try walker.feed(film)
    try walker.finish()
    XCTAssertEqual(try Data(contentsOf: folder.appendingPathComponent("\(key).mp4")), try Data(contentsOf: walked), file: file, line: line)
    XCTAssertFalse(FileManager.default.fileExists(atPath: folder.appendingPathComponent("\(key).mp4.part").path), file: file, line: line)
  }

  func testFetchesAConversionWhileItGrows() async throws {
    add()
    await run(runner(FakeServer.start { [self] request, n in
      switch n {
      case 1: return .init(status: 204, headers: headers("Queued"))
      case 2: return growing(request, upTo: 900)
      case 3: return growing(request, upTo: 30_000, drops: true)
      case 4: return .init(status: 503)
      default: return growing(request, upTo: film.count)
      }
    }))
    try expectFilm()
    XCTAssertEqual(FakeServer.requests.map { $0.value(forHTTPHeaderField: "Authorization") }, Array(repeating: "Bearer made-up", count: 5))
    XCTAssertEqual(from(FakeServer.requests[2]), 900)
  }

  func testStartsOverWithAnotherAttempt() async throws {
    add()
    await run(runner(FakeServer.start { [self] request, n in
      if n == 1 { return .init(headers: headers("Converting", "a1"), body: Data(film.prefix(1803)) + Data(repeating: 0, count: 3)) }
      return .init(headers: headers("Ready", "a2", length: film.count), body: film.subdata(in: from(request)..<film.count))
    }))
    try expectFilm()
    XCTAssertEqual(FakeServer.requests.map(from), [0, 1806, 0])
  }

  func testFailsWithWhatTheServerSays() async throws {
    for (status, code, message) in [(404, "gone", nil), (401, "auth", nil), (409, "failed", "It could not be converted.")] as [(Int, String, String?)] {
      add("film\(status)")
      await run(runner(FakeServer.start { _, _ in .init(status: status, body: Data((message ?? "").utf8)) }))
      let t = try XCTUnwrap(store.get("film\(status)"))
      XCTAssertEqual(t.status, .failed)
      XCTAssertEqual(t.code, code)
      XCTAssertEqual(t.error, message)
    }
  }

  func testGoesOnAfterAStop() async throws {
    add()
    let first = runner(FakeServer.start { [self] request, _ in
      var answer = growing(request, upTo: 40_000)
      answer.hangs = true
      return answer
    })
    let running = Task { await first.run() }
    while (store.get("film")?.bytes ?? 0) == 0 { try await Task.sleep(nanoseconds: 5_000_000) }
    first.stop()
    await running.value
    let saved = try XCTUnwrap(store.get("film"))
    XCTAssertEqual(saved.status, .waiting)

    // As after a restart: the list comes from the file.
    store = TransferStore(file: folder.appendingPathComponent("transfers.json"))
    XCTAssertEqual(store.get("film"), saved)
    await run(runner(FakeServer.start { [self] request, _ in growing(request, upTo: film.count) }))
    try expectFilm()
    XCTAssertEqual(from(FakeServer.requests[0]), Int(saved.bytes))
  }

  func testFetchesAFileAsItIsInParts() async throws {
    add(growing: false)
    await run(runner(FakeServer.start { [self] request, n in
      if n == 1 { return .init(headers: ["Content-Length": "\(film.count)"], body: film.prefix(20_000), drops: true) }
      guard let range = request.value(forHTTPHeaderField: "Range"), let at = Int(range.dropFirst("bytes=".count).dropLast()) else {
        return .init(status: 404)
      }
      return .init(status: 206, headers: ["Content-Range": "bytes \(at)-\(film.count - 1)/\(film.count)"], body: film.subdata(in: at..<film.count))
    }))
    XCTAssertEqual(store.get("film")?.status, .done, "\(FakeServer.requests.map { $0.allHTTPHeaderFields ?? [:] })")
    XCTAssertEqual(try Data(contentsOf: folder.appendingPathComponent("film.mp4")), film)
    XCTAssertEqual(FakeServer.requests.last?.value(forHTTPHeaderField: "Range"), "bytes=20000-")
  }

  func testOnMobileDataOnlyWhatMayUseIt() async throws {
    add("later")
    add("now", metered: true)
    let runner = runner(FakeServer.start { [self] request, _ in growing(request, upTo: film.count) }, onMetered: true)
    let running = Task { await runner.run() }
    while store.get("now")?.status != .done { try await Task.sleep(nanoseconds: 5_000_000) }
    runner.stop()
    await running.value
    XCTAssertEqual(store.get("later")?.status, .waiting)
    XCTAssertEqual(FakeServer.requests.count, 1)
    try expectFilm("now")
  }

  func testACancelledOneEndsAndTheNextGoesOn() async throws {
    add("gone")
    add("next")
    let runner = runner(FakeServer.start { [self] request, _ in
      if request.url!.path == "/gone" { store.remove("gone") }
      return growing(request, upTo: film.count)
    })
    await run(runner)
    XCTAssertNil(store.get("gone"))
    try expectFilm("next")
  }
}
