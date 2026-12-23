import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/**
 * Carries out the transfers one at a time, in order, until none is left or it is stopped: it carries on from where it
 * got to next time. The same steps as Android's TransferRunner.kt.
 *
 * - **Growing** (a conversion, the server's docs/downloads.md): `?from=N` again and again. Each answer sends what
 *   ffmpeg has written and what it writes next, then ends; the state and attempt come in headers. Another attempt means
 *   other bytes: it starts over. Ready and every byte here: `Mp4Walker` makes a normal MP4 of it and the file moves
 *   into place.
 * - **Whole** (the original as it is): `Range: bytes=N-` until the size the server says.
 *
 * A dropped connection is tried again after 2, 4… up to 60 s; 404 (no such conversion: the app asks for it again), 401
 * and 403 (signed out), 409 (the conversion failed) and a full phone end the transfer as failed.
 */
final class TransferRunner: @unchecked Sendable {
  private let store: TransferStore
  private let folder: URL
  /// Whether the phone is on mobile data now.
  private let onMetered: @Sendable () -> Bool
  /// Called about once a second while it works, and at each transfer's end.
  private let onProgress: @Sendable () -> Void
  /// Seconds before the first try again (tests make it short).
  private let retryAfter: Double
  private let http: Http
  private let lock = NSLock()
  private var isStopped = false
  private var lastSave = Date.distantPast
  private var networkCheckedAt = Date.distantPast

  private enum Halt: Error {
    /// Stopped, or the transfer was cancelled.
    case stop
    /// On mobile data with a transfer that may not use it: it waits for Wi-Fi, the others go on.
    case waitWifi
    case gone(code: String, message: String?)
    case status(Int)
  }

  init(
    store: TransferStore, folder: URL, retryAfter: Double = 1, configuration: URLSessionConfiguration = .ephemeral,
    onMetered: @escaping @Sendable () -> Bool, onProgress: @escaping @Sendable () -> Void
  ) {
    http = Http(configuration)
    self.store = store
    self.folder = folder
    self.retryAfter = retryAfter
    self.onMetered = onMetered
    self.onProgress = onProgress
  }

  var stopped: Bool {
    lock.lock()
    defer { lock.unlock() }
    return isStopped
  }

  /// Stops soon (the current read is broken off); what is on the phone stays for next time.
  func stop() {
    lock.lock()
    isStopped = true
    lock.unlock()
    http.cancel()
  }

  /// Ends when every transfer is done or failed, or when it is stopped.
  func run() async {
    defer { http.close() }
    while !stopped {
      guard let t = store.next(onMetered: onMetered()) else {
        if !store.hasWork() { return }
        // Only ones waiting for Wi-Fi, on mobile data.
        await sleep(0.5)
        continue
      }
      store.update(t.key) { $0.status = .running; $0.waiting = nil }
      do {
        if t.growing { try await growing(t) } else { try await whole(t) }
      } catch Halt.stop {
        store.update(t.key) { if $0.status == .running { $0.status = .waiting } }
      } catch Halt.waitWifi {
        // "wifi" comes from the network as it is (DownloadsModule's query), not saved here.
        store.update(t.key) { if $0.status == .running { $0.status = .waiting; $0.waiting = nil } }
      } catch Halt.gone(let code, let message) {
        fail(t.key, code, message)
      } catch {
        if isFull(error) { fail(t.key, "space", nil) } else { fail(t.key, "failed", error.localizedDescription) }
      }
      onProgress()
    }
  }

  private func fail(_ key: String, _ code: String, _ message: String?) {
    store.update(key) {
      $0.status = .failed
      $0.code = code
      $0.error = message
      $0.waiting = nil
    }
  }

  // MARK: Growing: a conversion fetched while it is written

