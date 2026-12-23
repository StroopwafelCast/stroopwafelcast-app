import XCTest

@testable import DownloadsCore

#if canImport(Darwin)
import Darwin
private let stream = SOCK_STREAM
private let noSignal: Int32 = 0
#else
import Glibc
private let stream = Int32(SOCK_STREAM.rawValue)
private let noSignal = Int32(MSG_NOSIGNAL)
#endif

/// Megabytes this process uses now, as iOS counts them when it decides to end an app.
private func memory() -> Int {
  #if canImport(Darwin)
  var info = task_vm_info_data_t()
  var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
  _ = withUnsafeMutablePointer(to: &info) {
    $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
  }
  return Int(info.phys_footprint) >> 20
  #else
  let pages = (try? String(contentsOfFile: "/proc/self/statm", encoding: .utf8))?.split(separator: " ")[1]
  return ((Int(pages ?? "") ?? 0) * 4096) >> 20
  #endif
}

/// A server on this machine with a ready conversion: the made-up film, then a lot of nothing in an `mdat`.
private final class BigFilm: @unchecked Sendable {
  let length: Int
  let port: UInt16
  private let head: Data
  private let listener: Int32

  init(_ film: Data, megabytes: Int) {
    let empty = megabytes << 20
    var box: [UInt8] = []
    box.add(1 as UInt32) // a 64-bit size follows the type
    box += Array("mdat".utf8)
    box.add64(Int64(empty + 16))
    head = film + Data(box)
    length = head.count + empty
    listener = socket(AF_INET, stream, 0)
    var address = sockaddr_in()
    address.sin_family = sa_family_t(AF_INET)
    address.sin_addr.s_addr = UInt32(0x7F00_0001).bigEndian
    var size = socklen_t(MemoryLayout<sockaddr_in>.size)
    port = withUnsafeMutablePointer(to: &address) { [listener] in
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        precondition(bind(listener, $0, size) == 0 && listen(listener, 4) == 0 && getsockname(listener, $0, &size) == 0)
      }
      return UInt16(bigEndian: $0.pointee.sin_port)
    }
    Thread.detachNewThread { [self] in
      while true {
        let client = accept(listener, nil, nil)
        if client < 0 { return }
        Thread.detachNewThread { self.answer(client) }
      }
    }
  }

  func close() {
    shutdown(listener, Int32(2))
    #if canImport(Darwin)
    Darwin.close(listener)
    #else
    Glibc.close(listener)
    #endif
  }

  private func answer(_ client: Int32) {
    #if canImport(Darwin)
    var on: Int32 = 1
    setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
    #endif
    var request = [UInt8](repeating: 0, count: 8192)
    let n = recv(client, &request, request.count, 0)
    let line = String(decoding: request[..<max(0, n)], as: UTF8.self).prefix { $0 != "\r\n" }
    let from = line.components(separatedBy: "from=").last.flatMap { Int($0.prefix { $0.isNumber }) } ?? 0
    func send(_ bytes: [UInt8]) -> Bool {
      var at = 0
      while at < bytes.count {
        let sent = bytes[at...].withUnsafeBytes { systemSend(client, $0.baseAddress!, $0.count) }
        if sent <= 0 { return false }
        at += sent
      }
      return true
    }
    let headers = "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: \(length - from)\r\nConnection: close\r\n"
      + "X-StroopwafelCast-Download-State: Ready\r\nX-StroopwafelCast-Download-Attempt: a1\r\nX-StroopwafelCast-Download-Length: \(length)\r\n\r\n"
    var going = send(Array(headers.utf8)) && (from >= head.count || send(Array(head[from...])))
    var left = length - max(from, head.count)
    let nothing = [UInt8](repeating: 0, count: 1 << 18)
    while going, left > 0 {
      going = send(left >= nothing.count ? nothing : Array(nothing[..<left]))
      left -= nothing.count
      #if !canImport(Darwin)
      usleep(1600) // a quick network's speed: Linux's URLSession keeps all that comes in faster than it is written
      #endif
    }
    shutdown(client, Int32(1))
    _ = recv(client, &request, request.count, 0) // until the other side is done
    #if canImport(Darwin)
    Darwin.close(client)
    #else
    Glibc.close(client)
    #endif
  }
}

private func systemSend(_ client: Int32, _ bytes: UnsafeRawPointer, _ count: Int) -> Int { send(client, bytes, count, noSignal) }

final class MemoryTests: XCTestCase {
  /// 2 GB, stopped halfway and carried on as after a restart: neither may keep the film in memory.
  func testAFilmDoesNotStayInMemory() async throws {
    let folder = try temporaryFolder()
    defer { try? FileManager.default.removeItem(at: folder) }
    let server = BigFilm(try fixture("fragmented.mp4"), megabytes: 2048)
    defer { server.close() }
    let file = folder.appendingPathComponent("transfers.json")
    var store = TransferStore(file: file)
    store.put(
      Transfer(key: "film", url: "http://127.0.0.1:\(server.port)/film", headers: [:], fileName: "film.mp4", title: "Film", growing: true, duration: 10),
      metered: false)

    let before = memory()
    XCTAssertGreaterThan(before, 0)
    var (first, second) = (0, 0)
    func runner() -> TransferRunner { TransferRunner(store: store, folder: folder, onMetered: { false }, onProgress: {}) }
    let part = folder.appendingPathComponent("film.mp4.part").path
    func size() -> Int { ((try? FileManager.default.attributesOfItem(atPath: part))?[.size] as? Int) ?? 0 }

    let one = runner()
    let running = Task { await one.run() }
    while size() < 1 << 30 {
      first = max(first, memory() - before)
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    one.stop()
    await running.value
    XCTAssertEqual(store.get("film")?.status, .waiting)
    // The place is saved once a second, and a quick machine fetches the gigabyte in less.
    let there = Int64(size())
    store.update("film") { $0.bytes = there }

    store = TransferStore(file: file)
    XCTAssertGreaterThanOrEqual(store.get("film")?.bytes ?? 0, 1 << 30)
    let two = runner()
    let late = Task { try await Task.sleep(nanoseconds: 60_000_000_000); two.stop() }
    let again = Task { await two.run() }
    while store.get("film")?.status != .done, !two.stopped {
      second = max(second, memory() - before)
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    late.cancel()
    await again.value
    XCTAssertEqual(store.get("film")?.status, .done, "\(String(describing: store.get("film")))")
    print("Memory: \(before) MB before, \(first) MB more while downloading, \(second) MB more after a restart")
    XCTAssertLessThan(first, 200)
    XCTAssertLessThan(second, 200)
  }
}