  private func growing(_ start: Transfer) async throws {
    let part = folder.appendingPathComponent(start.fileName + ".part")
    let file = try open(part)
    defer { try? file.close() }
    var t = start
    var walker = try resume(file, t)
    var failures = 0
    while true {
      try check(t.key)
      let from = walker.bytes
      guard let url = URL(string: t.url + (t.url.contains("?") ? "&" : "?") + "from=\(from)") else { throw Halt.gone(code: "failed", message: nil) }
      do {
        var length: Int64?
        var state: String?
        var message = Data()
        var restart = false
        let current = t
        let code = try await http.get(request(url, t)) { response in
          state = response.value(forHTTPHeaderField: "X-StroopwafelCast-Download-State")
          length = response.value(forHTTPHeaderField: "X-StroopwafelCast-Download-Length").flatMap { Int64($0) }
          guard response.statusCode == 200 || response.statusCode == 204 else { return true }
          let attempt = response.value(forHTTPHeaderField: "X-StroopwafelCast-Download-Attempt")
          if let attempt, attempt != current.attempt {
            // Another run of the conversion (the server restarted): its bytes do not go with what is here.
            self.store.update(current.key) { $0.attempt = attempt; $0.bytes = 0; $0.seconds = 0 }
            restart = from > 0
            if restart { return false }
          }
          self.store.update(current.key) {
            $0.waiting = response.statusCode == 204 || state == "Queued" ? "server" : nil
            if let length { $0.total = length }
          }
          return true
        } onData: { data, status in
          guard status == 200 else { message.append(data.prefix(300 - min(300, message.count))); return }
          try self.check(current.key)
          try walker.feed(data)
          try self.save(current.key, walker, length)
        }
        guard let now = store.get(t.key) else { throw Halt.stop }
        t = now
        if restart {
          try file.truncate(atOffset: 0)
          walker = Mp4Walker(writing: file)
          continue // asked from the wrong place
        }
        switch code {
        case 200:
          try save(t.key, walker, length, force: true)
          failures = 0
          if state == "Ready", let length, walker.bytes >= length {
            try walker.finish()
            try file.synchronize()
            try place(t, part)
            return
          }
        case 204: failures = 0 // nothing yet: the server waited already, ask again
        case 404: throw Halt.gone(code: "gone", message: nil)
        case 401, 403: throw Halt.gone(code: "auth", message: nil)
        case 409: throw Halt.gone(code: "failed", message: String(data: message, encoding: .utf8))
        case 416:
          try file.truncate(atOffset: 0)
          walker = Mp4Walker(writing: file)
        default: throw Halt.status(code)
        }
      } catch {
        try await tryAgain(t.key, error, &failures)
      }
    }
  }

  /// A walker for what is on the phone already (as far as the last save), or a new one.
  private func resume(_ file: FileHandle, _ t: Transfer) throws -> Mp4Walker {
    let length = try file.seekToEnd()
    if t.bytes > 0, length >= UInt64(t.bytes) {
      try file.truncate(atOffset: UInt64(t.bytes)) // anything written after the last save goes
      if let walker = try? Mp4Walker(replaying: file, length: t.bytes) { return walker }
    }
    try file.truncate(atOffset: 0)
    store.update(t.key) { $0.bytes = 0; $0.seconds = 0 }
    return Mp4Walker(writing: file)
  }

  private func save(_ key: String, _ walker: Mp4Walker, _ length: Int64?, force: Bool = false) throws {
    if !force, Date().timeIntervalSince(lastSave) < 1 { return }
    lastSave = Date()
    let alive = store.update(key) {
      $0.bytes = walker.bytes
      $0.seconds = walker.seconds
      if let length { $0.total = length }
      $0.waiting = nil
    }
    if !alive { throw Halt.stop }
    onProgress()
  }

  // MARK: Whole: a file as it is

  private func whole(_ start: Transfer) async throws {
    let part = folder.appendingPathComponent(start.fileName + ".part")
    let file = try open(part)
    defer { try? file.close() }
    var failures = 0
    while true {
      try check(start.key)
      guard let t = store.get(start.key) else { throw Halt.stop }
      let have = Int64(try file.seekToEnd())
      if t.total > 0, have >= t.total {
        try file.synchronize()
        try place(t, part)
        return
      }
      guard let url = URL(string: t.url) else { throw Halt.gone(code: "failed", message: nil) }
      var request = request(url, t)
      if have > 0 { request.setValue("bytes=\(have)-", forHTTPHeaderField: "Range") }
      do {
        var total: Int64 = -1
        var bytes = have
        var problem: Error?
        let code = try await http.get(request) { response in
          guard response.statusCode == 200 || response.statusCode == 206 else { return true }
          if response.statusCode == 206 {
            total = response.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int64($0) } ?? -1
          } else {
            total = response.expectedContentLength
            bytes = 0
            do { try file.truncate(atOffset: 0) } catch { problem = error }
          }
          self.store.update(t.key) { $0.total = total; $0.waiting = nil }
          return problem == nil
        } onData: { data, status in
          guard status == 200 || status == 206 else { return }
          try self.check(t.key)
          try file.write(contentsOf: data)
          bytes += Int64(data.count)
          if Date().timeIntervalSince(self.lastSave) >= 1 {
            self.lastSave = Date()
            self.store.update(t.key) { $0.bytes = bytes }
            self.onProgress()
          }
        }
        if let problem { throw problem }
        switch code {
        case 200, 206:
          if !store.update(t.key, { $0.bytes = bytes }) { throw Halt.stop }
          failures = 0
          if total < 0 { // no size given: what came is the file
            try place(t, part)
            return
          }
        case 416: try file.truncate(atOffset: 0)
        case 404: throw Halt.gone(code: "gone", message: nil)
        case 401, 403: throw Halt.gone(code: "auth", message: nil)
        default: throw Halt.status(code)
        }
      } catch {
        try await tryAgain(t.key, error, &failures)
      }
    }
  }

  // MARK: Shared

  private func request(_ url: URL, _ t: Transfer) -> URLRequest {
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 60)
    for (name, value) in t.headers { request.setValue(value, forHTTPHeaderField: name) }
    // Bytes as they are: a compressed answer would not match the places asked for.
    request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    #if !canImport(FoundationNetworking)
    request.allowsExpensiveNetworkAccess = t.metered
    #endif
    return request
  }

  private func open(_ part: URL) throws -> FileHandle {
    if !FileManager.default.fileExists(atPath: part.path) { try Data().write(to: part) }
    return try FileHandle(forUpdating: part)
  }

  private func place(_ t: Transfer, _ part: URL) throws {
    let done = folder.appendingPathComponent(t.fileName)
    if FileManager.default.fileExists(atPath: done.path) { try FileManager.default.removeItem(at: done) }
    try FileManager.default.moveItem(at: part, to: done)
    store.update(t.key) {
      $0.status = .done
      $0.waiting = nil
      if $0.growing { $0.bytes = $0.total }
    }
  }

  /// What ends the transfer is thrown on; a connection that failed waits 2, 4… up to 60 s.
  private func tryAgain(_ key: String, _ error: Error, _ failures: inout Int) async throws {
    if stopped { throw Halt.stop }
    switch error {
    case Halt.status, is URLError: break
    default: throw error
    }
    failures += 1
    if !store.update(key, { $0.waiting = "network" }) { throw Halt.stop }
    let until = Date().addingTimeInterval(min(60, retryAfter * Double(1 << min(failures, 6))))
    while Date() < until {
      try check(key)
      await sleep(min(0.5, retryAfter))
    }
  }

  private func check(_ key: String) throws {
    guard !stopped, let t = store.get(key) else { throw Halt.stop }
    // Every few seconds: one that may not use mobile data stops when the phone is on it.
    guard !t.metered, Date().timeIntervalSince(networkCheckedAt) >= 3 else { return }
    networkCheckedAt = Date()
    if onMetered() { throw Halt.waitWifi }
  }

  private func sleep(_ seconds: Double) async { try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9)) }

  private func isFull(_ error: Error) -> Bool {
    let e = error as NSError
    if e.domain == NSCocoaErrorDomain, e.code == CocoaError.fileWriteOutOfSpace.rawValue { return true }
    if e.domain == NSPOSIXErrorDomain, e.code == Int(ENOSPC) { return true }
    return (e.userInfo[NSUnderlyingErrorKey] as? Error).map(isFull) ?? false
  }
}

/// One request at a time, its body handed over as it comes (the next piece waits until the last is written).
private final class Http: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let lock = NSLock()
  private var task: URLSessionDataTask?
  private var onResponse: ((HTTPURLResponse) -> Bool)?
  private var onData: ((Data, Int) throws -> Void)?
  private var done: CheckedContinuation<Int, Error>?
  private var status = 0
  private var problem: Error?
  /// The answer was not wanted: its end is no error.
  private var refused = false

  private let configuration: URLSessionConfiguration
  private lazy var session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)

  init(_ configuration: URLSessionConfiguration) {
    configuration.timeoutIntervalForRequest = 60 // the server ends an answer after 20 s without new bytes
    configuration.urlCache = nil
    self.configuration = configuration
  }

  /**
   * Returns the status once the answer ended. `onResponse` says whether to read it (false ends it there), and what
   * `onData` throws ends it too.
   */
  func get(
    _ request: URLRequest, onResponse: @escaping (HTTPURLResponse) -> Bool, onData: @escaping (Data, Int) throws -> Void
  ) async throws -> Int {
    try await withCheckedThrowingContinuation { continuation in
      let task = session.dataTask(with: request)
      lock.lock()
      self.task = task
      self.onResponse = onResponse
      self.onData = onData
      done = continuation
      status = 0
      problem = nil
      refused = false
      lock.unlock()
      task.resume()
    }
  }

  func cancel() {
    lock.lock()
    defer { lock.unlock() }
    task?.cancel()
  }

  func close() { session.finishTasksAndInvalidate() }

  func urlSession(
    _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    guard let response = response as? HTTPURLResponse else { return completionHandler(.cancel) }
    status = response.statusCode
    refused = !(onResponse?(response) ?? false)
    completionHandler(refused ? .cancel : .allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard problem == nil, !refused else { return }
    do { try autoreleasepool { try onData?(data, status) } } catch {
      problem = error
      dataTask.cancel()
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    lock.lock()
    let continuation = done
    done = nil
    self.task = nil
    onResponse = nil
    onData = nil
    lock.unlock()
    if let problem { continuation?.resume(throwing: problem) }
    else if let error, !refused { continuation?.resume(throwing: error) }
    else { continuation?.resume(returning: status) }
  }
}
